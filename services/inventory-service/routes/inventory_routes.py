"""
Карта адресов сервиса склада.

    GET  /api/inventory                        — сводка по складу
    GET  /api/inventory/{product_id}           — остаток по товару
    GET  /api/inventory/{product_id}/movements — журнал движений товара
    POST /api/inventory/{product_id}/receipt   — приход товара
    GET  /api/inventory/reservations/{order}   — резервы по заказу

    POST /internal/inventory/reserve           — зарезервировать под заказ
    POST /internal/inventory/consume           — списать после оплаты
    POST /internal/inventory/release           — снять резерв

Три служебные ручки вызывает order-service. Именно они видны в панели
трассировки как переходы order-service -> inventory-service.
"""

from typing import Any

from fastapi import APIRouter, Path

from controllers.inventory_controller import InventoryController
from models.inventory_schemas import (
    ConsumeRequest,
    OperationResult,
    ReceiptRequest,
    ReleaseRequest,
    ReserveRequest,
    StockOverviewResponse,
    StockResponse,
)

router = APIRouter()
controller = InventoryController()


@router.get("/api/inventory", response_model=list[StockOverviewResponse], tags=["Склад"],
            summary="Сводка по складу",
            description="Читается из представления `inventory_svc.v_stock_overview`.")
def get_overview() -> Any:
    return controller.get_overview()


@router.get("/api/inventory/reservations/{order_id}", tags=["Склад"],
            summary="Резервы по заказу",
            description="Удобно показывать на занятии рядом с карточкой заказа: "
                        "видно статус резерва и время, до которого он держится.")
def get_reservations(order_id: int) -> Any:
    return controller.get_reservations(order_id)


@router.get("/api/inventory/{product_id}", response_model=StockResponse, tags=["Склад"],
            summary="Остаток по товару",
            description="`available_qty` считается функцией БД `inventory_svc.fn_available_qty`.")
def get_stock(product_id: int = Path(..., description="Идентификатор товара")) -> Any:
    return controller.get_stock(product_id)


@router.get("/api/inventory/{product_id}/movements", tags=["Склад"],
            summary="Журнал движений товара",
            description="История: приход, резерв, списание, возврат. Отвечает на вопрос "
                        "«почему остаток именно такой».")
def get_movements(product_id: int) -> Any:
    return controller.get_movements(product_id)


@router.post("/api/inventory/{product_id}/receipt", response_model=OperationResult, tags=["Склад"],
             summary="Оприходовать поступление товара")
def receipt(request: ReceiptRequest, product_id: int = Path(...)) -> Any:
    return controller.receipt(product_id, request)


# --- Служебные ручки для order-service ---------------------------------------

@router.post("/internal/inventory/reserve", response_model=OperationResult,
             tags=["Служебное API (для других сервисов)"],
             summary="Зарезервировать товар под заказ",
             description=(
                 "Вызывает процедуру `inventory_svc.sp_reserve_stock` по каждой позиции.\n\n"
                 "Работает по правилу «всё или ничего»: если по одной позиции не хватило "
                 "товара, ранее сделанные резервы этого заказа снимаются.\n\n"
                 "**Ошибки:** `BUSINESS_RULE_VIOLATED` (422) — не хватает остатка; "
                 "`NOT_FOUND` (404) — товара нет на складе."
             ))
def reserve(request: ReserveRequest) -> Any:
    return controller.reserve(request)


@router.post("/internal/inventory/consume", response_model=OperationResult,
             tags=["Служебное API (для других сервисов)"],
             summary="Списать зарезервированный товар после оплаты",
             description="Вызывает процедуру `inventory_svc.sp_consume_reservation`.")
def consume(request: ConsumeRequest) -> Any:
    return controller.consume(request)


@router.post("/internal/inventory/release", response_model=OperationResult,
             tags=["Служебное API (для других сервисов)"],
             summary="Снять резерв (заказ отменён)",
             description="Вызывает процедуру `inventory_svc.sp_release_reservation`.")
def release(request: ReleaseRequest) -> Any:
    return controller.release(request)
