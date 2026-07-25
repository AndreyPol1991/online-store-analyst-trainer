"""
ДЖОБА: доставка событий из outbox.

ЭТО ВТОРАЯ ПОЛОВИНА ШАБЛОНА «TRANSACTIONAL OUTBOX».
Первая половина — процедура sp_change_order_status, которая кладёт событие
в таблицу order_svc.outbox_messages в одной транзакции со сменой статуса.

Что делает джоба каждые 5 секунд:
  1. берёт из таблицы события со статусом NEW;
  2. превращает событие в понятный человеку текст;
  3. отправляет его user-service по HTTP (POST /internal/notifications);
  4. успех  -> помечает событие SENT;
     ошибка -> увеличивает счётчик попыток, оставляет NEW и повторит позже;
     после 5 неудач -> FAILED, дальше разбирают руками.

ПОЧЕМУ ТАК, А НЕ ПРОСТО «ОТПРАВИТЬ ПИСЬМО СРАЗУ»:
если user-service лежит, отправка «сразу» либо потеряет письмо, либо
не даст завершить оплату. С outbox заказ оплачивается всегда,
а письмо доставляется, как только сосед поднимется.

ЭТО ЖЕ И ЕСТЬ АСИНХРОННОЕ МЕЖСЕРВИСНОЕ ВЗАИМОДЕЙСТВИЕ.
В больших системах вместо таблицы берут Kafka или RabbitMQ, но идея та же.
"""

import logging

from libs.common.config import AppConfig
from libs.common.http_client import ServiceClient

from repositories.order_repository import OrderRepository
from utils.money import format_money

log = logging.getLogger(__name__)

# Тексты писем по типам событий. Обратите внимание: тексты уведомлений —
# зона ответственности аналитика, поэтому они собраны в одном месте.
EVENT_TEMPLATES: dict[str, tuple[str, str]] = {
    "ORDER_RESERVED":  ("Заказ оформлен",  "Заказ №{order_id} на сумму {total_amount} оформлен. Ожидаем оплату."),
    "ORDER_PAID":      ("Заказ оплачен",   "Заказ №{order_id} оплачен на сумму {total_amount} Готовим к отправке."),
    "ORDER_CANCELLED": ("Заказ отменён",   "Заказ №{order_id} отменён. Причина: {reason}."),
    "ORDER_SHIPPED":   ("Заказ отправлен", "Заказ №{order_id} передан в доставку."),
    "ORDER_DELIVERED": ("Заказ доставлен", "Заказ №{order_id} доставлен. Спасибо за покупку!"),
}


class OutboxDispatchJob:
    """Джоба оформлена классом, потому что ей нужен клиент к user-service."""

    def __init__(self, config: AppConfig, repository: OrderRepository) -> None:
        self.repository = repository
        self.user_client = ServiceClient("user-service", config.endpoints.user, config.http)

    def run(self) -> None:
        messages = self.repository.fetch_new_outbox_messages(limit=20)
        if not messages:
            return

        log.info("Джоба outbox: найдено %s событий к отправке", len(messages))

        for message in messages:
            try:
                self._dispatch(message)
                self.repository.mark_outbox_sent(message["id"])
                log.info("Событие %s (%s) доставлено", message["id"], message["event_type"])
            except Exception as exc:  # noqa: BLE001
                # Не роняем всю джобу из-за одного события: остальные должны уйти.
                self.repository.mark_outbox_failed(message["id"], str(exc))
                log.warning("Событие %s не доставлено (попытка %s): %s",
                            message["id"], message["attempts"] + 1, exc)

    def _dispatch(self, message: dict) -> None:
        payload = message["payload"]
        template = EVENT_TEMPLATES.get(message["event_type"])

        if template is None:
            # Событие, для которого нет текста письма, — не ошибка.
            # Просто помечаем отправленным и идём дальше.
            log.debug("Событие %s не требует уведомления", message["event_type"])
            return

        subject, body_template = template
        body = body_template.format(
            order_id=payload.get("order_id"),
            # Сумму форматирует утилита — один формат на все письма
            total_amount=format_money(payload.get("total_amount") or 0),
            reason=payload.get("reason") or "не указана",
        )

        self.user_client.post(
            "/internal/notifications",
            json={
                "user_id": payload["user_id"],
                "subject": subject,
                "body": body,
                "channel": "EMAIL",
            },
        )
