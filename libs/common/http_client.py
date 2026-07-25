"""
Клиент для межсервисного взаимодействия.

САМЫЙ ВАЖНЫЙ ФАЙЛ ДЛЯ ТЕМЫ «МЕЖСЕРВИСНОЕ ВЗАИМОДЕЙСТВИЕ».

Когда order-service хочет узнать цену товара, он НЕ лезет в чужую базу и НЕ
вызывает чужую функцию. Он делает обычный HTTP-запрос к product-service —
точно такой же, какой делает браузер. Это можно увидеть в DevTools соседа,
в логах и в нашей учебной панели трассировки.

Здесь же реализованы три вещи, которые аналитик обязан описывать в требованиях
к интеграции:

1) ТАЙМАУТ  — сколько ждём ответ. Без него зависший сосед вешает всю систему.
2) РЕТРАЙ   — сколько раз повторяем запрос при сетевой ошибке.
3) ПРОБРОС КОНТЕКСТА — заголовок X-Request-Id передаётся дальше по цепочке,
   чтобы весь путь запроса можно было собрать в логах.
"""

import logging
import time
from typing import Any

import httpx

from .config import HttpClientConfig
from .errors import AppError, UpstreamServiceError
from .logging_setup import current_request_id, current_service_name
from . import tracing

log = logging.getLogger(__name__)


class ServiceClient:
    """
    Клиент к одному соседнему сервису.

    Создаётся один раз (см. core/*_service.py) и переиспользуется.
    """

    def __init__(self, target_service: str, base_url: str, cfg: HttpClientConfig | None = None) -> None:
        self.target_service = target_service
        self.base_url = base_url.rstrip("/")
        self.cfg = cfg or HttpClientConfig()
        self._client = httpx.Client(base_url=self.base_url, timeout=self.cfg.timeout_seconds)

    def get(self, path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        return self._request("GET", path, params=params)

    def post(self, path: str, json: dict[str, Any] | None = None) -> dict[str, Any]:
        return self._request("POST", path, json=json)

    def _request(
        self,
        method: str,
        path: str,
        params: dict[str, Any] | None = None,
        json: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        request_id = current_request_id.get()
        source = current_service_name.get()

        # Заголовки, которые сервис передаёт соседу.
        # X-Request-Id — сквозной идентификатор, он «путешествует» по всей цепочке.
        headers = {
            "X-Request-Id": request_id,
            "X-Caller-Service": source,
        }

        last_error: Exception | None = None

        # Цикл ретраев: попытка №1 — обычная, дальше повторы.
        for attempt in range(1, self.cfg.retries + 2):
            started = time.perf_counter()
            try:
                response = self._client.request(method, path, params=params, json=json, headers=headers)
                duration_ms = int((time.perf_counter() - started) * 1000)

                tracing.record_call(
                    request_id=request_id,
                    direction="out",
                    source_service=source,
                    target_service=self.target_service,
                    method=method,
                    path=path,
                    status_code=response.status_code,
                    duration_ms=duration_ms,
                    note=f"попытка {attempt}" if attempt > 1 else None,
                )
                log.info(
                    "-> %s %s %s%s : %s (%s мс)",
                    self.target_service, method, self.base_url, path,
                    response.status_code, duration_ms,
                )

                if response.status_code >= 400:
                    self._raise_from_response(response)

                return response.json()

            except AppError:
                # Ошибка бизнес-уровня (404, 409, 422) — сосед ответил осознанно.
                # Повторять такой запрос бессмысленно, пробрасываем наверх.
                raise
            except httpx.HTTPError as exc:
                # Сетевая ошибка или таймаут — вот это как раз имеет смысл повторить.
                duration_ms = int((time.perf_counter() - started) * 1000)
                last_error = exc
                tracing.record_call(
                    request_id=request_id,
                    direction="out",
                    source_service=source,
                    target_service=self.target_service,
                    method=method,
                    path=path,
                    status_code=None,
                    duration_ms=duration_ms,
                    note=f"ошибка сети, попытка {attempt}: {type(exc).__name__}",
                )
                log.warning(
                    "Сосед %s не ответил (%s), попытка %s из %s",
                    self.target_service, type(exc).__name__, attempt, self.cfg.retries + 1,
                )
                if attempt <= self.cfg.retries:
                    time.sleep(self.cfg.retry_delay_seconds)

        raise UpstreamServiceError(
            f"Сервис «{self.target_service}» недоступен",
            {"target_service": self.target_service, "reason": str(last_error)},
        )

    def _raise_from_response(self, response: httpx.Response) -> None:
        """
        Превратить ошибку соседа в нашу ошибку.

        ЭТО ТОНКОЕ МЕСТО, КОТОРОЕ ЧАСТО ДЕЛАЮТ НЕПРАВИЛЬНО.
        Надо различать две принципиально разные ситуации:

        1. Сосед ОТВЕТИЛ ОСОЗНАННО, кодом 4xx: «товара не хватает»,
           «пользователь не найден». Это НЕ авария. Такую ошибку нужно
           передать клиенту КАК ЕСТЬ, сохранив её код и статус. Иначе
           покупатель увидит «сервис недоступен» вместо «нет в наличии».

        2. Сосед УПАЛ или ответил 5xx. Вот это авария, и она превращается
           в UPSTREAM_SERVICE_ERROR (502) — «мы не смогли получить ответ».

        Проверить разницу можно прямо на стенде: закажите товар, которого мало,
        и товар при выключенном inventory-service. Коды ошибок будут разные.
        """
        try:
            payload = response.json().get("error", {})
        except Exception:  # noqa: BLE001
            payload = {}

        details = dict(payload.get("details") or {})
        details["upstream_service"] = self.target_service

        if 400 <= response.status_code < 500:
            # Бизнес-ошибка соседа: пробрасываем её статус и код без искажений.
            error = AppError(
                payload.get("message") or f"Сервис «{self.target_service}» отклонил запрос",
                details,
            )
            error.status_code = response.status_code
            error.code = payload.get("code") or "UPSTREAM_BUSINESS_ERROR"
            raise error

        raise UpstreamServiceError(
            payload.get("message") or f"Сервис ответил ошибкой {response.status_code}",
            {
                "upstream_status": response.status_code,
                "upstream_code": payload.get("code"),
                "upstream_details": payload.get("details"),
                "upstream_service": self.target_service,
            },
        )
