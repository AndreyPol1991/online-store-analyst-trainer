"""
ВЫГРУЗКА СХЕМЫ БАЗЫ ДАННЫХ ДЛЯ ВИТРИНЫ.

    python scripts/export_db_schema.py

Читает НАСТОЯЩУЮ структуру базы (таблицы, колонки, ключи, ограничения,
индексы, представления, функции, процедуры, триггеры) и сохраняет её
в файл frontend/db-schema.js.

Зачем так:
вкладка «База данных» на витрине должна работать и без запущенных сервисов —
например, когда страница открыта на GitHub Pages. Поэтому структура выгружается
один раз в статический файл. Данные при этом не выгружаются — только схема.

Запускать заново после любого изменения в database/schema/*.sql.

Кстати, это ровно тот запрос к системным таблицам, которым аналитик может
достать структуру любой незнакомой базы PostgreSQL: information_schema и pg_catalog.
"""

import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))

from libs.common import db                       # noqa: E402
from libs.common.config import DatabaseConfig    # noqa: E402

SCHEMAS = ["user_svc", "product_svc", "inventory_svc", "order_svc", "trace"]

SCHEMA_TITLES = {
    "user_svc": ("user-service", "Пользователи, коды подтверждения, уведомления"),
    "product_svc": ("product-service", "Каталог: категории, товары, история цен"),
    "inventory_svc": ("inventory-service", "Склад: остатки, резервы, движения товара"),
    "order_svc": ("order-service", "Заказы, позиции, статусы, очередь событий"),
    "trace": ("общая", "Учебная трассировка межсервисных вызовов"),
}


def fetch_tables() -> list[dict]:
    tables = db.fetch_all(
        """
        SELECT c.relname                      AS name,
               n.nspname                      AS schema,
               obj_description(c.oid, 'pg_class') AS comment,
               CASE c.relkind WHEN 'r' THEN 'table' WHEN 'v' THEN 'view' END AS kind
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = ANY(%s) AND c.relkind IN ('r', 'v')
        ORDER BY n.nspname, c.relkind, c.relname
        """,
        (SCHEMAS,),
    )

    for table in tables:
        table["columns"] = db.fetch_all(
            """
            SELECT a.attname                                    AS name,
                   format_type(a.atttypid, a.atttypmod)         AS type,
                   a.attnotnull                                 AS not_null,
                   pg_get_expr(d.adbin, d.adrelid)              AS default_value,
                   col_description(a.attrelid, a.attnum)        AS comment,
                   a.attgenerated <> ''                         AS is_generated
            FROM pg_attribute a
            LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
            WHERE a.attrelid = format('%%I.%%I', %s::text, %s::text)::regclass
              AND a.attnum > 0 AND NOT a.attisdropped
            ORDER BY a.attnum
            """,
            (table["schema"], table["name"]),
        )

        if table["kind"] == "table":
            table["constraints"] = db.fetch_all(
                """
                SELECT conname                    AS name,
                       contype                    AS kind,
                       pg_get_constraintdef(oid)  AS definition
                FROM pg_constraint
                WHERE conrelid = format('%%I.%%I', %s::text, %s::text)::regclass
                ORDER BY contype, conname
                """,
                (table["schema"], table["name"]),
            )
            table["indexes"] = db.fetch_all(
                """
                SELECT indexname AS name, indexdef AS definition
                FROM pg_indexes
                WHERE schemaname = %s AND tablename = %s
                ORDER BY indexname
                """,
                (table["schema"], table["name"]),
            )
            table["triggers"] = db.fetch_all(
                """
                SELECT t.tgname                              AS name,
                       pg_get_triggerdef(t.oid)              AS definition,
                       obj_description(p.oid, 'pg_proc')     AS function_comment
                FROM pg_trigger t
                JOIN pg_proc p ON p.oid = t.tgfoid
                WHERE t.tgrelid = format('%%I.%%I', %s::text, %s::text)::regclass
                  AND NOT t.tgisinternal
                ORDER BY t.tgname
                """,
                (table["schema"], table["name"]),
            )
        else:
            table["definition"] = db.fetch_one(
                "SELECT pg_get_viewdef(format('%%I.%%I', %s::text, %s::text)::regclass, true) AS sql",
                (table["schema"], table["name"]),
            )["sql"]
            table["constraints"] = []
            table["indexes"] = []
            table["triggers"] = []

        # Сколько строк сейчас в таблице — полезно показать на занятии
        try:
            row = db.fetch_one(f'SELECT count(*) AS n FROM "{table["schema"]}"."{table["name"]}"')
            table["row_count"] = row["n"]
        except Exception:  # noqa: BLE001
            table["row_count"] = None

    return tables


