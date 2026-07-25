"""
Middleware — «прослойка», через которую проходит КАЖДЫЙ входящий запрос.

ЗАЧЕМ АНАЛИТИКУ:
Есть вещи, которые нужны всем ручкам сразу: логирование, идентификатор запроса,
замер времени, единый формат ошибки. Их не пишут в каждом контроллере — их
выносят в middleware. Это и есть «сквозная функциональность» (cross-cutting concerns).

Порядок для входящего запроса:
    браузер -> [middleware: присвоить request_id, засечь время]
            -> роут -> контроллер -> бизнес-логика -> репозиторий -> БД
            <- [middleware: записать в лог и в трассировку] <- ответ
"""

import logging
import time
import uuid

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError

from .errors import AppError
from .logging_setup import current_request_id
from . import tracing

log = logging.getLogger(__name__)


def register_middleware(app: FastAPI, service_name: str) -> None:
    """Подключить прослойку к приложению. Вызывается из main.py каждого сервиса."""

    @app.middleware("http")
    async def request_context(request: Request, call_next):  # type: ignore[no-untyped-def]
        # 1. Берём request_id из заголовка. Если его нет — значит, запрос пришёл
        #    «снаружи» (из браузера), и мы его создаём.
        request_id = request.headers.get("X-Request-Id") or uuid.uuid4().hex[:8]
        caller = request.headers.get("X-Caller-Service", "frontend")
        current_request_id.set(request_id)

        # Служебные ручки не засоряют трассировку.
        path = request.url.path
        traced = not path.startswith(("/debug", "/health", "/docs", "/openapi", "/redoc"))

        # Шаг «запрос принят» записывается СРАЗУ, до обработки. Тогда в панели
        # трассировки он окажется выше вложенных вызовов к соседним сервисам.
        call_id = (
            tracing.start_incoming_call(request_id, caller, service_name, request.method, path)
            if traced else None
        )

        started = time.perf_counter()
        response = await call_next(request)
        duration_ms = int((time.perf_counter() - started) * 1000)

        # 2. Возвращаем request_id клиенту — его видно в DevTools во вкладке Network,
        #    в разделе Response Headers. По нему потом ищут запрос в логах.
        response.headers["X-Request-Id"] = request_id

        if traced:
            log.info("<- %s %s : %s (%s мс)", request.method, path, response.status_code, duration_ms)
            tracing.finish_incoming_call(call_id, response.status_code, duration_ms)

        return response


def register_error_handlers(app: FastAPI) -> None:
    """
    Единая обработка ошибок.

    Без этого каждый контроллер писал бы свой try/except и возвращал ошибки
    в разном формате. Здесь любая ошибка приводится к одной структуре.
    """

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, exc: AppError):  # type: ignore[no-untyped-def]
        request_id = current_request_id.get()
        log.warning("Бизнес-ошибка %s: %s | %s", exc.code, exc.message, exc.details)
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict(request_id))

    @app.exception_handler(RequestValidationError)
    async def handle_pydantic_error(request: Request, exc: RequestValidationError):  # type: ignore[no-untyped-def]
        """
        Ошибка «структурной» валидации: не пришло обязательное поле,
        строка вместо числа и т.п. Её ловит FastAPI ДО входа в контроллер.
        """
        request_id = current_request_id.get()
        fields = [
            {"field": ".".join(str(p) for p in err["loc"][1:]), "problem": err["msg"]}
            for err in exc.errors()
        ]
        return JSONResponse(
            status_code=400,
            content={
                "error": {
                    "code": "REQUEST_SCHEMA_INVALID",
                    "message": "Тело запроса не соответствует схеме",
                    "details": {"fields": fields},
                    "request_id": request_id,
                }
            },
        )

    @app.exception_handler(Exception)
    async def handle_unexpected(request: Request, exc: Exception):  # type: ignore[no-untyped-def]
        """
        Любая непредусмотренная ошибка -> HTTP 500.
        Клиенту НЕ показываем стек-трейс: это утечка внутренностей системы.
        В лог пишем всё.
        """
        request_id = current_request_id.get()
        log.exception("Непредвиденная ошибка: %s", exc)
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_ERROR",
                    "message": "Внутренняя ошибка сервиса",
                    "details": {},
                    "request_id": request_id,
                }
            },
        )
