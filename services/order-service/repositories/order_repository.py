"""
Репозиторий заказов.

Здесь встречаются все три способа работы с базой:
  * обычные запросы          — создание заказа и чтение карточки;
  * вызов ПРОЦЕДУРЫ          — смена статуса (sp_change_order_status);
  * работа с очередью outbox — чтение и пометка отправленных событий.
"""

import json
import logging
from typing import Any

import psycopg

from libs.common import db
from libs.common.errors import BusinessRuleError, NotFoundError

log = logging.getLogger(__name__)

ERRCODE_BUSINESS_RULE = "P0001"
ERRCODE_NOT_FOUND = "P0002"


class OrderRepository:
    """Доступ к таблицам и процедурам order_svc.*"""

    # ---- Создание -----------------------------------------------------------

    def create_order(self, user_id: int, delivery_address: str, comment: str | None) -> int:
        row = db.fetch_one(
            """
            INSERT INTO order_svc.orders (user_id, status, delivery_address, comment)
            VALUES (%s, 'NEW', %s, %s)
            RETURNING id
            """,
            (user_id, delivery_address, comment),
        )
        return row["id"]  # type: ignore[index]

    def add_item(self, order_id: int, product_id: int, product_name: str, unit_price: float, qty: int) -> None:
        """
        Добавить позицию.

        После вставки сработает ТРИГГЕР trg_order_items_recalc и пересчитает
        orders.total_amount. В коде сервиса сумма не считается вообще —
        она всегда согласована с позициями.
        """
        db.execute(
            """
            INSERT INTO order_svc.order_items (order_id, product_id, product_name, unit_price, qty)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (order_id, product_id, product_name, unit_price, qty),
        )

    # ---- Чтение -------------------------------------------------------------

    def get_order(self, order_id: int) -> dict[str, Any] | None:
        return db.fetch_one(
            """
            SELECT id, user_id, status, total_amount, delivery_address, comment,
                   created_at, paid_at, cancelled_reason
            FROM order_svc.orders
            WHERE id = %s
            """,
            (order_id,),
        )

    def get_items(self, order_id: int) -> list[dict[str, Any]]:
        return db.fetch_all(
            """
            SELECT product_id, product_name, unit_price, qty, line_total
            FROM order_svc.order_items
            WHERE order_id = %s
            ORDER BY id
            """,
            (order_id,),
        )

    def get_status_history(self, order_id: int) -> list[dict[str, Any]]:
        return db.fetch_all(
            """
            SELECT from_status, to_status, reason,
                   to_char(changed_at, 'DD.MM.YYYY HH24:MI:SS') AS changed_at
            FROM order_svc.order_status_history
            WHERE order_id = %s
            ORDER BY id
            """,
            (order_id,),
        )

    def list_orders(self, user_id: int | None, limit: int = 50) -> list[dict[str, Any]]:
        if user_id is not None:
            return db.fetch_all(
                """
                SELECT id, user_id, status, total_amount, delivery_address, comment,
                       created_at, paid_at, cancelled_reason
                FROM order_svc.orders
                WHERE user_id = %s
                ORDER BY id DESC
                LIMIT %s
                """,
                (user_id, limit),
            )
        return db.fetch_all(
            """
            SELECT id, user_id, status, total_amount, delivery_address, comment,
                   created_at, paid_at, cancelled_reason
            FROM order_svc.orders
            ORDER BY id DESC
            LIMIT %s
            """,
            (limit,),
        )

    def get_allowed_transitions(self) -> list[dict[str, Any]]:
        """Справочник переходов статусов — показываем его на витрине как «статусную модель»."""
        return db.fetch_all(
            "SELECT from_status, to_status, description "
            "FROM order_svc.order_status_transitions ORDER BY from_status, to_status"
        )

    # ---- Смена статуса через ПРОЦЕДУРУ --------------------------------------

    def change_status(self, order_id: int, new_status: str,
                      reason: str | None = None, changed_by: str = "system") -> None:
        """
        Сменить статус заказа.

        В базу уходит: CALL order_svc.sp_change_order_status(%s, %s, %s, %s)

        Процедура сама проверит допустимость перехода по справочнику,
        запишет историю и положит событие в outbox. Три действия одним вызовом,
        в одной транзакции.
        """
        try:
            db.call_procedure("order_svc.sp_change_order_status", order_id, new_status, reason, changed_by)
        except psycopg.Error as exc:
            message = str(exc).strip().splitlines()[0]
            log.warning("Ошибка смены статуса [%s]: %s", exc.sqlstate, message)

            if exc.sqlstate == ERRCODE_NOT_FOUND:
                raise NotFoundError("Заказ не найден", {"order_id": order_id})
            if exc.sqlstate == ERRCODE_BUSINESS_RULE:
                raise BusinessRuleError(
                    "Недопустимая смена статуса заказа",
                    {"order_id": order_id, "requested_status": new_status, "database_message": message},
                )
            raise

    # ---- Джобы --------------------------------------------------------------

    def find_expired_unpaid_orders(self, timeout_minutes: int) -> list[dict[str, Any]]:
        """
        Найти заказы, которые зарезервированы, но не оплачены вовремя.

        Используется джобой order_cleanup_job.
        """
        return db.fetch_all(
            """
            SELECT id, user_id, created_at
            FROM order_svc.orders
            WHERE status = 'RESERVED'
              AND created_at < now() - make_interval(mins => %s)
            ORDER BY id
            LIMIT 50
            """,
            (timeout_minutes,),
        )

    # ---- Outbox --------------------------------------------------------------

    def fetch_new_outbox_messages(self, limit: int = 20) -> list[dict[str, Any]]:
        """
        Взять неотправленные события.

        FOR UPDATE SKIP LOCKED — стандартный приём для очередей: если джоба
        запущена в двух копиях сервиса, они берут РАЗНЫЕ строки и не мешают
        друг другу. Без этого одно письмо ушло бы дважды.

        Честная оговорка для занятия: в этом учебном коде блокировка живёт
        только на время самого SELECT, поэтому полной защиты она не даёт.
        В боевом варианте выборка, отправка и пометка «отправлено» выполняются
        в ОДНОЙ транзакции — тогда SKIP LOCKED работает как надо.
        """
        return db.fetch_all(
            """
            SELECT id, aggregate_id, event_type, payload, attempts
            FROM order_svc.outbox_messages
            WHERE status = 'NEW'
            ORDER BY id
            LIMIT %s
            FOR UPDATE SKIP LOCKED
            """,
            (limit,),
        )

    def mark_outbox_sent(self, message_id: int) -> None:
        db.execute(
            "UPDATE order_svc.outbox_messages SET status = 'SENT', sent_at = now() WHERE id = %s",
            (message_id,),
        )

    def mark_outbox_failed(self, message_id: int, error: str, max_attempts: int = 5) -> None:
        """
        Отметить неудачную попытку.

        После max_attempts попыток сообщение переводится в FAILED и больше
        не берётся в работу. Такие «мёртвые» сообщения разбирают вручную —
        в больших системах для них заводят отдельную очередь (dead letter queue).
        """
        db.execute(
            """
            UPDATE order_svc.outbox_messages
            SET attempts   = attempts + 1,
                last_error = %s,
                status     = CASE WHEN attempts + 1 >= %s THEN 'FAILED' ELSE 'NEW' END
            WHERE id = %s
            """,
            (error[:500], max_attempts, message_id),
        )

    def list_outbox(self, limit: int = 30) -> list[dict[str, Any]]:
        rows = db.fetch_all(
            """
            SELECT id, event_type, status, attempts, payload,
                   to_char(created_at, 'HH24:MI:SS') AS created_at
            FROM order_svc.outbox_messages
            ORDER BY id DESC
            LIMIT %s
            """,
            (limit,),
        )
        for row in rows:
            if isinstance(row["payload"], str):
                row["payload"] = json.loads(row["payload"])
        return rows
