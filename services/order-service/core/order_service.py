"""
БИЗНЕС-ЛОГИКА ЗАКАЗОВ — главный файл всего проекта.

order-service называют ОРКЕСТРАТОРОМ: он сам почти ничего не знает,
но знает, кого и в каком порядке спросить.

СХЕМА СОЗДАНИЯ ЗАКАЗА (эту картинку стоит нарисовать на доске):

    Браузер
       │  POST /api/orders
       ▼
    order-service ──► user-service      GET  /api/users/{id}                «кто это, он активен?»
                 ──► product-service    GET  /internal/products/{id}/price  «сколько стоит?»
                 ──► (своя база)        INSERT заказ + позиции
                 ──► inventory-service  POST /internal/inventory/reserve    «придержи товар»
                 ──► (своя база)        CALL sp_change_order_status(...)    NEW -> RESERVED
       │
       ▼
    201 Created + карточка заказа

ЧТО ЗДЕСЬ ВАЖНО ДЛЯ АНАЛИТИКА:
  * порядок шагов не случаен: сначала дешёвые проверки, потом дорогие;
  * на каждом шаге может случиться отказ, и на каждый нужен ответ «что делать»;
  * если резерв не удался, заказ НЕ остаётся висеть — он отменяется.
    Это компенсирующее действие, его обязательно описывают в требованиях.
"""

import logging
from typing import Any

from libs.common.config import AppConfig
from libs.common.errors import BusinessRuleError, NotFoundError
from libs.common.http_client import ServiceClient

from repositories.order_repository import OrderRepository
from validators.order_validator import OrderValidator

log = logging.getLogger(__name__)


