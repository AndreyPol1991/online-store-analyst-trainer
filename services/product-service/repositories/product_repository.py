"""
Репозиторий сервиса товаров: весь SQL этого сервиса — здесь.

Обратите внимание на два разных способа читать каталог:
  * list_catalog() читает ПРЕДСТАВЛЕНИЕ v_catalog — вся сборка данных
    (товар + категория + остаток) уже описана в базе;
  * get_price_via_function() зовёт ФУНКЦИЮ fn_product_price.
"""

from typing import Any

from libs.common import db


class ProductRepository:
    """Доступ к таблицам product_svc.*"""

    def list_categories(self) -> list[dict[str, Any]]:
        return db.fetch_all(
            "SELECT id, code, name FROM product_svc.categories WHERE is_active ORDER BY id"
        )

    def list_catalog(self, category_code: str | None = None, only_available: bool = False) -> list[dict[str, Any]]:
        """
        Витрина каталога.

        Условия собираются динамически, но значения ВСЕГДА передаются
        параметрами (%s), а не склейкой строк. Это защита от SQL-инъекции.
        """
        sql = "SELECT * FROM product_svc.v_catalog WHERE is_active"
        params: list[Any] = []

        if category_code:
            sql += " AND category_code = %s"
            params.append(category_code)

        if only_available:
            sql += " AND in_stock"

        sql += " ORDER BY product_id"
        return db.fetch_all(sql, tuple(params))

    def get_by_id(self, product_id: int) -> dict[str, Any] | None:
        return db.fetch_one(
            "SELECT * FROM product_svc.v_catalog WHERE product_id = %s",
            (product_id,),
        )

    def get_price_via_function(self, product_id: int) -> Any:
        """
        Цена через ФУНКЦИЮ БАЗЫ ДАННЫХ.

        Уходящий в базу SQL: SELECT product_svc.fn_product_price(%s)
        Если товара нет или он снят с продажи — функция выбросит исключение,
        и оно превратится в ошибку сервиса (см. core/catalog_service.py).
        """
        return db.call_function("product_svc.fn_product_price", product_id)

    def get_short_info(self, product_id: int) -> dict[str, Any] | None:
        return db.fetch_one(
            "SELECT id AS product_id, name AS product_name, price, is_active "
            "FROM product_svc.products WHERE id = %s",
            (product_id,),
        )

    def get_short_info_many(self, product_ids: list[int]) -> list[dict[str, Any]]:
        """
        То же самое, но сразу для списка товаров — ОДНИМ запросом.

        `= ANY(%s)` — способ передать список значений одним параметром.
        Так делают вместо склейки строки вида `IN (1, 2, 3)`: параметр остаётся
        параметром, и SQL-инъекция невозможна.

        Один запрос вместо N — та же экономия, что и один HTTP-вызов вместо N,
        только на уровне базы.
        """
        if not product_ids:
            return []

        return db.fetch_all(
            """
            SELECT id AS product_id, name AS product_name, price, is_active
            FROM product_svc.products
            WHERE id = ANY(%s)
            ORDER BY id
            """,
            (product_ids,),
        )

    def create(self, sku: str, name: str, description: str, category_id: int, price: float) -> int:
        row = db.fetch_one(
            """
            INSERT INTO product_svc.products (sku, name, description, category_id, price)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id
            """,
            (sku, name, description, category_id, price),
        )
        return row["id"]  # type: ignore[index]

    def update_price(self, product_id: int, price: float) -> int:
        """Меняем только цену. Историю запишет ТРИГГЕР trg_products_price_history."""
        return db.execute(
            "UPDATE product_svc.products SET price = %s WHERE id = %s",
            (price, product_id),
        )

    def get_price_history(self, product_id: int) -> list[dict[str, Any]]:
        return db.fetch_all(
            """
            SELECT old_price, new_price, to_char(changed_at, 'DD.MM.YYYY HH24:MI:SS') AS changed_at
            FROM product_svc.price_history
            WHERE product_id = %s
            ORDER BY changed_at DESC
            LIMIT 20
            """,
            (product_id,),
        )

    def category_exists(self, category_id: int) -> bool:
        row = db.fetch_one("SELECT 1 AS ok FROM product_svc.categories WHERE id = %s", (category_id,))
        return row is not None

    def sku_exists(self, sku: str) -> bool:
        row = db.fetch_one("SELECT 1 AS ok FROM product_svc.products WHERE sku = %s", (sku,))
        return row is not None
