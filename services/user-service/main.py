"""
ТОЧКА ВХОДА СЕРВИСА ПОЛЬЗОВАТЕЛЕЙ.

С ЭТОГО ФАЙЛА НАЧИНАЕТСЯ ЧТЕНИЕ ЛЮБОГО СЕРВИСА.
Здесь видно всё сразу: как называется сервис, на каком порту работает,
какие у него роуты и какие фоновые задачи он запускает.

Аналог main.go из презентации — в Go точка входа тоже называется main.

Запуск:
    uvicorn main:app --app-dir services/user-service --port 8001 --reload
"""

import pathlib
import sys

# Чтобы сервис видел общую библиотеку libs/common, добавляем корень проекта
# в пути поиска модулей. В «настоящем» проекте вместо этого общую библиотеку
# оформляют пакетом и ставят через pip.
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2]))

from libs.common.app_factory import create_app          # noqa: E402
from libs.common.scheduler import Job                   # noqa: E402

from config.settings import config                      # noqa: E402
from routes.user_routes import router as user_router    # noqa: E402
from jobs import verification_cleanup_job               # noqa: E402

app = create_app(
    config=config,
    title="User Service — сервис пользователей",
    description=(
        "Отвечает за регистрацию, подтверждение и профиль пользователя.\n\n"
        "**Владеет данными:** схема `user_svc` (users, verification_codes, notifications).\n\n"
        "**С кем общается:** принимает уведомления от `order-service` "
        "по ручке `POST /internal/notifications`."
    ),
    routers=[user_router],
    jobs=[
        Job(
            name="verification_cleanup_job",
            handler=verification_cleanup_job.run,
            interval_seconds=60,
        ),
    ],
)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=config.port)
