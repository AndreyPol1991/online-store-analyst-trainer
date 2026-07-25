"""
ДОМЕННАЯ МОДЕЛЬ — то, как сущность выглядит ВНУТРИ сервиса.

Разница между тремя «моделями», из-за которой часто путаются:

  1. Таблица в БД        (user_svc.users)      — как данные ХРАНЯТСЯ
  2. Доменная модель     (этот файл)           — как с данными РАБОТАЕТ код
  3. Схема API           (user_schemas.py)     — как данные ОТДАЮТСЯ наружу

Они похожи, но не совпадают: в таблице есть password_hash, в API его нет;
в домене есть метод is_active(), которого нет ни в таблице, ни в API.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any


@dataclass
class User:
    """Пользователь магазина."""

    id: int
    email: str
    phone: str
    full_name: str
    status: str
    created_at: datetime
    password_hash: str = ""

    # Статусы вынесены в константы: строку 'ACTIVE' легко опечатать,
    # а константу — нет, редактор подскажет.
    STATUS_PENDING = "PENDING_VERIFICATION"
    STATUS_ACTIVE = "ACTIVE"
    STATUS_BLOCKED = "BLOCKED"

    @classmethod
    def from_row(cls, row: dict[str, Any]) -> "User":
        """Превратить строку из базы в объект. Так делает репозиторий."""
        return cls(
            id=row["id"],
            email=row["email"],
            phone=row["phone"],
            full_name=row["full_name"],
            status=row["status"],
            created_at=row["created_at"],
            password_hash=row.get("password_hash", ""),
        )

    def is_active(self) -> bool:
        """Можно ли пользователю оформлять заказы."""
        return self.status == self.STATUS_ACTIVE
