"""
Сборка FastAPI-приложения — одинаковая для всех сервисов.

ЗАЧЕМ АНАЛИТИКУ:
Посмотрите, из чего состоит ЛЮБОЙ сервис в этом проекте:

    приложение = конфиг + подключение к БД + прослойки + роуты + джобы

Всё остальное — уже предметная область (пользователи, товары, заказы).
Именно поэтому в микросервисной архитектуре появляется «общая библиотека»
(здесь libs/common): чтобы этот каркас не переписывать в каждом сервисе.

ЖИЗНЕННЫЙ ЦИКЛ СЕРВИСА (lifespan):
    старт  -> открыть пул соединений с БД -> запустить джобы -> принимать запросы
    стоп   -> остановить джобы -> закрыть соединения
"""

import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import db, debug_router
from .config import AppConfig
from .logging_setup import setup_logging
from .middleware import register_error_handlers, register_middleware
from .scheduler import Job, JobScheduler


def create_app(
    config: AppConfig,
    title: str,
    description: str,
    routers: list[APIRouter],
    jobs: list[Job] | None = None,
) -> FastAPI:
    """Собрать готовое приложение сервиса."""
    log = setup_logging(config.service_name, config.log_level)
    scheduler = JobScheduler(config.service_name, enabled=config.jobs_enabled)
    for job in jobs or []:
        scheduler.register(job)

    @asynccontextmanager
    async def lifespan(app: FastAPI):  # type: ignore[no-untyped-def]
        log.info("=== Запуск сервиса %s на порту %s ===", config.service_name, config.port)
        db.init_pool(config.database)
        scheduler.start()
        yield  # <-- здесь сервис работает и обрабатывает запросы
        log.info("=== Остановка сервиса %s ===", config.service_name)
        scheduler.stop()
        db.close_pool()

    app = FastAPI(
        title=title,
        description=description,
        version="1.0.0",
        lifespan=lifespan,
        # Swagger UI — живая документация API. Открывается по адресу /docs
        docs_url="/docs",
        redoc_url="/redoc",
    )

    # CORS разрешает браузеру ходить с одного адреса (фронтенд :8080)
    # на другой (сервисы :8001-:8004). Без этого браузер заблокирует запрос,
    # и в DevTools вы увидите ошибку CORS — очень частый вопрос на проектах.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],           # в проде здесь перечисляют конкретные домены
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-Id"],  # чтобы фронт мог прочитать этот заголовок
    )

    register_middleware(app, config.service_name)
    register_error_handlers(app)

    @app.get("/health", tags=["Служебное"], summary="Жив ли сервис и видит ли он базу")
    def health() -> dict:
        """
        Healthcheck — ручка, которую опрашивает система мониторинга (и Docker).
        Если она перестала отвечать 200, сервис считается упавшим.
        """
        db_ok = db.healthcheck()
        return {
            "service": config.service_name,
            "status": "ok" if db_ok else "degraded",
            "database": "ok" if db_ok else "unavailable",
        }

    for router in routers:
        app.include_router(router)
    app.include_router(debug_router.router)

    logging.getLogger(config.service_name).info(
        "Документация API: http://localhost:%s/docs", config.port
    )
    return app
