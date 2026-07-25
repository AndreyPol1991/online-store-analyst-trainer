"""
ТОЧКА ВХОДА СЕРВИСА ЗАКАЗОВ.

Здесь хорошо видно, что у сервиса ДВЕ фоновые задачи, и обе важны для бизнеса:
  * order_cleanup_job   — отменяет неоплаченные заказы (раз в 30 сек);
  * outbox_dispatch_job — доставляет события соседям (раз в 5 сек).

Запуск:
    uvicorn main:app --app-dir services/order-service --port 8004 --reload
"""

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))

from libs.common.app_factory import create_app                # noqa: E402
from libs.common.scheduler import Job                         # noqa: E402

from config.settings import RESERVATION_TTL_MINUTES, config   # noqa: E402
from controllers.order_controller import repository           # noqa: E402
from routes.order_routes import router as order_router        # noqa: E402
from jobs.order_cleanup_job import OrderCleanupJob            # noqa: E402
from jobs.outbox_dispatch_job import OutboxDispatchJob        # noqa: E402

# Джобы собираются здесь же, где и приложение: чтобы, открыв main.py,
# сразу было видно ВСЁ, что делает сервис.
cleanup_job = OrderCleanupJob(config, repository, timeout_minutes=RESERVATION_TTL_MINUTES)
outbox_job = OutboxDispatchJob(config, repository)

app = create_app(
    config=config,
    title="Order Service — сервис заказов",
    description=(
        "Оркестратор: создаёт заказы, обращаясь к трём соседним сервисам.\n\n"
        "**Владеет данными:** схема `order_svc` (orders, order_items, "
        "order_status_history, order_status_transitions, outbox_messages).\n\n"
        "**С кем общается:**\n"
        "- `user-service` — проверка пользователя и отправка уведомлений;\n"
        "- `product-service` — получение цен;\n"
        "- `inventory-service` — резерв, списание и снятие резерва.\n\n"
        f"**Срок резерва:** {RESERVATION_TTL_MINUTES} мин. "
        "(переменная окружения `RESERVATION_TTL_MINUTES`)."
    ),
    routers=[order_router],
    jobs=[
        Job(name="order_cleanup_job", handler=cleanup_job.run, interval_seconds=30),
        Job(name="outbox_dispatch_job", handler=outbox_job.run, interval_seconds=5),
    ],
)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=config.port)
