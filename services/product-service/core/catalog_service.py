"""
Бизнес-логика каталога.

ЗДЕСЬ ХОРОШО ВИДНО ДВА СПОСОБА ПОЛУЧИТЬ ОДНИ И ТЕ ЖЕ ДАННЫЕ — тема
для отдельного разговора с учениками про межсервисное взаимодействие.

  Способ А (list_catalog): взять остатки из ПРЕДСТАВЛЕНИЯ в общей базе.
      + один запрос, быстро;
      − работает, только пока база общая. В настоящей микросервисной
        системе product-service не имеет доступа к таблицам склада.

  Способ Б (get_product_with_live_stock): спросить остаток У СОСЕДНЕГО СЕРВИСА
        по HTTP.
      + честные границы: каждый сервис владеет своими данными;
      − сетевой вызов: медленнее, может упасть, нужен таймаут и запасной план.

В проекте намеренно оставлены оба, чтобы показать разницу и цену каждого решения.
"""

import logging
from typing import Any

from libs.common.config import AppConfig
from libs.common.errors import NotFoundError, UpstreamServiceError, ValidationError
from libs.common.http_client import ServiceClient

from repositories.product_repository import ProductRepository
from validators.product_validator import ProductValidator
from utils.sku import is_valid_sku, normalize_sku

log = logging.getLogger(__name__)


class CatalogService:
    def __init__(self, config: AppConfig, repository: ProductRepository, validator: ProductValidator) -> None:
        self.repository = repository
        self.validator = validator
        # Клиент к соседу создаётся один раз при старте, а не на каждый запрос.
        self.inventory_client = ServiceClient(
            target_service="inventory-service",
            base_url=config.endpoints.inventory,
            cfg=config.http,
        )

    # ---- Способ А: данные из базы -------------------------------------------

    def list_catalog(self, category_code: str | None, only_available: bool) -> list[dict[str, Any]]:
        return self.repository.list_catalog(category_code, only_available)

    def list_categories(self) -> list[dict[str, Any]]:
        return self.repository.list_categories()

    def get_product(self, product_id: int) -> dict[str, Any]:
        product = self.repository.get_by_id(product_id)
        if product is None:
            raise NotFoundError("Товар не найден", {"product_id": product_id})
        return product

    # ---- Способ Б: остаток спрашиваем у соседа по HTTP -----------------------

    def get_product_with_live_stock(self, product_id: int) -> dict[str, Any]:
        """
        Карточка товара + остаток, полученный ПО СЕТИ от inventory-service.

        Обратите внимание на обработку недоступности соседа: карточку товара
        мы всё равно показываем, просто без точного остатка. Это называется
        «деградация функциональности» — система работает хуже, но работает.
        Такое поведение обязательно проговаривают в требованиях.
        """
        product = self.get_product(product_id)

        try:
            stock = self.inventory_client.get(f"/api/inventory/{product_id}")
            product["available_qty"] = stock["available_qty"]
            product["in_stock"] = stock["available_qty"] > 0
            product["stock_source"] = "inventory-service (по HTTP)"
        except UpstreamServiceError as exc:
            log.warning("Склад недоступен, показываем карточку без точного остатка: %s", exc.message)
            product["stock_source"] = "склад недоступен, остаток не подтверждён"

        return product

    # ---- Изменение каталога --------------------------------------------------

    def create_product(self, sku: str, name: str, description: str, category_id: int, price: float) -> int:
        # Сначала приводим артикул к каноническому виду (утилита),
        # и только потом проверяем уникальность — иначе 'el-1010' и 'EL-1010'
        # прошли бы как два разных товара.
        sku = normalize_sku(sku)
        if not is_valid_sku(sku):
            raise ValidationError(
                "Артикул должен быть в формате XX-0000, например EL-1010",
                {"field": "sku", "value": sku},
            )

        self.validator.validate_new_product(
            sku=sku,
            price=price,
            sku_exists=self.repository.sku_exists(sku),
            category_exists=self.repository.category_exists(category_id),
        )
        product_id = self.repository.create(sku, name, description, category_id, price)
        log.info("Создан товар id=%s sku=%s", product_id, sku)
        return product_id

    def update_price(self, product_id: int, new_price: float) -> dict[str, Any]:
        """
        Смена цены.

        После UPDATE сработает ТРИГГЕР и сам запишет строку в price_history —
        в коде сервиса этого не видно, и это классическая ловушка при анализе:
        часть логики системы живёт в базе. Поэтому аналитик должен уметь
        смотреть не только код, но и объекты БД.
        """
        current = self.repository.get_short_info(product_id)
        if current is None:
            raise NotFoundError("Товар не найден", {"product_id": product_id})

        self.validator.validate_price_change(float(current["price"]), new_price)
        self.repository.update_price(product_id, new_price)
        log.info("Цена товара id=%s изменена: %s -> %s", product_id, current["price"], new_price)

        return {
            "product_id": product_id,
            "old_price": float(current["price"]),
            "new_price": new_price,
            "history": self.repository.get_price_history(product_id),
        }

    # ---- Служебное API для соседей ------------------------------------------

    def get_price_for_order(self, product_id: int) -> dict[str, Any]:
        """
        Цена и название товара для order-service.

        Здесь цена берётся через ФУНКЦИЮ БД fn_product_price, которая сама
        проверяет, что товар существует и активен. Ошибки функции превращаем
        в понятные ошибки API.
        """
        info = self.repository.get_short_info(product_id)
        if info is None:
            raise NotFoundError("Товар не найден", {"product_id": product_id})

        try:
            price = self.repository.get_price_via_function(product_id)
        except Exception as exc:  # noqa: BLE001
            # Функция БД бросает исключение с текстом «Товар N снят с продажи».
            # Превращаем его в бизнес-ошибку сервиса.
            raise ValidationError("Товар недоступен для заказа", {"product_id": product_id, "reason": str(exc)})

        return {
            "product_id": product_id,
            "product_name": info["product_name"],
            "price": float(price),
            "is_active": info["is_active"],
        }

    def get_prices_for_order_bulk(self, product_ids: list[int]) -> list[dict[str, Any]]:
        """
        Цены сразу для списка товаров — одним запросом.

        Зачем это появилось: раньше order-service запрашивал цену отдельным
        HTTP-вызовом на каждую позицию заказа. Заказ из десяти позиций —
        десять вызовов по сети. Это называется «проблема N+1».

        Правило проверки то же, что и для одиночной ручки: если хотя бы один
        товар не найден или снят с продажи, заказ собрать нельзя — возвращаем
        ошибку с указанием проблемных товаров, а не молча пропускаем их.
        Иначе покупатель получил бы заказ без части позиций.
        """
        if not product_ids:
            raise ValidationError("Список товаров пуст", {"field": "ids"})

        unique_ids = sorted(set(product_ids))
        rows = self.repository.get_short_info_many(unique_ids)
        found = {row["product_id"]: row for row in rows}

        missing = [pid for pid in unique_ids if pid not in found]
        if missing:
            raise NotFoundError("Часть товаров не найдена", {"product_ids": missing})

        inactive = [pid for pid, row in found.items() if not row["is_active"]]
        if inactive:
            raise ValidationError("Часть товаров недоступна для заказа", {"product_ids": inactive})

        log.info("Отдали цены списком: %s позиций одним запросом", len(unique_ids))

        return [
            {
                "product_id": row["product_id"],
                "product_name": row["product_name"],
                "price": float(row["price"]),
                "is_active": row["is_active"],
            }
            for row in rows
        ]
