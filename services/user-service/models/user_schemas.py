"""
СХЕМЫ API (контракт сервиса).

ЧТО ЭТО И ЗАЧЕМ АНАЛИТИКУ:
Схема — это описание того, ЧТО приходит в запросе и ЧТО уходит в ответе.
Именно из этих классов FastAPI сам строит Swagger-документацию:
откройте http://localhost:8001/docs — там будут ровно эти поля,
их типы, обязательность, описания и примеры.

Практический вывод: если вы в требованиях описали поле, а в схеме его нет —
его нет и в API. Схема и есть контракт.

ВАЖНО РАЗЛИЧАТЬ ДВА ВИДА ПРОВЕРОК:
  1. СТРУКТУРНАЯ (здесь, в схеме): «поле обязательное», «это должно быть число»,
     «длина не больше 200». Её делает библиотека автоматически.
  2. БИЗНЕС-ПРОВЕРКА (в validators/): «email не занят», «пользователь активен»,
     «телефон в формате +7...». Её пишут руками, потому что она про предметную
     область, а не про формат данных.
"""

from datetime import datetime

from pydantic import BaseModel, Field


class RegisterUserRequest(BaseModel):
    """Тело запроса POST /api/users/register."""

    email: str = Field(..., description="Электронная почта. Должна быть уникальной", examples=["ivan@example.com"])
    phone: str = Field(..., description="Телефон в формате +7XXXXXXXXXX", examples=["+79161234567"])
    full_name: str = Field(..., min_length=2, max_length=200, description="Фамилия и имя", examples=["Иванов Иван"])
    password: str = Field(..., min_length=8, max_length=72, description="Пароль, минимум 8 символов")


class RegisterUserResponse(BaseModel):
    """Ответ на регистрацию."""

    user_id: int = Field(..., description="Идентификатор созданного пользователя")
    status: str = Field(..., description="Статус пользователя сразу после регистрации")
    verification_code: str = Field(
        ...,
        description=(
            "Код подтверждения. В реальной системе он уходит на почту и НИКОГДА "
            "не возвращается в ответе API. Здесь возвращается, чтобы на занятии "
            "можно было сразу подтвердить регистрацию"
        ),
    )
    code_expires_at: datetime = Field(..., description="До какого момента код действителен")


class ConfirmRegistrationRequest(BaseModel):
    """Тело запроса POST /api/users/{user_id}/confirm."""

    code: str = Field(..., min_length=4, max_length=8, description="Код из письма", examples=["123456"])


class UserResponse(BaseModel):
    """Карточка пользователя — то, что отдаётся наружу."""

    id: int
    email: str
    phone: str
    full_name: str
    status: str = Field(..., description="PENDING_VERIFICATION | ACTIVE | BLOCKED")
    created_at: datetime

    # Обратите внимание: password_hash здесь НЕТ.
    # Модель хранения и модель ответа API — разные вещи. Наружу отдаётся
    # только то, что клиенту действительно нужно.


class NotificationResponse(BaseModel):
    """Уведомление пользователя."""

    id: int
    channel: str
    subject: str
    body: str
    created_at: datetime


class InternalNotificationRequest(BaseModel):
    """
    Тело запроса POST /internal/notifications.

    Эту ручку вызывает НЕ браузер, а другой сервис (order-service).
    Префикс /internal — договорённость команды: «наружу не публикуем».
    """

    user_id: int
    subject: str
    body: str
    channel: str = "EMAIL"
