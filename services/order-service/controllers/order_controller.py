"""Контроллер заказов."""

from typing import Any

from config.settings import MAX_ORDER_AMOUNT, MAX_QTY_PER_ITEM, RESERVATION_TTL_MINUTES, config
from core.order_service import OrderService
from repositories.order_repository import OrderRepository
from validators.order_validator import OrderValidator
from models.order_schemas import CancelOrderRequest, CreateOrderRequest

# Сборка зависимостей сервиса. Здесь видно, что бизнес-параметры
# (лимиты, срок резерва) приходят из конфига, а не «зашиты» в логику.
repository = OrderRepository()
_validator = OrderValidator(max_qty_per_item=MAX_QTY_PER_ITEM, max_order_amount=MAX_ORDER_AMOUNT)
_service = OrderService(
    config=config,
    repository=repository,
    validator=_validator,
    reservation_ttl_minutes=RESERVATION_TTL_MINUTES,
)


class OrderController:
    def create_order(self, request: CreateOrderRequest) -> dict[str, Any]:
        items = [{"product_id": i.product_id, "qty": i.qty} for i in request.items]
        return _service.create_order(
            user_id=request.user_id,
            items=items,
            delivery_address=request.delivery_address,
            comment=request.comment,
        )

    def get_order(self, order_id: int) -> dict[str, Any]:
        return _service.get_order(order_id)

    def list_orders(self, user_id: int | None, limit: int) -> list[dict[str, Any]]:
        return _service.list_orders(user_id, limit)

    def pay_order(self, order_id: int) -> dict[str, Any]:
        return _service.pay_order(order_id)

    def cancel_order(self, order_id: int, request: CancelOrderRequest) -> dict[str, Any]:
        return _service.cancel_order(order_id, request.reason)

    def change_status(self, order_id: int, new_status: str, reason: str | None) -> dict[str, Any]:
        return _service.change_status(order_id, new_status, reason)

    def get_status_model(self) -> list[dict[str, Any]]:
        return _service.get_status_model()

    def list_outbox(self, limit: int) -> list[dict[str, Any]]:
        return repository.list_outbox(limit)
