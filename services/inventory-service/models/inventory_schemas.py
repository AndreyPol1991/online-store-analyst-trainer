"""Схемы API сервиса склада."""

from pydantic import BaseModel, Field


class StockResponse(BaseModel):
    """Остаток по одному товару."""

    product_id: int
    on_hand_qty: int = Field(..., description="Физически лежит на складе")
    reserved_qty: int = Field(..., description="Обещано покупателям, но ещё не оплачено")
    available_qty: int = Field(..., description="Доступно к продаже = on_hand - reserved")


class StockOverviewResponse(BaseModel):
    """Строка сводки по складу (представление v_stock_overview)."""

    product_id: int
    product_name: str | None = None
    sku: str | None = None
    on_hand_qty: int
    reserved_qty: int
    available_qty: int
    active_reservations: int


class ReserveItem(BaseModel):
    product_id: int
    qty: int = Field(..., gt=0, description="Сколько штук резервируем")


class ReserveRequest(BaseModel):
    """
    Запрос на резервирование под заказ.

    Резервируем СРАЗУ ВСЕ позиции заказа одним запросом. Это важно:
    если по одной позиции товара не хватило, заказ не должен остаться
    с наполовину зарезервированным содержимым.
    """

    order_id: int = Field(..., description="Заказ, под который держим товар")
    items: list[ReserveItem] = Field(..., min_length=1)
    ttl_minutes: int = Field(15, ge=1, le=1440, description="Сколько минут держать резерв")


class ReleaseRequest(BaseModel):
    order_id: int
    reason: str = Field("RELEASED", description="RELEASED — отмена, EXPIRED — истёк срок")


class ConsumeRequest(BaseModel):
    order_id: int = Field(..., description="Оплаченный заказ, товар по которому нужно списать")


class ReceiptRequest(BaseModel):
    """Приход товара на склад."""

    qty: int = Field(..., gt=0, description="Сколько штук поступило")
    reason: str = Field("Поступление от поставщика", max_length=200)


class OperationResult(BaseModel):
    order_id: int | None = None
    product_id: int | None = None
    status: str
    message: str
