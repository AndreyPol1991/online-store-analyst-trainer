"""
РЕПОЗИТОРИЙ — слой доступа к данным.

ЧТО ЭТО (для аналитика):
Единственное место в сервисе, где написан SQL. Всё остальное приложение
работает с базой ТОЛЬКО через репозиторий.

ЗАЧЕМ ТАК:
  * ищете, откуда берётся поле в ответе API — идёте сюда и видите запрос;
  * бизнес-логика не зависит от того, Postgres там или что-то другое;
  * запросы не разбросаны по всему проекту, их можно проверить все разом.

ЧТО ВЫ ЗДЕСЬ УВИДИТЕ:
  * обычные SELECT / INSERT / UPDATE;
  * вызов ФУНКЦИИ базы данных (fn_is_email_taken);
  * параметры через %s — НИКОГДА не склеивайте SQL строками,
    это дыра в безопасности (SQL-инъекция).
"""

from datetime import datetime, timedelta
from typing import Any

from libs.common import db

from models.user_model import User


class UserRepository:
    """Доступ к таблицам user_svc.*"""

    # ---------- Пользователи -------------------------------------------------

    def is_email_taken(self, email: str) -> bool:
        """
        Проверка занятости почты ЧЕРЕЗ ФУНКЦИЮ БАЗЫ ДАННЫХ.

        Эквивалентный SQL, который уходит в базу:
            SELECT user_svc.fn_is_email_taken('ivan@example.com')
        """
        return bool(db.call_function("user_svc.fn_is_email_taken", email))

    def create_user(self, email: str, phone: str, full_name: str, password_hash: str) -> User:
        """
        Создать пользователя.

        RETURNING — возвращает только что вставленную строку. Это избавляет
        от второго запроса «а какой id получился».
        """
        row = db.fetch_one(
            """
            INSERT INTO user_svc.users (email, phone, full_name, password_hash, status)
            VALUES (%s, %s, %s, %s, 'PENDING_VERIFICATION')
            RETURNING id, email, phone, full_name, status, created_at, password_hash
            """,
            (email, phone, full_name, password_hash),
        )
        return User.from_row(row)  # type: ignore[arg-type]

    def get_by_id(self, user_id: int) -> User | None:
        """Найти пользователя по идентификатору. None — значит не нашли."""
        row = db.fetch_one(
            """
            SELECT id, email, phone, full_name, status, created_at, password_hash
            FROM user_svc.users
            WHERE id = %s
            """,
            (user_id,),
        )
        return User.from_row(row) if row else None

    def list_users(self, limit: int = 50) -> list[User]:
        rows = db.fetch_all(
            """
            SELECT id, email, phone, full_name, status, created_at, password_hash
            FROM user_svc.users
            ORDER BY id DESC
            LIMIT %s
            """,
            (limit,),
        )
        return [User.from_row(row) for row in rows]

    def set_status(self, user_id: int, status: str) -> None:
        db.execute("UPDATE user_svc.users SET status = %s WHERE id = %s", (status, user_id))

    # ---------- Коды подтверждения ------------------------------------------

    def create_verification_code(self, user_id: int, code: str, ttl_minutes: int = 15) -> datetime:
        """Создать код подтверждения со сроком жизни."""
        expires_at = datetime.now().astimezone() + timedelta(minutes=ttl_minutes)
        db.execute(
            """
            INSERT INTO user_svc.verification_codes (user_id, code, purpose, expires_at)
            VALUES (%s, %s, 'REGISTRATION', %s)
            """,
            (user_id, code, expires_at),
        )
        return expires_at

    def get_active_code(self, user_id: int) -> dict[str, Any] | None:
        """
        Взять последний неиспользованный код пользователя.

        Здесь хорошо видно, как бизнес-правило превращается в условие запроса:
        «код действует 15 минут и только один раз» -> confirmed_at IS NULL.
        """
        return db.fetch_one(
            """
            SELECT id, code, attempts, max_attempts, expires_at, confirmed_at
            FROM user_svc.verification_codes
            WHERE user_id = %s AND confirmed_at IS NULL
            ORDER BY id DESC
            LIMIT 1
            """,
            (user_id,),
        )

    def increment_code_attempts(self, code_id: int) -> None:
        db.execute(
            "UPDATE user_svc.verification_codes SET attempts = attempts + 1 WHERE id = %s",
            (code_id,),
        )

    def mark_code_confirmed(self, code_id: int) -> None:
        db.execute(
            "UPDATE user_svc.verification_codes SET confirmed_at = now() WHERE id = %s",
            (code_id,),
        )

    def delete_expired_codes(self) -> int:
        """
        Удалить просроченные коды. Вызывается ДЖОБОЙ.

        Возвращает количество удалённых строк — джоба напишет его в лог.
        """
        return db.execute(
            """
            DELETE FROM user_svc.verification_codes
            WHERE confirmed_at IS NULL AND expires_at < now()
            """
        )

    # ---------- Уведомления --------------------------------------------------

    def create_notification(self, user_id: int, subject: str, body: str, channel: str = "EMAIL") -> int:
        row = db.fetch_one(
            """
            INSERT INTO user_svc.notifications (user_id, channel, subject, body, status)
            VALUES (%s, %s, %s, %s, 'SENT')
            RETURNING id
            """,
            (user_id, channel, subject, body),
        )
        return row["id"]  # type: ignore[index]

    def list_notifications(self, user_id: int, limit: int = 20) -> list[dict[str, Any]]:
        return db.fetch_all(
            """
            SELECT id, channel, subject, body, created_at
            FROM user_svc.notifications
            WHERE user_id = %s
            ORDER BY id DESC
            LIMIT %s
            """,
            (user_id, limit),
        )
