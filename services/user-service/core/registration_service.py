"""
БИЗНЕС-ЛОГИКА сервиса пользователей.

ЭТО САМЫЙ ВАЖНЫЙ СЛОЙ ДЛЯ АНАЛИТИКА.
Здесь написан СЦЕНАРИЙ — по шагам, ровно как в требованиях. Не «как принять
HTTP-запрос» (это контроллер) и не «как сходить в базу» (это репозиторий),
а «что вообще должно произойти, когда пользователь регистрируется».

Если вам нужно понять, КАК РАБОТАЕТ ФУНКЦИЯ СИСТЕМЫ, — читайте core/.
"""

import logging
from datetime import datetime

from libs.common.errors import BusinessRuleError, ConflictError, NotFoundError, ValidationError

from models.user_model import User
from repositories.user_repository import UserRepository
from utils.password import generate_verification_code, hash_password
from validators.user_validator import UserValidator

log = logging.getLogger(__name__)

# Бизнес-параметры вынесены в константы наверх файла, чтобы их было видно сразу.
# В зрелом проекте они переезжают в конфиг или в справочник в базе.
CODE_TTL_MINUTES = 15
MAX_CODE_ATTEMPTS = 3


class RegistrationService:
    """Сценарии регистрации и подтверждения пользователя."""

    def __init__(self, repository: UserRepository, validator: UserValidator) -> None:
        # ВНЕДРЕНИЕ ЗАВИСИМОСТЕЙ: сервис не создаёт репозиторий сам, а получает
        # его снаружи. Благодаря этому в тестах можно подсунуть «поддельный»
        # репозиторий и проверить логику без базы данных.
        self.repository = repository
        self.validator = validator

    # -------------------------------------------------------------------------
    # СЦЕНАРИЙ 1. Регистрация
    # -------------------------------------------------------------------------
    def register(self, email: str, phone: str, full_name: str, password: str) -> dict:
        """
        Шаги:
          1. Проверить формат данных            -> валидатор
          2. Проверить, что почта свободна      -> функция БД через репозиторий
          3. Захешировать пароль                -> утилита
          4. Создать пользователя (статус PENDING_VERIFICATION)
          5. Выпустить код подтверждения на 15 минут
          6. «Отправить» код (на стенде — записать в уведомления и в лог)
        """
        # Шаг 1
        self.validator.validate_registration(email, phone, full_name, password)

        # Шаг 2
        email_taken = self.repository.is_email_taken(email)
        self.validator.validate_email_is_free(email_taken, email)

        # Шаги 3-4
        user = self.repository.create_user(
            email=email.strip().lower(),
            phone=phone.strip(),
            full_name=full_name.strip(),
            password_hash=hash_password(password),
        )
        log.info("Зарегистрирован пользователь id=%s email=%s", user.id, user.email)

        # Шаг 5
        code = generate_verification_code()
        expires_at = self.repository.create_verification_code(user.id, code, CODE_TTL_MINUTES)

        # Шаг 6
        self.repository.create_notification(
            user_id=user.id,
            subject="Подтверждение регистрации",
            body=f"Ваш код подтверждения: {code}. Он действует {CODE_TTL_MINUTES} минут.",
        )

        return {
            "user_id": user.id,
            "status": user.status,
            "verification_code": code,   # только для учебного стенда!
            "code_expires_at": expires_at,
        }

    # -------------------------------------------------------------------------
    # СЦЕНАРИЙ 2. Подтверждение кода
    # -------------------------------------------------------------------------
    def confirm(self, user_id: int, code: str) -> User:
        """
        Шаги и все ветки «что если»:
          1. Пользователь существует?           нет -> 404
          2. Он уже активен?                    да  -> 409 (повторно подтверждать нечего)
          3. Код вообще выпускался?             нет -> 404
          4. Код не просрочен?                  просрочен -> 422
          5. Попытки не исчерпаны?              исчерпаны -> 422
          6. Код совпал?                        нет -> 422 + счётчик попыток +1
          7. Пометить код использованным, перевести пользователя в ACTIVE

        Обратите внимание, сколько здесь «отрицательных» сценариев.
        В требованиях их обычно описывают одной строкой — а в коде это
        семь отдельных веток, каждая со своим кодом ошибки.
        """
        self.validator.validate_code_format(code)

        user = self.repository.get_by_id(user_id)
        if user is None:
            raise NotFoundError("Пользователь не найден", {"user_id": user_id})

        if user.is_active():
            raise ConflictError("Пользователь уже подтверждён", {"user_id": user_id})

        active_code = self.repository.get_active_code(user_id)
        if active_code is None:
            raise NotFoundError("Код подтверждения не выпускался или уже использован", {"user_id": user_id})

        if active_code["expires_at"] < datetime.now().astimezone():
            raise BusinessRuleError(
                "Срок действия кода истёк, запросите новый",
                {"expired_at": active_code["expires_at"].isoformat()},
            )

        if active_code["attempts"] >= active_code["max_attempts"]:
            raise BusinessRuleError(
                "Превышено количество попыток ввода кода",
                {"max_attempts": active_code["max_attempts"]},
            )

        if active_code["code"] != code:
            self.repository.increment_code_attempts(active_code["id"])
            remaining = active_code["max_attempts"] - active_code["attempts"] - 1
            raise ValidationError(
                "Неверный код подтверждения",
                {"attempts_left": max(remaining, 0)},
            )

        self.repository.mark_code_confirmed(active_code["id"])
        self.repository.set_status(user_id, User.STATUS_ACTIVE)
        self.repository.create_notification(
            user_id=user_id,
            subject="Регистрация завершена",
            body="Ваш аккаунт активирован. Добро пожаловать в магазин!",
        )
        log.info("Пользователь id=%s подтвердил регистрацию", user_id)

        confirmed = self.repository.get_by_id(user_id)
        return confirmed  # type: ignore[return-value]

    # -------------------------------------------------------------------------
    # Просмотр профиля
    # -------------------------------------------------------------------------
    def get_user(self, user_id: int) -> User:
        user = self.repository.get_by_id(user_id)
        if user is None:
            raise NotFoundError("Пользователь не найден", {"user_id": user_id})
        return user

    def list_users(self, limit: int = 50) -> list[User]:
        return self.repository.list_users(limit)
