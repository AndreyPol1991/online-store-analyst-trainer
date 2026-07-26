"""Схемы API сервиса товаров — контракт, который видно в Swagger на /docs."""

from pydantic import BaseModel, Field


class CategoryResponse(BaseModel):
    id: int
    code: str = Field(..., description="Машинный код категории", examples=["electronics"])
    name: str = Field(..., description="Название для человека", examples=["Электроника"])


class ProductResponse(BaseModel):
    """Карточка товара для витрины."""

    product_id: int
    sku: str = Field(..., description="Артикул товара")
    product_name: str
    description: str
    category_code: str
    category_name: str
    price: float = Field(..., description="Цена в рублях")
    image_url: str | None = Field(
        None,
        description="Относительный путь к изображению товара. В базе хранится только путь, сам файл лежит отдельно",
        examples=["img/EL-1001.jpg"],
    )
    available_qty: int = Field(..., description="Сколько штук можно купить прямо сейчас")
    in_stock: bool = Field(..., description="Есть ли товар в наличии")


class ProductPriceResponse(BaseModel):
    """
    Ответ служебной ручки /internal/products/{id}/price.

    Её вызывает order-service, когда собирает заказ: ему нужны только
    название и цена, вся остальная карточка товара не нужна.
    Это нормальная практика — делать «узкие» служебные контракты.
    """

    product_id: int
    product_name: str
    price: float
    is_active: bool


class ProductPricesResponse(BaseModel):
    """
    Ответ ручки `GET /internal/products/prices` — цены сразу для списка товаров.

    Появилась, чтобы order-service делал ОДИН запрос вместо запроса на каждую
    позицию заказа (проблема N+1). Одиночная ручка сохранена: её удаление
    было бы ломающим изменением контракта.
    """

    items: list[ProductPriceResponse] = Field(..., description="Цены в порядке возрастания id товара")


class CreateProductRequest(BaseModel):
    sku: str = Field(..., min_length=3, max_length=32, examples=["EL-1010"])
    name: str = Field(..., min_length=3, max_length=200)
    description: str = ""
    category_id: int
    price: float = Field(..., gt=0, description="Цена должна быть больше нуля")


class UpdatePriceRequest(BaseModel):
    price: float = Field(..., gt=0, description="Новая цена. Старая уедет в price_history триггером")


class PriceHistoryResponse(BaseModel):
    """История цен — её пишет ТРИГГЕР базы данных, а не код сервиса."""

    old_price: float
    new_price: float
    changed_at: str
