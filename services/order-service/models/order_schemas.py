"""Схемы API сервиса заказов."""

from datetime import datetime

from pydantic import BaseModel, Field


class OrderItemRequest(BaseModel):
    product_id: int = Field(..., description="Идентификатор товара из каталога")
    qty: int = Field(..., gt=0, le=100, description="Количество штук")


class CreateOrderRequest(BaseModel):
    """
    Тело запроса POST /api/orders.

    Обратите внимание: клиент НЕ присылает цену и название товара.
    Он присылает только идентификатор и количество. Цену сервис узнаёт сам
    у product-service — иначе покупатель мог бы прислать свою цену.
    Это базовое правило безопасности: не доверяй данным клиента.
    """

    user_id: int = Field(..., description="Кто заказывает")
    items: list[OrderItemRequest] = Field(..., min_length=1, description="Позиции заказа")
    delivery_address: str = Field(..., min_length=5, max_length=500, examples=["Москва, ул. Ленина, д. 1"])
    comment: str | None = Field(None, max_length=500)


class OrderItemResponse(BaseModel):
    product_id: int
    product_name: str = Field(..., description="Название на момент заказа (снимок)")
    unit_price: float = Field(..., description="Цена на момент заказа (снимок)")
    qty: int
    line_total: float = Field(..., description="Сумма строки, вычисляется базой данных")


class OrderStatusHistoryItem(BaseModel):
    from_status: str | None
    to_status: str
    reason: str | None = None
    changed_at: str


class OrderResponse(BaseModel):
    """Карточка заказа."""

    id: int
    user_id: int
    status: str = Field(..., description="NEW | RESERVED | PAID | SHIPPED | DELIVERED | CANCELLED")
    total_amount: float
    delivery_address: str
    comment: str | None = None
    created_at: datetime
    paid_at: datetime | None = None
    cancelled_reason: str | None = None
    items: list[OrderItemResponse] = []
    status_history: list[OrderStatusHistoryItem] = []


class CancelOrderRequest(BaseModel):
    reason: str = Field("Отменён покупателем", max_length=200)


class OutboxMessageResponse(BaseModel):
    """Событие из очереди исходящих сообщений — для учебного просмотра."""

    id: int
    event_type: str
    status: str
    attempts: int
    created_at: str
    payload: dict
