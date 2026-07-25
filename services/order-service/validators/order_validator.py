"""
Валидатор заказов.

Тут собраны правила, которые в требованиях обычно звучат так:
  «Заказ нельзя оформить на заблокированного пользователя»
  «Нельзя заказать больше 10 штук одного товара»
  «Один товар не может встречаться в заказе дважды»
  «Сумма заказа не более 300 000 руб.»

Каждая такая фраза — отдельный метод здесь.
"""

from libs.common.errors import BusinessRuleError, ValidationError


class OrderValidator:
    def __init__(self, max_qty_per_item: int, max_order_amount: float) -> None:
        self.max_qty_per_item = max_qty_per_item
        self.max_order_amount = max_order_amount

    def validate_items(self, items: list[dict]) -> None:
        """Проверка состава заказа ДО обращения к другим сервисам."""
        problems: list[dict[str, str]] = []

        if not items:
            raise ValidationError("Заказ не может быть пустым", {"field": "items"})

        product_ids = [item["product_id"] for item in items]
        duplicates = {pid for pid in product_ids if product_ids.count(pid) > 1}
        if duplicates:
            problems.append({
                "field": "items",
                "problem": f"Товар не может встречаться в заказе дважды: {sorted(duplicates)}",
            })

        for item in items:
            if item["qty"] > self.max_qty_per_item:
                problems.append({
                    "field": f"items.product_id={item['product_id']}",
                    "problem": f"Не более {self.max_qty_per_item} шт. одного товара в заказе",
                })

        if problems:
            raise ValidationError("Состав заказа не прошёл проверку", {"fields": problems})

    def validate_user_can_order(self, user: dict) -> None:
        """
        Проверка пользователя.

        Данные пользователя получены ПО СЕТИ от user-service — в базе заказов
        их нет. Это типичная ситуация в микросервисах: чтобы проверить правило,
        сначала надо сходить к соседу.
        """
        if user["status"] == "BLOCKED":
            raise BusinessRuleError(
                "Пользователь заблокирован и не может оформлять заказы",
                {"user_id": user["id"], "status": user["status"]},
            )

        if user["status"] != "ACTIVE":
            raise BusinessRuleError(
                "Подтвердите регистрацию, чтобы оформлять заказы",
                {"user_id": user["id"], "status": user["status"]},
            )

    def validate_total_amount(self, total: float) -> None:
        if total > self.max_order_amount:
            raise BusinessRuleError(
                f"Сумма заказа превышает лимит {self.max_order_amount:.0f} руб.",
                {"total_amount": total, "limit": self.max_order_amount},
            )
