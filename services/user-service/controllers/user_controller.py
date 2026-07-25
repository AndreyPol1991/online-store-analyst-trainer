"""
КОНТРОЛЛЕР — «приёмная» сервиса.

ЧТО ДЕЛАЕТ КОНТРОЛЛЕР:
  1. принимает HTTP-запрос;
  2. достаёт из него данные;
  3. зовёт бизнес-логику (core/);
  4. превращает результат в ответ API.

ЧЕГО КОНТРОЛЛЕР НЕ ДЕЛАЕТ:
  * не считает бизнес-правила  — это core/;
  * не ходит в базу            — это repositories/;
  * не обрабатывает ошибки     — это middleware (libs/common/middleware.py).

Хороший контроллер — короткий. Если он разросся на 200 строк, значит,
в него утекла бизнес-логика, и это повод для рефакторинга.
"""

import logging

from repositories.user_repository import UserRepository
from validators.user_validator import UserValidator
from core.registration_service import RegistrationService
from models.user_schemas import (
    ConfirmRegistrationRequest,
    InternalNotificationRequest,
    NotificationResponse,
    RegisterUserRequest,
    RegisterUserResponse,
    UserResponse,
)

log = logging.getLogger(__name__)

# Сборка зависимостей: репозиторий -> валидатор -> сервис.
# В больших проектах это делает DI-контейнер, здесь достаточно трёх строк.
_repository = UserRepository()
_validator = UserValidator()
_service = RegistrationService(_repository, _validator)


class UserController:
    """Обработчики ручек сервиса пользователей."""

    def register(self, request: RegisterUserRequest) -> RegisterUserResponse:
        result = _service.register(
            email=request.email,
            phone=request.phone,
            full_name=request.full_name,
            password=request.password,
        )
        return RegisterUserResponse(**result)

    def confirm(self, user_id: int, request: ConfirmRegistrationRequest) -> UserResponse:
        user = _service.confirm(user_id, request.code)
        return UserResponse(
            id=user.id, email=user.email, phone=user.phone,
            full_name=user.full_name, status=user.status, created_at=user.created_at,
        )

    def get_user(self, user_id: int) -> UserResponse:
        user = _service.get_user(user_id)
        return UserResponse(
            id=user.id, email=user.email, phone=user.phone,
            full_name=user.full_name, status=user.status, created_at=user.created_at,
        )

    def list_users(self, limit: int) -> list[UserResponse]:
        return [
            UserResponse(
                id=u.id, email=u.email, phone=u.phone,
                full_name=u.full_name, status=u.status, created_at=u.created_at,
            )
            for u in _service.list_users(limit)
        ]

    def list_notifications(self, user_id: int) -> list[NotificationResponse]:
        _service.get_user(user_id)  # заодно проверяем, что пользователь существует
        rows = _repository.list_notifications(user_id)
        return [NotificationResponse(**row) for row in rows]

    def create_internal_notification(self, request: InternalNotificationRequest) -> dict:
        """
        Ручка для СОСЕДНЕГО СЕРВИСА, а не для браузера.

        Сюда стучится джоба order-service, когда разбирает outbox:
        «заказ №5 оплачен — сообщи об этом пользователю».
        """
        notification_id = _repository.create_notification(
            user_id=request.user_id,
            subject=request.subject,
            body=request.body,
            channel=request.channel,
        )
        log.info("Создано уведомление id=%s для пользователя %s", notification_id, request.user_id)
        return {"notification_id": notification_id, "status": "SENT"}
