"""Контроллер склада."""

from typing import Any

from core.stock_service import StockService
from repositories.inventory_repository import InventoryRepository
from validators.stock_validator import StockValidator
from models.inventory_schemas import ConsumeRequest, ReceiptRequest, ReleaseRequest, ReserveRequest

_service = StockService(InventoryRepository(), StockValidator())


class InventoryController:
    def get_stock(self, product_id: int) -> dict[str, Any]:
        return _service.get_stock(product_id)

    def get_overview(self) -> list[dict[str, Any]]:
        return _service.get_overview()

    def reserve(self, request: ReserveRequest) -> dict[str, Any]:
        items = [{"product_id": i.product_id, "qty": i.qty} for i in request.items]
        return _service.reserve(request.order_id, items, request.ttl_minutes)

    def consume(self, request: ConsumeRequest) -> dict[str, Any]:
        return _service.consume(request.order_id)

    def release(self, request: ReleaseRequest) -> dict[str, Any]:
        return _service.release(request.order_id, request.reason)

    def receipt(self, product_id: int, request: ReceiptRequest) -> dict[str, Any]:
        return _service.receipt(product_id, request.qty, request.reason)

    def get_reservations(self, order_id: int) -> list[dict[str, Any]]:
        return _service.get_reservations(order_id)

    def get_movements(self, product_id: int) -> list[dict[str, Any]]:
        return _service.get_movements(product_id)
