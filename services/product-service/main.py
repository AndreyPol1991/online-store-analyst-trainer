"""
ТОЧКА ВХОДА СЕРВИСА ТОВАРОВ.

Запуск:
    uvicorn main:app --app-dir services/product-service --port 8002 --reload
"""

import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))

from libs.common.app_factory import create_app              # noqa: E402

from config.settings import config                          # noqa: E402
from routes.product_routes import router as product_router  # noqa: E402

app = create_app(
    config=config,
    title="Product Service — сервис товаров",
    description=(
        "Каталог: категории, карточки товаров, цены и история их изменения.\n\n"
        "**Владеет данными:** схема `product_svc` (categories, products, price_history).\n\n"
        "**С кем общается:** может спросить остаток у `inventory-service`; "
        "отдаёт цену `order-service` по ручке `GET /internal/products/{id}/price`.\n\n"
        "**Фоновых задач нет** — сервис только обслуживает запросы."
    ),
    routers=[product_router],
    jobs=[],  # у этого сервиса джоб нет — и это тоже нормально
)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=config.port)
