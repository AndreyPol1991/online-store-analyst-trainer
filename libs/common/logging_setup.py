"""
Настройка логирования.

ЗАЧЕМ АНАЛИТИКУ:
Лог — это то, что вы будете читать, когда спросят «почему заказ не создался».
В каждой строке лога есть request_id — сквозной идентификатор запроса.
По нему можно собрать всю историю: что пришло во фронт, что фронт спросил
у order-service, что order-service спросил у inventory-service.
"""

import logging
import sys

# Контекст запроса хранится в contextvars — это «переменная, своя для каждого запроса».
# Благодаря ей логгер знает request_id, даже если его не передавали в функцию явно.
from contextvars import ContextVar

current_request_id: ContextVar[str] = ContextVar("current_request_id", default="-")
current_service_name: ContextVar[str] = ContextVar("current_service_name", default="-")


class RequestIdFilter(logging.Filter):
    """Подмешивает request_id и имя сервиса в каждую строку лога."""

    def filter(self, record: logging.LogRecord) -> bool:
        record.request_id = current_request_id.get()
        record.service = current_service_name.get()
        return True


def setup_logging(service_name: str, level: str = "INFO") -> logging.Logger:
    """Настроить логирование один раз при старте сервиса."""
    current_service_name.set(service_name)

    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(
        logging.Formatter(
            fmt="%(asctime)s | %(levelname)-7s | %(service)-17s | req=%(request_id)-8s | %(message)s",
            datefmt="%H:%M:%S",
        )
    )
    handler.addFilter(RequestIdFilter())

    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(level.upper())

    # Uvicorn пишет свои логи доступа — они дублируют наш middleware, приглушаем.
    logging.getLogger("uvicorn.access").setLevel(logging.WARNING)
    logging.getLogger("httpx").setLevel(logging.WARNING)

    return logging.getLogger(service_name)