def fetch_routines() -> list[dict]:
    return db.fetch_all(
        """
        SELECT n.nspname                          AS schema,
               p.proname                          AS name,
               CASE p.prokind WHEN 'f' THEN 'function' WHEN 'p' THEN 'procedure' END AS kind,
               pg_get_function_arguments(p.oid)   AS arguments,
               pg_get_function_result(p.oid)      AS returns,
               obj_description(p.oid, 'pg_proc')  AS comment,
               l.lanname                          AS language,
               p.prosrc                           AS source
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        JOIN pg_language l ON l.oid = p.prolang
        WHERE n.nspname = ANY(%s)
        ORDER BY n.nspname, p.prokind DESC, p.proname
        """,
        (SCHEMAS,),
    )


def fetch_foreign_keys() -> list[dict]:
    return db.fetch_all(
        """
        SELECT src_ns.nspname  AS from_schema,
               src.relname     AS from_table,
               tgt_ns.nspname  AS to_schema,
               tgt.relname     AS to_table,
               pg_get_constraintdef(c.oid) AS definition
        FROM pg_constraint c
        JOIN pg_class src        ON src.oid = c.conrelid
        JOIN pg_namespace src_ns ON src_ns.oid = src.relnamespace
        JOIN pg_class tgt        ON tgt.oid = c.confrelid
        JOIN pg_namespace tgt_ns ON tgt_ns.oid = tgt.relnamespace
        WHERE c.contype = 'f' AND src_ns.nspname = ANY(%s)
        ORDER BY 1, 2
        """,
        (SCHEMAS,),
    )


def main() -> int:
    db.init_pool(DatabaseConfig())

    payload = {
        "schemas": [
            {"name": name, "owner": SCHEMA_TITLES[name][0], "description": SCHEMA_TITLES[name][1]}
            for name in SCHEMAS
        ],
        "tables": fetch_tables(),
        "routines": fetch_routines(),
        "foreign_keys": fetch_foreign_keys(),
    }

    target = pathlib.Path(__file__).resolve().parents[1] / "frontend" / "db-schema.js"
    header = (
        "/* =============================================================================\n"
        " * СТРУКТУРА БАЗЫ ДАННЫХ — выгружена из настоящей базы\n"
        " * =============================================================================\n"
        " * Файл СГЕНЕРИРОВАН. Не редактируйте его руками.\n"
        " * Пересобрать:  python scripts/export_db_schema.py\n"
        " *\n"
        " * Здесь только структура: таблицы, колонки, ключи, ограничения, индексы,\n"
        " * представления, функции, процедуры и триггеры. Данных здесь нет.\n"
        " * Используется вкладкой «База данных» на витрине — она работает\n"
        " * и без запущенных сервисов.\n"
        " * ========================================================================== */\n\n"
        "const DB_SCHEMA = "
    )
    target.write_text(header + json.dumps(payload, ensure_ascii=False, indent=2, default=str) + ";\n",
                      encoding="utf-8")

    tables = sum(1 for t in payload["tables"] if t["kind"] == "table")
    views = sum(1 for t in payload["tables"] if t["kind"] == "view")
    functions = sum(1 for r in payload["routines"] if r["kind"] == "function")
    procedures = sum(1 for r in payload["routines"] if r["kind"] == "procedure")
    triggers = sum(len(t["triggers"]) for t in payload["tables"])

    print(f"Схема выгружена в {target}")
    print(f"  таблиц:        {tables}")
    print(f"  представлений: {views}")
    print(f"  функций:       {functions}")
    print(f"  процедур:      {procedures}")
    print(f"  триггеров:     {triggers}")
    print(f"  внешних ключей: {len(payload['foreign_keys'])}")

    db.close_pool()   # аккуратно закрываем соединения, иначе процесс ругается при выходе
    return 0


if __name__ == "__main__":
    sys.exit(main())