class OrderService:
    def __init__(
        self,
        config: AppConfig,
        repository: OrderRepository,
        validator: OrderValidator,
        reservation_ttl_minutes: int,
    ) -> None:
        self.repository = repository
        self.validator = validator
        self.reservation_ttl_minutes = reservation_ttl_minutes

        # Клиенты к соседям. Каждый знает свой адрес, таймаут и число повторов.
        self.user_client = ServiceClient("user-service", config.endpoints.user, config.http)
        self.product_client = ServiceClient("product-service", config.endpoints.product, config.http)
        self.inventory_client = ServiceClient("inventory-service", config.endpoints.inventory, config.http)

    # =========================================================================
    # СЦЕНАРИЙ 1. Создание заказа
    # =========================================================================
    def create_order(
        self,
        user_id: int,
        items: list[dict[str, Any]],
        delivery_address: str,
        comment: str | None,
    ) -> dict[str, Any]:
        # --- Шаг 1. Проверки, которые можно сделать без сети -----------------
        # Дешёвые проверки идут первыми: незачем дёргать три сервиса,
        # если в заказе дубли товаров.
        self.validator.validate_items(items)

        # --- Шаг 2. Кто заказывает? (вызов user-service) ---------------------
        log.info("Шаг 1/5: проверяем пользователя %s", user_id)
        user = self.user_client.get(f"/api/users/{user_id}")
        self.validator.validate_user_can_order(user)

        # --- Шаг 3. Сколько это стоит? (ОДИН вызов product-service) ----------
        # Раньше здесь был цикл: по вызову на каждую позицию заказа.
        # Заказ из десяти позиций порождал десять запросов по сети —
        # это называется «проблема N+1». Теперь цены берутся списком,
        # и число вызовов не зависит от размера корзины.
        log.info("Шаг 2/5: узнаём цены %s позиций одним запросом", len(items))
        product_ids = ",".join(str(item["product_id"]) for item in items)
        prices_response = self.product_client.get("/internal/products/prices",
                                                  params={"ids": product_ids})
        prices = {row["product_id"]: row for row in prices_response["items"]}

        enriched_items = []
        total = 0.0
        for item in items:
            price_info = prices[item["product_id"]]
            total += price_info["price"] * item["qty"]
            enriched_items.append({
                "product_id": item["product_id"],
                "product_name": price_info["product_name"],
                "unit_price": price_info["price"],
                "qty": item["qty"],
            })

        self.validator.validate_total_amount(total)

        # --- Шаг 4. Создаём заказ в своей базе -------------------------------
        log.info("Шаг 3/5: создаём заказ в базе, сумма %.2f", total)
        order_id = self.repository.create_order(user_id, delivery_address, comment)
        for item in enriched_items:
            self.repository.add_item(
                order_id=order_id,
                product_id=item["product_id"],
                product_name=item["product_name"],
                unit_price=item["unit_price"],
                qty=item["qty"],
            )

        # --- Шаг 5. Просим склад придержать товар ----------------------------
        log.info("Шаг 4/5: резервируем товар под заказ %s", order_id)
        try:
            self.inventory_client.post(
                "/internal/inventory/reserve",
                json={
                    "order_id": order_id,
                    "items": [{"product_id": i["product_id"], "qty": i["qty"]} for i in enriched_items],
                    "ttl_minutes": self.reservation_ttl_minutes,
                },
            )
        except Exception as exc:
            # КОМПЕНСАЦИЯ. Заказ уже создан в базе, но товара нет.
            # Оставлять его в статусе NEW нельзя — он будет висеть вечно.
            # Переводим в CANCELLED и пробрасываем ошибку клиенту.
            log.warning("Резерв не удался, отменяем заказ %s: %s", order_id, exc)
            self.repository.change_status(order_id, "CANCELLED", "Не удалось зарезервировать товар")
            raise

        # --- Шаг 6. Меняем статус (процедура БД) -----------------------------
        log.info("Шаг 5/5: переводим заказ %s в статус RESERVED", order_id)
        self.repository.change_status(order_id, "RESERVED", "Товар зарезервирован", "order-service")

        return self.get_order(order_id)

    # =========================================================================
    # СЦЕНАРИЙ 2. Оплата
    # =========================================================================
    def pay_order(self, order_id: int) -> dict[str, Any]:
        """
        Оплата заказа.

        Настоящей платёжной системы здесь нет — она заменена одной ручкой.
        Зато честно показан порядок действий:
          1. проверить, что заказ вообще можно оплачивать;
          2. попросить склад списать зарезервированный товар;
          3. только после этого перевести заказ в PAID.

        Порядок важен: если сначала пометить оплаченным, а потом получить
        отказ склада, заказ окажется оплаченным без товара.
        """
        order = self._get_order_or_404(order_id)

        if order["status"] != "RESERVED":
            raise BusinessRuleError(
                "Оплатить можно только заказ в статусе RESERVED",
                {"order_id": order_id, "current_status": order["status"]},
            )

        self.inventory_client.post("/internal/inventory/consume", json={"order_id": order_id})
        self.repository.change_status(order_id, "PAID", "Оплата получена", "order-service")
        log.info("Заказ %s оплачен", order_id)

        return self.get_order(order_id)

    # =========================================================================
    # СЦЕНАРИЙ 3. Отмена
    # =========================================================================
    def cancel_order(self, order_id: int, reason: str, changed_by: str = "customer") -> dict[str, Any]:
        """
        Отмена заказа.

        Сначала снимаем резерв (товар должен вернуться в продажу),
        потом меняем статус. Если процедура запретит переход
        (например, заказ уже доставлен), ошибка вернётся клиенту.
        """
        order = self._get_order_or_404(order_id)

        if order["status"] in ("CANCELLED", "DELIVERED"):
            raise BusinessRuleError(
                "Заказ уже закрыт и не может быть отменён",
                {"order_id": order_id, "current_status": order["status"]},
            )

        self.inventory_client.post(
            "/internal/inventory/release",
            json={"order_id": order_id, "reason": "RELEASED"},
        )
        self.repository.change_status(order_id, "CANCELLED", reason, changed_by)
        log.info("Заказ %s отменён: %s", order_id, reason)

        return self.get_order(order_id)

    # =========================================================================
    # СЦЕНАРИЙ 4. Ручная смена статуса (для демонстрации статусной модели)
    # =========================================================================
    def change_status(self, order_id: int, new_status: str, reason: str | None) -> dict[str, Any]:
        """
        Перевести заказ в произвольный статус.

        Ручка сделана специально для занятия: попробуйте перевести новый заказ
        сразу в DELIVERED — процедура базы данных не даст этого сделать
        и вернёт ошибку 422. Так на живом примере видно, что статусная модель
        не «нарисована в документе», а работает.
        """
        self._get_order_or_404(order_id)
        self.repository.change_status(order_id, new_status, reason, "manual")
        return self.get_order(order_id)

    # =========================================================================
    # Чтение
    # =========================================================================
    def get_order(self, order_id: int) -> dict[str, Any]:
        """Карточка заказа: сам заказ + позиции + история статусов."""
        order = self._get_order_or_404(order_id)
        order["items"] = self.repository.get_items(order_id)
        order["status_history"] = self.repository.get_status_history(order_id)
        return order

    def list_orders(self, user_id: int | None, limit: int = 50) -> list[dict[str, Any]]:
        orders = self.repository.list_orders(user_id, limit)
        for order in orders:
            order["items"] = self.repository.get_items(order["id"])
            order["status_history"] = []
        return orders

    def get_status_model(self) -> list[dict[str, Any]]:
        """Статусная модель заказа — тот самый справочник из базы."""
        return self.repository.get_allowed_transitions()

    def _get_order_or_404(self, order_id: int) -> dict[str, Any]:
        order = self.repository.get_order(order_id)
        if order is None:
            raise NotFoundError("Заказ не найден", {"order_id": order_id})
        return order
