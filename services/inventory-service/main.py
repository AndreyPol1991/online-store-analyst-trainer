"""
ТОЧКА ВХОДА СЕРВИСА СКЛАДА.

Запуск:
    uvicorn main:app --app-dir services/inventory-service --port 8003 --reload
"""

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))

from libs.common.app_factory import create_app                  # noqa: E402
from libs.common.scheduler import Job                           # noqa: E402

from config.settings import config                              # noqa: E402
from routes.inventory_routes import router as inventory_router  # noqa: E402
from routes.learning_routes import router as learning_router    # noqa: E402
from jobs import reservation_expiry_job                         # noqa: E402

app = create_app(
    config=config,
    title="Inventory Service — сервис склада",
    description=(
        "Остатки, резервы и движения товара.\n\n"
        "**Владеет данными:** схема `inventory_svc` (stock, stock_reservations, stock_movements).\n\n"
        "**С кем общается:** принимает служебные вызовы от `order-service` "
        "(`/internal/inventory/*`).\n\n"
        "**Фоновая задача:** `reservation_expiry_job` каждые 30 секунд снимает "
        "резервы с истёкшим сроком.\n\n"
        "⚠️ **Учебные ручки `/learning/*`** намеренно реализованы неправильно — "
        "они нужны, чтобы на занятии показать, что ломается без блокировок "
        "и транзакций. В настоящем проекте такого кода быть не должно."
    ),
    routers=[inventory_router, learning_router],
    jobs=[
        Job(
            name="reservation_expiry_job",
            handler=reservation_expiry_job.run,
            interval_seconds=30,
        ),
    ],
)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=config.port)
