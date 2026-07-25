"""
Планировщик фоновых задач (джоб).

ЧТО ТАКОЕ ДЖОБА (job) — ОБЪЯСНЕНИЕ ДЛЯ АНАЛИТИКА:

Есть работа, которую никто не «просит» через API. Её нужно делать самому,
по расписанию:
  * отменить заказы, которые не оплатили за 15 минут;
  * снять резерв товара с протухших заказов;
  * удалить просроченные коды подтверждения;
  * разослать письма из очереди.

Такой фоновый обработчик и называется job (джоба, задание, регламентное задание).

Главные вопросы, которые аналитик обязан задать про КАЖДУЮ джобу:
  1. Как часто запускается?              -> interval_seconds
  2. Что делает, если упала на середине? -> должна быть идемпотентной
  3. Что будет, если запустится дважды?  -> не должна ломать данные
  4. Куда пишет результат?               -> лог + таблицы

В больших системах для этого берут Airflow, Celery, Quartz, cron.
Здесь — простой планировщик на потоках, чтобы был виден сам принцип.
"""

import logging
import threading
import time
import uuid
from dataclasses import dataclass
from typing import Callable

from .logging_setup import current_request_id, current_service_name

log = logging.getLogger(__name__)


@dataclass
class Job:
    """Описание одной фоновой задачи."""

    name: str                     # человекочитаемое имя, попадает в логи
    handler: Callable[[], None]   # что выполнять
    interval_seconds: int         # как часто выполнять
    run_on_start: bool = False    # выполнить сразу при запуске сервиса?


class JobScheduler:
    """Запускает джобы в фоновых потоках, пока сервис жив."""

    def __init__(self, service_name: str, enabled: bool = True) -> None:
        self.service_name = service_name
        self.enabled = enabled
        self._jobs: list[Job] = []
        self._threads: list[threading.Thread] = []
        self._stop_event = threading.Event()

    def register(self, job: Job) -> None:
        """Зарегистрировать джобу. Вызывается в main.py при старте сервиса."""
        self._jobs.append(job)

    def start(self) -> None:
        if not self.enabled:
            log.info("Джобы отключены (JOBS_ENABLED=false)")
            return
        for job in self._jobs:
            thread = threading.Thread(target=self._run_job_loop, args=(job,), daemon=True, name=job.name)
            thread.start()
            self._threads.append(thread)
            log.info("Джоба «%s» запущена, интервал %s сек", job.name, job.interval_seconds)

    def stop(self) -> None:
        self._stop_event.set()

    def _run_job_loop(self, job: Job) -> None:
        """Бесконечный цикл одной джобы: подождать -> выполнить -> подождать -> ..."""
        # Джоба работает в ОТДЕЛЬНОМ ПОТОКЕ, а он не наследует контекст главного
        # потока. Поэтому имя сервиса приходится проставить заново — иначе в логах
        # и в трассировке вместо «order-service» будет прочерк.
        current_service_name.set(self.service_name)

        if not job.run_on_start:
            if self._stop_event.wait(job.interval_seconds):
                return

        while not self._stop_event.is_set():
            # У каждого запуска джобы свой request_id — иначе в логах
            # невозможно отличить один прогон от другого.
            current_request_id.set("job-" + uuid.uuid4().hex[:4])
            started = time.perf_counter()
            try:
                job.handler()
                duration_ms = int((time.perf_counter() - started) * 1000)
                log.debug("Джоба «%s» отработала за %s мс", job.name, duration_ms)
            except Exception as exc:  # noqa: BLE001
                # Падение джобы НЕ должно останавливать сервис и НЕ должно
                # останавливать саму джобу — на следующем интервале попробуем снова.
                log.exception("Джоба «%s» упала: %s", job.name, exc)

            if self._stop_event.wait(job.interval_seconds):
                return
