"""
Репозиторий склада.

ГЛАВНОЕ, ЧТО НАДО ЗДЕСЬ УВИДЕТЬ:
почти вся работа делается ПРОЦЕДУРАМИ базы данных. Код сервиса не пишет
«UPDATE stock SET reserved_qty = ...» — он вызывает `CALL sp_reserve_stock(...)`.

Почему так сделано:
  * резервирование — это несколько согласованных изменений, их нельзя разорвать;
  * блокировка строки (FOR UPDATE) корректно работает только внутри базы;
  * логика доступна не только сервису: её можно вызвать из скрипта миграции
    или из админского запроса, и правила всё равно не будут нарушены.

Здесь же показано, КАК ОШИБКА ИЗ БАЗЫ ПРЕВРАЩАЕТСЯ В ОШИБКУ API.
"""

import logging
from typing import Any

import psycopg

from libs.common import db
from libs.common.errors import BusinessRuleError, NotFoundError

log = logging.getLogger(__name__)

# Коды ошибок, которые процедуры выбрасывают через USING ERRCODE.
# Это «договор» между базой и сервисом — его стоит фиксировать в документации.
ERRCODE_BUSINESS_RULE = "P0001"   # RAISE EXCEPTION ... USING ERRCODE = 'P0001'
ERRCODE_NOT_FOUND = "P0002"


class InventoryRepository:
    """Доступ к таблицам и процедурам inventory_svc.*"""

    # ---- Чтение --------------------------------------------------------------

    def get_stock(self, product_id: int) -> dict[str, Any] | None:
        return db.fetch_one(
            """
            SELECT product_id,
                   on_hand_qty,
                   reserved_qty,
                   inventory_svc.fn_available_qty(product_id) AS available_qty
            FROM inventory_svc.stock
            WHERE product_id = %s
            """,
            (product_id,),
        )

    def get_overview(self) -> list[dict[str, Any]]:
        """Сводка по складу — читается из ПРЕДСТАВЛЕНИЯ."""
        return db.fetch_all("SELECT * FROM inventory_svc.v_stock_overview ORDER BY product_id")

    def list_reservations(self, order_id: int) -> list[dict[str, Any]]:
        return db.fetch_all(
            """
            SELECT id, product_id, qty, status,
                   to_char(expires_at, 'HH24:MI:SS') AS expires_at
            FROM inventory_svc.stock_reservations
            WHERE order_id = %s
            ORDER BY id
            """,
            (order_id,),
        )

    def list_movements(self, product_id: int, limit: int = 20) -> list[dict[str, Any]]:
        return db.fetch_all(
            """
            SELECT id, qty_delta, reason, order_id,
                   to_char(created_at, 'DD.MM HH24:MI:SS') AS created_at
            FROM inventory_svc.stock_movements
            WHERE product_id = %s
            ORDER BY id DESC
            LIMIT %s
            """,
            (product_id, limit),
        )

    def count_expired_reservations(self) -> int:
        row = db.fetch_one(
            """
            SELECT count(*) AS cnt
            FROM inventory_svc.stock_reservations
            WHERE status = 'ACTIVE' AND expires_at < now()
            """
        )
        return int(row["cnt"]) if row else 0

    # ---- Изменения: вызов ПРОЦЕДУР ------------------------------------------

    def reserve(self, order_id: int, product_id: int, qty: int, ttl_minutes: int) -> None:
        """
        Зарезервировать товар.

        В базу уходит: CALL inventory_svc.sp_reserve_stock(%s, %s, %s, %s)
        """
        try:
            db.call_procedure("inventory_svc.sp_reserve_stock", order_id, product_id, qty, ttl_minutes)
        except psycopg.Error as exc:
            self._translate_db_error(exc, product_id)

    def consume(self, order_id: int) -> None:
        """
        Списать зарезервированный товар после оплаты.

        Процедура откажет с P0001, если активных резервов по заказу нет —
        например, если резерв успела снять фоновая задача. Оплатить заказ
        без резерва нельзя (задача #3).
        """
        try:
            db.call_procedure("inventory_svc.sp_consume_reservation", order_id)
        except psycopg.Error as exc:
            self._translate_db_error(
                exc, None,
                business_message="Резерв по заказу не найден или уже снят — списывать нечего",
            )

    def release(self, order_id: int, reason: str) -> None:
        """Снять резерв."""
        try:
            db.call_procedure("inventory_svc.sp_release_reservation", order_id, reason)
        except psycopg.Error as exc:
            self._translate_db_error(exc, None)

    def release_expired(self) -> None:
        """Регламентная процедура для джобы."""
        db.call_procedure("inventory_svc.sp_release_expired_reservations")

    def receipt(self, product_id: int, qty: int, reason: str) -> None:
        """
        Приход товара. Здесь процедуры нет — операция простая,
        поэтому она сделана обычными запросами прямо в репозитории.

        UPSERT (INSERT ... ON CONFLICT DO UPDATE): если строки остатка ещё нет —
        создаём, если есть — увеличиваем. Одним запросом, без гонки.
        """
        db.execute(
            """
            INSERT INTO inventory_svc.stock (product_id, on_hand_qty, reserved_qty)
            VALUES (%s, %s, 0)
            ON CONFLICT (product_id)
            DO UPDATE SET on_hand_qty = inventory_svc.stock.on_hand_qty + EXCLUDED.on_hand_qty
            """,
            (product_id, qty),
        )
        db.execute(
            """
            INSERT INTO inventory_svc.stock_movements (product_id, qty_delta, reason)
            VALUES (%s, %s, %s)
            """,
            (product_id, qty, reason),
        )

    # ---- Перевод ошибок БД в ошибки приложения ------------------------------

    @staticmethod
    def _translate_db_error(
        exc: psycopg.Error,
        product_id: int | None,
        business_message: str = "Недостаточно товара на складе",
    ) -> None:
        """
        ВАЖНЫЙ УЧЕБНЫЙ МОМЕНТ.

        Наружу нельзя отдавать текст ошибки Postgres — клиент не должен знать
        про устройство базы. Поэтому SQLSTATE переводится в осмысленную
        бизнес-ошибку с понятным кодом и сообщением.

        P0001 -> 422 BUSINESS_RULE_VIOLATED (нарушено бизнес-правило)
        P0002 -> 404 NOT_FOUND              (товара нет на складе)

        Текст сообщения зависит от операции: при резервировании это «не хватает
        товара», при списании — «резерв не найден». Код ошибки при этом один,
        потому что для клиента это одна категория: операцию выполнить нельзя.
        """
        message = str(exc).strip().splitlines()[0]
        log.warning("Ошибка процедуры БД [%s]: %s", exc.sqlstate, message)

        if exc.sqlstate == ERRCODE_NOT_FOUND:
            raise NotFoundError("Товар отсутствует на складе", {"product_id": product_id})

        if exc.sqlstate == ERRCODE_BUSINESS_RULE:
            raise BusinessRuleError(
                business_message,
                {"product_id": product_id, "database_message": message},
            )

        raise  # всё остальное — настоящая техническая ошибка, пусть летит в 500
