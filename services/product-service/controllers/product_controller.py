"""Контроллер каталога: принять запрос -> позвать бизнес-логику -> вернуть ответ."""

from typing import Any

from libs.common.errors import ValidationError

from config.settings import config
from core.catalog_service import CatalogService
from repositories.product_repository import ProductRepository
from validators.product_validator import ProductValidator
from models.product_schemas import CreateProductRequest, UpdatePriceRequest

_service = CatalogService(config, ProductRepository(), ProductValidator())


class ProductController:
    def list_categories(self) -> list[dict[str, Any]]:
        return _service.list_categories()

    def list_products(self, category_code: str | None, only_available: bool) -> list[dict[str, Any]]:
        return _service.list_catalog(category_code, only_available)

    def get_product(self, product_id: int, live_stock: bool) -> dict[str, Any]:
        # Параметр live_stock переключает способ получения остатка:
        # False — из базы (быстро), True — запросом к inventory-service (честно).
        if live_stock:
            return _service.get_product_with_live_stock(product_id)
        return _service.get_product(product_id)

    def create_product(self, request: CreateProductRequest) -> dict[str, Any]:
        product_id = _service.create_product(
            sku=request.sku,
            name=request.name,
            description=request.description,
            category_id=request.category_id,
            price=request.price,
        )
        return {"product_id": product_id}

    def update_price(self, product_id: int, request: UpdatePriceRequest) -> dict[str, Any]:
        return _service.update_price(product_id, request.price)

    def get_price_for_order(self, product_id: int) -> dict[str, Any]:
        return _service.get_price_for_order(product_id)

    def get_prices_for_order(self, ids: str) -> dict[str, Any]:
        """
        Параметр приходит строкой «1,3,5» — разбираем её здесь, в контроллере.

        Это как раз работа контроллера: превратить то, что пришло по HTTP,
        в понятные бизнес-логике данные. Сама логика про запятые ничего не знает.
        """
        try:
            product_ids = [int(part) for part in ids.split(",") if part.strip()]
        except ValueError:
            raise ValidationError(
                "Параметр ids должен быть списком чисел через запятую",
                {"field": "ids", "value": ids},
            )
        return {"items": _service.get_prices_for_order_bulk(product_ids)}
