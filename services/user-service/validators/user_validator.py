"""
ВАЛИДАТОРЫ.

ЧТО ЭТО ТАКОЕ (объяснение для учеников):
Валидатор — это место, где живут ПРАВИЛА ПРОВЕРКИ данных. Не «как сохранить»
и не «как посчитать», а именно «можно ли вообще принять то, что прислали».

ЗАЧЕМ ВЫНОСИТЬ В ОТДЕЛЬНЫЙ ФАЙЛ:
  * все правила в одном месте — их видно целиком, их легко показать бизнесу;
  * одно правило используется в нескольких местах (регистрация и смена профиля);
  * когда бизнес меняет правило («телефон теперь можно без +7»),
    правится один файл, а не десять контроллеров.

СВЯЗЬ С ВАШИМИ ТРЕБОВАНИЯМИ:
Каждый метод здесь — это строчка из раздела «Проверки» вашего ФТ.
Если правило описано в требованиях, но его нет в валидаторе — оно не работает.
"""

import re

from libs.common.errors import ConflictError, ValidationError

# Регулярные выражения — «шаблоны» для проверки формата строк.
EMAIL_PATTERN = re.compile(r"^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$")
PHONE_PATTERN = re.compile(r"^\+7\d{10}$")

MIN_PASSWORD_LENGTH = 8


class UserValidator:
    """Проверки данных пользователя."""

    def validate_registration(self, email: str, phone: str, full_name: str, password: str) -> None:
        """
        Полная проверка данных при регистрации.

        Собирает ВСЕ ошибки сразу, а не падает на первой. Это важно для UX:
        пользователю неприятно исправлять поля по одному.
        """
        problems: list[dict[str, str]] = []

        if not EMAIL_PATTERN.match(email):
            problems.append({"field": "email", "problem": "Неверный формат электронной почты"})

        if not PHONE_PATTERN.match(phone):
            problems.append({"field": "phone", "problem": "Телефон должен быть в формате +7XXXXXXXXXX"})

        if len(full_name.strip().split()) < 2:
            problems.append({"field": "full_name", "problem": "Укажите фамилию и имя"})

        if len(password) < MIN_PASSWORD_LENGTH:
            problems.append({"field": "password", "problem": f"Пароль короче {MIN_PASSWORD_LENGTH} символов"})

        if password.isdigit():
            problems.append({"field": "password", "problem": "Пароль не может состоять только из цифр"})

        if problems:
            raise ValidationError("Данные регистрации не прошли проверку", {"fields": problems})

    def validate_email_is_free(self, email_taken: bool, email: str) -> None:
        """
        Проверка уникальности почты.

        Обратите внимание: сам валидатор В БАЗУ НЕ ХОДИТ. Ему передают уже
        готовый ответ (True/False). Так валидатор остаётся простым и его
        можно протестировать без базы данных вообще.
        """
        if email_taken:
            raise ConflictError(
                "Пользователь с такой электронной почтой уже зарегистрирован",
                {"email": email},
            )

    def validate_code_format(self, code: str) -> None:
        """Код подтверждения — ровно 6 цифр."""
        if not code.isdigit() or len(code) != 6:
            raise ValidationError("Код подтверждения должен состоять из 6 цифр", {"code": code})
