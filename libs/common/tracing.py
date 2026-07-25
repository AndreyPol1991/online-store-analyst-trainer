"""
Учебная трассировка запросов.

ЭТО ГЛАВНЫЙ УЧЕБНЫЙ ИНСТРУМЕНТ ПРОЕКТА.

Каждый входящий и каждый исходящий HTTP-запрос записывается в таблицу
trace.calls вместе с request_id. Потом на странице «Трассировка» во фронтенде
можно ввести request_id и увидеть весь путь запроса по всем сервисам:

    frontend  -> order-service      POST /api/orders            201   82 мс
    order-service -> user-service   GET  /api/users/1           200   11 мс
    order-service -> product-service GET /api/products/10       200    9 мс
    order-service -> inventory-service POST /api/inventory/reserve 200 14 мс

В реальных системах это называется distributed tracing (Jaeger, Zipkin,
OpenTelemetry). Здесь сделана простая учебная версия на одной таблице,
чтобы был виден сам принцип, а не настройка инструментов.
"""

import logging
from typing import Any

from . import db

log = logging.getLogger(__name__)


def record_call(
    request_id: str,
    direction: str,
    source_service: str,
    target_service: str,
    method: str,
    path: str,
    status_code: int | None,
    duration_ms: int,
    note: str | None = None,
) -> None:
    """
    Записать один шаг в трассировку.

    direction = 'in'  — сервис ПРИНЯЛ запрос
    direction = 'out' — сервис САМ ПОЗВАЛ соседа
    """
    try:
        db.execute(
            """
            INSERT INTO trace.calls
                (request_id, direction, source_service, target_service,
                 http_method, path, status_code, duration_ms, note)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (request_id, direction, source_service, target_service,
             method, path, status_code, duration_ms, note),
        )
    except Exception as exc:  # noqa: BLE001
        # Трассировка — вспомогательная вещь. Если она сломалась,
        # бизнес-операция всё равно должна отработать. Это важный принцип:
        # НЕЛЬЗЯ ронять основной сценарий из-за необязательной подсистемы.
        log.debug("Не удалось записать трассировку: %s", exc)


def start_incoming_call(
    request_id: str,
    source_service: str,
    target_service: str,
    method: str,
    path: str,
) -> int | None:
    """
    Записать НАЧАЛО обработки входящего запроса и вернуть id строки.

    Почему нельзя записать всё разом в конце: тогда шаг «сервис принял запрос»
    попал бы в таблицу ПОЗЖЕ вложенных вызовов к соседям, и в панели трассировки
    шаги выстроились бы задом наперёд. Поэтому запись создаётся сразу,
    а статус и длительность дописываются потом (см. finish_incoming_call).
    """
    try:
        row = db.fetch_one(
            """
            INSERT INTO trace.calls
                (request_id, direction, source_service, target_service,
                 http_method, path, status_code, duration_ms)
            VALUES (%s, 'in', %s, %s, %s, %s, NULL, 0)
            RETURNING id
            """,
            (request_id, source_service, target_service, method, path),
        )
        return row["id"] if row else None
    except Exception as exc:  # noqa: BLE001
        log.debug("Не удалось начать трассировку: %s", exc)
        return None


def finish_incoming_call(call_id: int | None, status_code: int, duration_ms: int) -> None:
    """Дописать результат обработки входящего запроса."""
    if call_id is None:
        return
    try:
        db.execute(
            "UPDATE trace.calls SET status_code = %s, duration_ms = %s WHERE id = %s",
            (status_code, duration_ms, call_id),
        )
    except Exception as exc:  # noqa: BLE001
        log.debug("Не удалось завершить трассировку: %s", exc)


def get_trace(request_id: str) -> list[dict[str, Any]]:
    """Получить все шаги одного запроса, в порядке времени."""
    return db.fetch_all(
        """
        SELECT id, request_id, direction, source_service, target_service,
               http_method, path, status_code, duration_ms, note,
               to_char(created_at, 'HH24:MI:SS.MS') AS created_at
        FROM trace.calls
        WHERE request_id = %s
        ORDER BY id
        """,
        (request_id,),
    )


def get_recent_requests(limit: int = 30) -> list[dict[str, Any]]:
    """Список последних запросов — чтобы было что показать на демонстрации."""
    return db.fetch_all(
        """
        SELECT request_id,
               min(created_at)                                    AS started_at,
               to_char(min(created_at), 'HH24:MI:SS')             AS started_at_text,
               count(*)                                           AS steps,
               max(CASE WHEN direction = 'in' THEN http_method END) AS http_method,
               max(CASE WHEN direction = 'in' THEN path END)        AS path,
               -- max, а не sum: внешний запрос уже включает в себя время вложенных
               max(CASE WHEN direction = 'in' THEN duration_ms ELSE 0 END) AS total_ms
        FROM trace.calls
        GROUP BY request_id
        ORDER BY started_at DESC
        LIMIT %s
        """,
        (limit,),
    )
