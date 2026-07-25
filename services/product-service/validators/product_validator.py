"""Валидатор товаров: бизнес-правила каталога в одном месте."""

from libs.common.errors import ConflictError, NotFoundError, ValidationError

MAX_PRICE = 1_000_000
MAX_PRICE_CHANGE_PERCENT = 50


class ProductValidator:
    """Правила, которые нельзя нарушать при работе с каталогом."""

    def validate_new_product(self, sku: str, price: float, sku_exists: bool, category_exists: bool) -> None:
        if sku_exists:
            raise ConflictError("Товар с таким артикулом уже существует", {"sku": sku})

        if not category_exists:
            raise NotFoundError("Указанная категория не найдена", {"field": "category_id"})

        if price > MAX_PRICE:
            raise ValidationError(
                f"Цена не может превышать {MAX_PRICE} руб.",
                {"field": "price", "max": MAX_PRICE},
            )

    def validate_price_change(self, old_price: float, new_price: float) -> None:
        """
        Защита от опечатки в цене — правило из реальной практики.

        Если цену меняют больше чем на 50%, скорее всего, оператор ошибся
        на порядок (написал 59900 вместо 5990). Такие правила аналитик
        придумывает вместе с бизнесом, а не разработчик сам.
        """
        if new_price > MAX_PRICE:
            raise ValidationError(f"Цена не может превышать {MAX_PRICE} руб.", {"field": "price"})

        change_percent = abs(new_price - old_price) / old_price * 100
        if change_percent > MAX_PRICE_CHANGE_PERCENT:
            raise ValidationError(
                f"Цена меняется более чем на {MAX_PRICE_CHANGE_PERCENT}% — требуется подтверждение",
                {"old_price": old_price, "new_price": new_price, "change_percent": round(change_percent, 1)},
            )
