"""
ДЖОБА: отмена неоплаченных заказов.

БИЗНЕС-ПРАВИЛО: если заказ зарезервирован, но не оплачен за N минут,
он отменяется, а товар возвращается в продажу.

Разбор для занятия — обратите внимание на порядок действий:
  1. найти просроченные заказы;
  2. попросить склад снять резерв;
  3. перевести заказ в CANCELLED (процедура сама положит событие в outbox);
  4. письмо об отмене уедет другой джобой — outbox_dispatch_job.

Две джобы работают в связке и ничего не знают друг о друге.
Их связывает только таблица outbox. Это и есть слабая связанность.

⚠️ Тонкость, которую любят спрашивать на собеседовании:
эта джоба и джоба снятия резервов в inventory-service делают ПОХОЖУЮ работу,
но у них разная ответственность. Склад отвечает за товар (снять резерв),
заказы — за статус заказа. Каждый сервис чинит СВОИ данные.
"""

import logging

from libs.common.config import AppConfig
from libs.common.http_client import ServiceClient

from repositories.order_repository import OrderRepository

log = logging.getLogger(__name__)


class OrderCleanupJob:
    def __init__(self, config: AppConfig, repository: OrderRepository, timeout_minutes: int) -> None:
        self.repository = repository
        self.timeout_minutes = timeout_minutes
        self.inventory_client = ServiceClient("inventory-service", config.endpoints.inventory, config.http)

    def run(self) -> None:
        expired_orders = self.repository.find_expired_unpaid_orders(self.timeout_minutes)
        if not expired_orders:
            return

        log.info("Джоба отмены: найдено %s неоплаченных заказов старше %s мин.",
                 len(expired_orders), self.timeout_minutes)

        for order in expired_orders:
            order_id = order["id"]
            try:
                self.inventory_client.post(
                    "/internal/inventory/release",
                    json={"order_id": order_id, "reason": "EXPIRED"},
                )
                self.repository.change_status(
                    order_id, "CANCELLED", "Не оплачен вовремя", "order_cleanup_job"
                )
                log.info("Заказ %s отменён по таймауту оплаты", order_id)
            except Exception as exc:  # noqa: BLE001
                # Один проблемный заказ не должен мешать обработке остальных.
                # На следующем запуске джоба попробует его снова —
                # запрос find_expired_unpaid_orders всё так же его найдёт.
                log.warning("Не удалось отменить заказ %s: %s", order_id, exc)
