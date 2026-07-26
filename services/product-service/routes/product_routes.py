"""
Карта адресов сервиса товаров.

    GET   /api/categories                    — список категорий
    GET   /api/products                      — витрина каталога (с фильтрами)
    GET   /api/products/{id}                 — карточка товара
    POST  /api/products                      — создать товар
    PATCH /api/products/{id}/price           — изменить цену (сработает триггер истории)
    GET   /internal/products/{id}/price      — цена для order-service

PATCH, а не PUT: PATCH меняет ЧАСТЬ объекта (только цену),
PUT заменяет объект целиком. Это различие часто спрашивают у аналитиков.
"""

from typing import Any

from fastapi import APIRouter, Path, Query

from controllers.product_controller import ProductController
from models.product_schemas import (
    CategoryResponse,
    CreateProductRequest,
    ProductPriceResponse,
    ProductPricesResponse,
    ProductResponse,
    UpdatePriceRequest,
)

router = APIRouter()
controller = ProductController()


@router.get("/api/categories", response_model=list[CategoryResponse], tags=["Каталог"],
            summary="Список категорий")
def list_categories() -> Any:
    return controller.list_categories()


@router.get("/api/products", response_model=list[ProductResponse], tags=["Каталог"],
            summary="Витрина каталога",
            description="Данные берутся из представления `product_svc.v_catalog`: "
                        "товар + категория + доступный остаток одним запросом.")
def list_products(
    category: str | None = Query(None, description="Код категории, например electronics"),
    only_available: bool = Query(False, description="Показывать только товары в наличии"),
) -> Any:
    return controller.list_products(category, only_available)


@router.get("/api/products/{product_id}", tags=["Каталог"],
            summary="Карточка товара",
            description="Если `live_stock=true`, остаток будет запрошен у inventory-service "
                        "по HTTP — этот вызов видно в панели трассировки.")
def get_product(
    product_id: int = Path(..., description="Идентификатор товара"),
    live_stock: bool = Query(False, description="Спросить остаток у сервиса склада по сети"),
) -> Any:
    return controller.get_product(product_id, live_stock)


@router.post("/api/products", status_code=201, tags=["Каталог"],
             summary="Создать товар",
             description="**Ошибки:** `CONFLICT` (409) — артикул занят; "
                         "`NOT_FOUND` (404) — нет такой категории.")
def create_product(request: CreateProductRequest) -> Any:
    return controller.create_product(request)


@router.patch("/api/products/{product_id}/price", tags=["Каталог"],
              summary="Изменить цену товара",
              description="После изменения строка автоматически попадает в `product_svc.price_history` "
                          "благодаря триггеру `trg_products_price_history`. "
                          "**Ошибка:** `VALIDATION_ERROR` (400) при изменении цены более чем на 50%.")
def update_price(request: UpdatePriceRequest, product_id: int = Path(...)) -> Any:
    return controller.update_price(product_id, request)


@router.get("/internal/products/prices", response_model=ProductPricesResponse,
            tags=["Служебное API (для других сервисов)"],
            summary="Цены сразу для списка товаров",
            description=(
                "Возвращает цены нескольких товаров **одним запросом**.\n\n"
                "Появилась, чтобы order-service не делал отдельный вызов на каждую позицию "
                "заказа — это «проблема N+1» (см. задачу #1).\n\n"
                "**Пример:** `GET /internal/products/prices?ids=1,3,6`\n\n"
                "**Ошибки:**\n"
                "- `NOT_FOUND` (404) — часть товаров не найдена, в `details.product_ids` их список\n"
                "- `VALIDATION_ERROR` (400) — часть товаров снята с продажи, либо `ids` не список чисел\n\n"
                "Правило «всё или ничего»: если хотя бы один товар недоступен, ответ — ошибка. "
                "Иначе заказ собрался бы без части позиций."
            ))
def get_prices_for_order(
    ids: str = Query(..., description="Идентификаторы товаров через запятую", examples=["1,3,6"]),
) -> Any:
    return controller.get_prices_for_order(ids)


@router.get("/internal/products/{product_id}/price", response_model=ProductPriceResponse,
            tags=["Служебное API (для других сервисов)"],
            summary="Цена и название одного товара",
            description="Одиночная версия. Оставлена для обратной совместимости — "
                        "её удаление было бы ломающим изменением контракта. "
                        "Для сборки заказа используйте `GET /internal/products/prices`.")
def get_price_for_order(product_id: int) -> Any:
    return controller.get_price_for_order(product_id)
