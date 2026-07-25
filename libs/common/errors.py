"""
Единый формат ошибок для всех сервисов.

ЗАЧЕМ АНАЛИТИКУ:
Когда вы пишете требования, вы описываете не только «счастливый путь», но и ошибки.
Чтобы фронтенд мог их обрабатывать, ошибка должна иметь СТАБИЛЬНУЮ структуру:

    {
      "error": {
        "code": "USER_EMAIL_ALREADY_EXISTS",
        "message": "Пользователь с таким email уже зарегистрирован",
        "details": {"email": "ivan@example.com"},
        "request_id": "3f9c1a..."
      }
    }

code   — машинный код, по нему фронт принимает решения. Никогда не меняется.
message — текст для человека. Может меняться, переводиться.
details — что именно не так (какое поле, какое значение).
request_id — идентификатор запроса, по нему находят запрос в логах всех сервисов.
"""

from typing import Any


class AppError(Exception):
    """
    Базовая ошибка приложения.

    От неё наследуются все «ожидаемые» ошибки: не нашли пользователя,
    не хватило товара, неверный код подтверждения.
    """

    status_code: int = 400
    code: str = "APP_ERROR"

    def __init__(self, message: str, details: dict[str, Any] | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}

    def to_dict(self, request_id: str | None = None) -> dict[str, Any]:
        return {
            "error": {
                "code": self.code,
                "message": self.message,
                "details": self.details,
                "request_id": request_id,
            }
        }


class ValidationError(AppError):
    """Данные не прошли проверку. HTTP 400 — «клиент прислал что-то не то»."""

    status_code = 400
    code = "VALIDATION_ERROR"


class NotFoundError(AppError):
    """Объекта нет. HTTP 404."""

    status_code = 404
    code = "NOT_FOUND"


class ConflictError(AppError):
    """
    Действие противоречит текущему состоянию. HTTP 409.
    Например: отменить уже доставленный заказ; зарегистрировать занятый email.
    """

    status_code = 409
    code = "CONFLICT"


class BusinessRuleError(AppError):
    """
    Нарушено бизнес-правило. HTTP 422.
    Например: на складе не хватает товара; сумма заказа меньше минимальной.
    """

    status_code = 422
    code = "BUSINESS_RULE_VIOLATED"


class UpstreamServiceError(AppError):
    """
    Соседний сервис не ответил или ответил ошибкой. HTTP 502.

    ВАЖНО ДЛЯ ТРЕБОВАНИЙ: это отдельный класс ошибок. «Товар не найден» и
    «сервис товаров недоступен» — разные ситуации с разной реакцией системы.
    """

    status_code = 502
    code = "UPSTREAM_SERVICE_ERROR"
