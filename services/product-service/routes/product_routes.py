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


@router.get("/internal/products/{product_id}/price", response_model=ProductPriceResponse,
            tags=["Служебное API (для других сервисов)"],
            summary="Цена и название товара для сборки заказа",
            description="Вызывается order-service при создании заказа. "
                        "Цена вычисляется функцией БД `product_svc.fn_product_price`.")
def get_price_for_order(product_id: int) -> Any:
    return controller.get_price_for_order(product_id)
