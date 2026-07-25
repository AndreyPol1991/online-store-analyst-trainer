"""
Конфигурация приложения.

ЧТО ЭТО ТАКОЕ (для аналитика):
Конфиг — это НЕ бизнес-логика. Это ответ на вопрос «куда подключаться и на каком
порту работать». Один и тот же код сервиса запускается на ноутбуке разработчика,
на тестовом стенде и на проде — меняется только конфигурация.

ГЛАВНОЕ ПРАВИЛО: настройки читаются из переменных окружения (environment variables),
а не хардкодятся в коде. Пароли и адреса баз НИКОГДА не лежат в git.
Здесь значения по умолчанию указаны только потому, что это учебный проект.
"""

import os
from dataclasses import dataclass, field


def _env(name: str, default: str) -> str:
    """Прочитать переменную окружения, а если её нет — взять значение по умолчанию."""
    return os.getenv(name, default)


def _env_int(name: str, default: int) -> int:
    return int(os.getenv(name, str(default)))


@dataclass(frozen=True)
class DatabaseConfig:
    """Настройки подключения к базе данных."""

    host: str = field(default_factory=lambda: _env("DB_HOST", "localhost"))
    port: int = field(default_factory=lambda: _env_int("DB_PORT", 5432))
    name: str = field(default_factory=lambda: _env("DB_NAME", "online_store"))
    user: str = field(default_factory=lambda: _env("DB_USER", "store"))
    password: str = field(default_factory=lambda: _env("DB_PASSWORD", "store"))

    # Пул соединений: сколько подключений к БД сервис держит открытыми.
    # Открывать новое подключение на каждый запрос — дорого, поэтому их переиспользуют.
    pool_min_size: int = field(default_factory=lambda: _env_int("DB_POOL_MIN", 1))
    pool_max_size: int = field(default_factory=lambda: _env_int("DB_POOL_MAX", 5))

    @property
    def dsn(self) -> str:
        """DSN — строка подключения к базе в стандартном формате."""
        return (
            f"host={self.host} port={self.port} dbname={self.name} "
            f"user={self.user} password={self.password}"
        )


@dataclass(frozen=True)
class ServiceEndpoints:
    """
    Адреса соседних сервисов.

    Именно здесь видно, что сервисы ходят друг к другу по сети (HTTP),
    а не вызывают функции друг друга напрямую. Каждый сервис — отдельная программа.
    """

    user: str = field(default_factory=lambda: _env("USER_SERVICE_URL", "http://localhost:8001"))
    product: str = field(default_factory=lambda: _env("PRODUCT_SERVICE_URL", "http://localhost:8002"))
    inventory: str = field(default_factory=lambda: _env("INVENTORY_SERVICE_URL", "http://localhost:8003"))
    order: str = field(default_factory=lambda: _env("ORDER_SERVICE_URL", "http://localhost:8004"))


@dataclass(frozen=True)
class HttpClientConfig:
    """Правила общения с соседними сервисами."""

    # Таймаут: сколько секунд ждём ответ, прежде чем считать, что сосед «завис».
    timeout_seconds: float = field(default_factory=lambda: float(_env("HTTP_TIMEOUT", "5.0")))
    # Ретраи: сколько раз повторяем запрос, если сосед не ответил.
    retries: int = field(default_factory=lambda: _env_int("HTTP_RETRIES", 2))
    retry_delay_seconds: float = field(default_factory=lambda: float(_env("HTTP_RETRY_DELAY", "0.3")))


@dataclass(frozen=True)
class AppConfig:
    """Полная конфигурация одного сервиса."""

    service_name: str
    port: int
    database: DatabaseConfig = field(default_factory=DatabaseConfig)
    endpoints: ServiceEndpoints = field(default_factory=ServiceEndpoints)
    http: HttpClientConfig = field(default_factory=HttpClientConfig)
    log_level: str = field(default_factory=lambda: _env("LOG_LEVEL", "INFO"))
    # Джобы можно выключить, чтобы на демонстрации логи не «шумели».
    jobs_enabled: bool = field(default_factory=lambda: _env("JOBS_ENABLED", "true").lower() == "true")


def load_config(service_name: str, default_port: int) -> AppConfig:
    """Собрать конфигурацию сервиса. Вызывается один раз при старте, в main.py."""
    return AppConfig(
        service_name=service_name,
        port=_env_int("PORT", default_port),
    )
