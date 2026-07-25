"""
Карта адресов сервиса заказов.

    POST  /api/orders                  — создать заказ (главный сценарий проекта)
    GET   /api/orders                  — список заказов
    GET   /api/orders/{id}             — карточка заказа с позициями и историей
    POST  /api/orders/{id}/pay         — оплатить
    POST  /api/orders/{id}/cancel      — отменить
    PATCH /api/orders/{id}/status      — произвольная смена статуса (для демонстрации)
    GET   /api/orders/meta/status-model— статусная модель заказа из справочника БД
    GET   /api/orders/meta/outbox      — очередь исходящих событий
"""

from typing import Any

from fastapi import APIRouter, Body, Path, Query

from controllers.order_controller import OrderController
from models.order_schemas import CancelOrderRequest, CreateOrderRequest, OrderResponse

router = APIRouter()
controller = OrderController()


@router.post(
    "/api/orders",
    response_model=OrderResponse,
    status_code=201,
    tags=["Заказы"],
    summary="Создать заказ",
    description=(
        "Главный сценарий проекта. За один вызов сервис:\n\n"
        "1. проверяет состав заказа (валидатор);\n"
        "2. запрашивает пользователя у **user-service**;\n"
        "3. запрашивает цены у **product-service**;\n"
        "4. создаёт заказ и позиции в своей базе;\n"
        "5. резервирует товар в **inventory-service**;\n"
        "6. переводит заказ в статус `RESERVED` процедурой `sp_change_order_status`.\n\n"
        "Если резерв не удался, заказ автоматически отменяется.\n\n"
        "**Ошибки:** `VALIDATION_ERROR` (400) — состав заказа; "
        "`BUSINESS_RULE_VIOLATED` (422) — пользователь не активен, лимит суммы, нет товара; "
        "`UPSTREAM_SERVICE_ERROR` (502) — соседний сервис недоступен.\n\n"
        "После вызова откройте панель «Трассировка» — там будут видны все "
        "межсервисные вызовы этого запроса."
    ),
)
def create_order(request: CreateOrderRequest) -> Any:
    return controller.create_order(request)


@router.get("/api/orders", response_model=list[OrderResponse], tags=["Заказы"],
            summary="Список заказов")
def list_orders(
    user_id: int | None = Query(None, description="Показать заказы только этого пользователя"),
    limit: int = Query(50, ge=1, le=200),
) -> Any:
    return controller.list_orders(user_id, limit)


@router.get("/api/orders/meta/status-model", tags=["Заказы"],
            summary="Статусная модель заказа",
            description="Разрешённые переходы статусов. Читается из таблицы "
                        "`order_svc.order_status_transitions` — то есть это НЕ картинка "
                        "в документации, а реально работающее правило.")
def get_status_model() -> Any:
    return controller.get_status_model()


@router.get("/api/orders/meta/outbox", tags=["Заказы"],
            summary="Очередь исходящих событий (outbox)",
            description="События, которые сервис заказов отправляет соседям. "
                        "Статус NEW — ещё не доставлено, SENT — доставлено джобой.")
def list_outbox(limit: int = Query(30, ge=1, le=200)) -> Any:
    return controller.list_outbox(limit)


@router.get("/api/orders/{order_id}", response_model=OrderResponse, tags=["Заказы"],
            summary="Карточка заказа",
            description="Заказ, его позиции и полная история смены статусов.")
def get_order(order_id: int = Path(..., description="Идентификатор заказа")) -> Any:
    return controller.get_order(order_id)


@router.post("/api/orders/{order_id}/pay", response_model=OrderResponse, tags=["Заказы"],
             summary="Оплатить заказ",
             description="Списывает зарезервированный товар в inventory-service "
                         "и переводит заказ в статус `PAID`.\n\n"
                         "**Ошибка:** `BUSINESS_RULE_VIOLATED` (422), если заказ не в статусе `RESERVED`.")
def pay_order(order_id: int) -> Any:
    return controller.pay_order(order_id)


@router.post("/api/orders/{order_id}/cancel", response_model=OrderResponse, tags=["Заказы"],
             summary="Отменить заказ",
             description="Снимает резерв товара и переводит заказ в `CANCELLED`.")
def cancel_order(order_id: int, request: CancelOrderRequest) -> Any:
    return controller.cancel_order(order_id, request)


@router.patch("/api/orders/{order_id}/status", response_model=OrderResponse, tags=["Заказы"],
              summary="Сменить статус вручную (учебная ручка)",
              description="Позволяет проверить статусную модель в действии. "
                          "Попробуйте перевести заказ из `NEW` сразу в `DELIVERED` — "
                          "процедура БД вернёт ошибку 422.")
def change_status(
    order_id: int = Path(...),
    new_status: str = Body(..., embed=True, examples=["SHIPPED"]),
    reason: str | None = Body(None, embed=True),
) -> Any:
    return controller.change_status(order_id, new_status, reason)
