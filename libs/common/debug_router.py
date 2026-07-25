"""
Учебные («отладочные») ручки, одинаковые во всех сервисах.

В реальном проде такие ручки либо закрывают авторизацией, либо не делают вовсе.
Здесь они нужны, чтобы на занятии можно было заглянуть внутрь системы.
"""

from fastapi import APIRouter, Query

from . import db, tracing

router = APIRouter(prefix="/debug", tags=["Учебные ручки"])


@router.get("/trace/{request_id}", summary="Весь путь одного запроса по всем сервисам")
def get_trace(request_id: str) -> dict:
    """
    Показывает, через какие сервисы прошёл запрос с указанным request_id.

    Где взять request_id: DevTools -> Network -> любой запрос -> Response Headers
    -> X-Request-Id. Или из панели «Трассировка» во фронтенде.
    """
    return {"request_id": request_id, "steps": tracing.get_trace(request_id)}


@router.get("/trace", summary="Последние запросы (список)")
def get_recent(limit: int = Query(30, ge=1, le=200)) -> dict:
    return {"items": tracing.get_recent_requests(limit)}


@router.get("/db/objects", summary="Что вообще есть в базе: таблицы, представления, функции, процедуры")
def db_objects() -> dict:
    """
    Ручка для урока «база данных». Показывает объекты БД так,
    как их увидел бы аналитик в pgAdmin или DBeaver.
    """
    tables = db.fetch_all(
        """
        SELECT table_schema, table_name, table_type
        FROM information_schema.tables
        WHERE table_schema IN ('user_svc', 'product_svc', 'inventory_svc', 'order_svc', 'trace')
        ORDER BY table_schema, table_type, table_name
        """
    )
    routines = db.fetch_all(
        """
        SELECT n.nspname                                AS schema_name,
               p.proname                                AS name,
               CASE p.prokind WHEN 'f' THEN 'ФУНКЦИЯ' WHEN 'p' THEN 'ПРОЦЕДУРА' END AS kind,
               pg_get_function_arguments(p.oid)         AS arguments,
               pg_get_function_result(p.oid)            AS returns,
               obj_description(p.oid, 'pg_proc')        AS comment
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('user_svc', 'product_svc', 'inventory_svc', 'order_svc')
        ORDER BY n.nspname, p.prokind DESC, p.proname
        """
    )
    return {"tables": tables, "routines": routines}
