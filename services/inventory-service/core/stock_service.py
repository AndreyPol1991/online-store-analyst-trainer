"""
Бизнес-логика склада.

Ключевой сценарий проекта — РЕЗЕРВИРОВАНИЕ ПОД ЗАКАЗ. Читайте метод reserve():
там показано правило «всё или ничего», которое аналитик обязан описывать явно.
"""

import logging
from typing import Any

from libs.common.errors import BusinessRuleError, NotFoundError

from repositories.inventory_repository import InventoryRepository
from validators.stock_validator import StockValidator

log = logging.getLogger(__name__)


class StockService:
    def __init__(self, repository: InventoryRepository, validator: StockValidator) -> None:
        self.repository = repository
        self.validator = validator

    def get_stock(self, product_id: int) -> dict[str, Any]:
        stock = self.repository.get_stock(product_id)
        if stock is None:
            # Товара нет на складе вовсе. Возвращаем нули, а не ошибку:
            # для витрины «нет на складе» — это нормальный ответ, а не сбой.
            return {"product_id": product_id, "on_hand_qty": 0, "reserved_qty": 0, "available_qty": 0}
        return stock

    def get_overview(self) -> list[dict[str, Any]]:
        return self.repository.get_overview()

    def reserve(self, order_id: int, items: list[dict[str, Any]], ttl_minutes: int) -> dict[str, Any]:
        """
        Зарезервировать все позиции заказа.

        ПРАВИЛО «ВСЁ ИЛИ НИЧЕГО»:
        если хотя бы по одной позиции товара не хватило, уже сделанные резервы
        по этому заказу снимаются. Заказ не может «частично зарезервироваться».

        Аналитику: именно такие компенсирующие действия — суть распределённых
        транзакций (шаблон Saga). В одной базе это делает ROLLBACK,
        а между сервисами приходится описывать явно.
        """
        # Дешёвые проверки — до похода в базу и до блокировок.
        self.validator.validate_reserve_request(order_id, items, ttl_minutes)

        reserved: list[dict[str, Any]] = []

        try:
            for item in items:
                self.repository.reserve(
                    order_id=order_id,
                    product_id=item["product_id"],
                    qty=item["qty"],
                    ttl_minutes=ttl_minutes,
                )
                reserved.append(item)
                log.info("Зарезервировано: заказ=%s товар=%s кол-во=%s",
                         order_id, item["product_id"], item["qty"])

        except (BusinessRuleError, NotFoundError):
            # КОМПЕНСАЦИЯ: откатываем то, что успели зарезервировать.
            if reserved:
                log.warning("Резерв не удался, снимаем %s уже зарезервированных позиций заказа %s",
                            len(reserved), order_id)
                self.repository.release(order_id, "RELEASED")
            raise

        return {
            "order_id": order_id,
            "status": "RESERVED",
            "message": f"Зарезервировано позиций: {len(reserved)}, срок резерва {ttl_minutes} мин.",
        }

    def consume(self, order_id: int) -> dict[str, Any]:
        """Списать товар после оплаты заказа."""
        self.repository.consume(order_id)
        log.info("Товар по заказу %s списан со склада", order_id)
        return {"order_id": order_id, "status": "CONSUMED", "message": "Товар списан со склада"}

    def release(self, order_id: int, reason: str) -> dict[str, Any]:
        """Снять резерв (заказ отменён)."""
        self.repository.release(order_id, reason)
        log.info("Резерв по заказу %s снят (%s)", order_id, reason)
        return {"order_id": order_id, "status": "RELEASED", "message": "Резерв снят, товар снова доступен"}

    def receipt(self, product_id: int, qty: int, reason: str) -> dict[str, Any]:
        """Оприходовать поступление товара."""
        self.repository.receipt(product_id, qty, reason)
        stock = self.get_stock(product_id)
        return {
            "product_id": product_id,
            "status": "RECEIVED",
            "message": f"Принято {qty} шт., доступно к продаже {stock['available_qty']} шт.",
        }

    def get_reservations(self, order_id: int) -> list[dict[str, Any]]:
        return self.repository.list_reservations(order_id)

    def get_movements(self, product_id: int) -> list[dict[str, Any]]:
        return self.repository.list_movements(product_id)
