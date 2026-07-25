"""
Работа с базой данных.

ЗАЧЕМ АНАЛИТИКУ:
Здесь видно, КАК приложение разговаривает с базой. Обратите внимание на три
разных способа — они постоянно встречаются в требованиях и в коде:

1) ЗАПРОС (SELECT/INSERT/UPDATE) — обычный SQL прямо из кода.
2) ФУНКЦИЯ БД (function)   — вызывается через SELECT, ВОЗВРАЩАЕТ значение.
                             Пример: SELECT product_svc.fn_product_price(10);
3) ПРОЦЕДУРА БД (procedure) — вызывается через CALL, НИЧЕГО не возвращает,
                             но меняет данные и может выбросить ошибку.
                             Пример: CALL inventory_svc.sp_reserve_stock(1, 10, 2);

Разница «функция vs процедура» — классический вопрос на собеседовании аналитика.
Функцию можно подставить внутрь SELECT, процедуру — нельзя.
"""

import logging
from contextlib import contextmanager
from typing import Any, Iterator

from psycopg import Connection
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import DatabaseConfig

log = logging.getLogger(__name__)

# Пул соединений на весь сервис. Создаётся один раз при старте (см. main.py).
_pool: ConnectionPool | None = None


def init_pool(cfg: DatabaseConfig) -> ConnectionPool:
    """Создать пул соединений при старте сервиса."""
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            conninfo=cfg.dsn,
            min_size=cfg.pool_min_size,
            max_size=cfg.pool_max_size,
            kwargs={"row_factory": dict_row},  # строки БД будут приходить как словари
            open=True,
        )
        _pool.wait(timeout=30)
        log.info("Подключение к базе данных установлено: %s:%s/%s", cfg.host, cfg.port, cfg.name)
    return _pool


def close_pool() -> None:
    """Аккуратно закрыть соединения при остановке сервиса."""
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def connection() -> Iterator[Connection]:
    """
    Взять соединение из пула.

    Транзакция: если внутри блока не было исключения — изменения фиксируются
    (COMMIT), если было — откатываются (ROLLBACK). Это происходит автоматически.
    """
    if _pool is None:
        raise RuntimeError("Пул соединений не инициализирован — вызовите init_pool() в main.py")
    with _pool.connection() as conn:
        yield conn


def fetch_all(sql: str, params: tuple[Any, ...] | dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Выполнить SELECT и вернуть все строки."""
    with connection() as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def fetch_one(sql: str, params: tuple[Any, ...] | dict[str, Any] | None = None) -> dict[str, Any] | None:
    """Выполнить SELECT и вернуть первую строку (или None, если строк нет)."""
    with connection() as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.fetchone()


def execute(sql: str, params: tuple[Any, ...] | dict[str, Any] | None = None) -> int:
    """Выполнить INSERT/UPDATE/DELETE и вернуть количество затронутых строк."""
    with connection() as conn, conn.cursor() as cur:
        cur.execute(sql, params)
        return cur.rowcount


def call_function(function_name: str, *args: Any) -> Any:
    """
    Вызвать ФУНКЦИЮ базы данных и получить результат.

    Функция БД — это кусок логики, который живёт не в коде сервиса, а в самой базе.
    Так делают, когда логика тесно связана с данными и её вызывают из разных мест.

    Пример: call_function("product_svc.fn_product_price", 10) -> Decimal("1990.00")
    """
    placeholders = ", ".join(["%s"] * len(args))
    sql = f"SELECT {function_name}({placeholders}) AS result"
    row = fetch_one(sql, args)
    return row["result"] if row else None


def call_procedure(procedure_name: str, *args: Any) -> None:
    """
    Вызвать ПРОЦЕДУРУ базы данных.

    Процедура ничего не возвращает — она что-то делает: списывает остаток,
    меняет статус заказа, чистит просроченные записи. Если внутри нарушено
    бизнес-правило, процедура выбрасывает исключение, и оно долетит сюда.

    Пример: call_procedure("inventory_svc.sp_reserve_stock", 1, 10, 2)
    """
    placeholders = ", ".join(["%s"] * len(args))
    sql = f"CALL {procedure_name}({placeholders})"
    with connection() as conn, conn.cursor() as cur:
        cur.execute(sql, args)


def healthcheck() -> bool:
    """Проверка «база жива?» — используется в ручке /health."""
    try:
        row = fetch_one("SELECT 1 AS ok")
        return bool(row and row["ok"] == 1)
    except Exception as exc:  # noqa: BLE001 — в healthcheck ловим всё осознанно
        log.warning("База данных недоступна: %s", exc)
        return False
