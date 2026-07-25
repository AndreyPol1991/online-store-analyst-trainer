"""
Валидатор складских операций.

Задача этого файла — отсеять заведомо неверные запросы ДО обращения к базе.
Вызов процедуры БД стоит дорого: соединение, блокировка строки, транзакция.
Проверить «в заказе 300 позиций» можно бесплатно и мгновенно.

Правило, которое стоит запомнить:
    проверяй как можно раньше и как можно дешевле.
"""

from libs.common.errors import ValidationError

MAX_POSITIONS_PER_ORDER = 20
MAX_QTY_PER_POSITION = 100


class StockValidator:
    def validate_reserve_request(self, order_id: int, items: list[dict], ttl_minutes: int) -> None:
        problems: list[dict[str, str]] = []

        if order_id <= 0:
            problems.append({"field": "order_id", "problem": "Некорректный идентификатор заказа"})

        if len(items) > MAX_POSITIONS_PER_ORDER:
            problems.append({
                "field": "items",
                "problem": f"В одном заказе не более {MAX_POSITIONS_PER_ORDER} позиций",
            })

        for item in items:
            if item["qty"] > MAX_QTY_PER_POSITION:
                problems.append({
                    "field": f"items.product_id={item['product_id']}",
                    "problem": f"Не более {MAX_QTY_PER_POSITION} шт. одной позиции",
                })

        # Слишком долгий резерв — это «заморозка» товара, который мог бы продаться.
        # Ограничение придумано не техникой, а бизнесом.
        if ttl_minutes > 1440:
            problems.append({"field": "ttl_minutes", "problem": "Резерв нельзя держать дольше суток"})

        if problems:
            raise ValidationError("Некорректный запрос на резервирование", {"fields": problems})
