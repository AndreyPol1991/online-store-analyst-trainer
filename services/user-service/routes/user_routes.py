"""
РОУТЫ (routes) — карта адресов сервиса.

ЧТО ЗДЕСЬ ВИДНО С ПЕРВОГО ВЗГЛЯДА:
какие вообще ручки есть у сервиса, каким методом вызываются и какой
контроллер их обрабатывает. Это первое, что стоит открыть, когда
знакомишься с незнакомым сервисом.

    POST /api/users/register          — регистрация
    POST /api/users/{id}/confirm      — подтверждение кода
    GET  /api/users/{id}              — карточка пользователя
    GET  /api/users                   — список пользователей
    GET  /api/users/{id}/notifications— уведомления пользователя
    POST /internal/notifications      — приём уведомления от другого сервиса

СОГЛАШЕНИЕ ОБ ИМЕНАХ (REST):
  * в пути — существительные во множественном числе: /users, /orders;
  * действие выражается HTTP-методом: GET — прочитать, POST — создать;
  * идентификатор — частью пути: /users/42;
  * /api/*      — публичное API (его зовёт браузер);
  * /internal/* — служебное API (его зовут только соседние сервисы).
"""

from fastapi import APIRouter, Path, Query

from controllers.user_controller import UserController
from models.user_schemas import (
    ConfirmRegistrationRequest,
    InternalNotificationRequest,
    NotificationResponse,
    RegisterUserRequest,
    RegisterUserResponse,
    UserResponse,
)

router = APIRouter()
controller = UserController()


@router.post(
    "/api/users/register",
    response_model=RegisterUserResponse,
    status_code=201,
    tags=["Пользователи"],
    summary="Зарегистрировать пользователя",
    description=(
        "Создаёт пользователя в статусе PENDING_VERIFICATION и выпускает код "
        "подтверждения на 15 минут.\n\n"
        "**Коды ошибок:**\n"
        "- `VALIDATION_ERROR` (400) — данные не прошли проверку\n"
        "- `CONFLICT` (409) — email уже занят"
    ),
)
def register_user(request: RegisterUserRequest) -> RegisterUserResponse:
    return controller.register(request)


@router.post(
    "/api/users/{user_id}/confirm",
    response_model=UserResponse,
    tags=["Пользователи"],
    summary="Подтвердить регистрацию кодом",
    description=(
        "Проверяет код подтверждения и переводит пользователя в статус ACTIVE.\n\n"
        "**Коды ошибок:**\n"
        "- `NOT_FOUND` (404) — нет пользователя или нет активного кода\n"
        "- `CONFLICT` (409) — пользователь уже подтверждён\n"
        "- `BUSINESS_RULE_VIOLATED` (422) — код просрочен или исчерпаны попытки\n"
        "- `VALIDATION_ERROR` (400) — код неверный"
    ),
)
def confirm_registration(
    request: ConfirmRegistrationRequest,
    user_id: int = Path(..., description="Идентификатор пользователя"),
) -> UserResponse:
    return controller.confirm(user_id, request)


@router.get(
    "/api/users/{user_id}",
    response_model=UserResponse,
    tags=["Пользователи"],
    summary="Получить карточку пользователя",
)
def get_user(user_id: int = Path(..., description="Идентификатор пользователя")) -> UserResponse:
    return controller.get_user(user_id)


@router.get(
    "/api/users",
    response_model=list[UserResponse],
    tags=["Пользователи"],
    summary="Список пользователей",
)
def list_users(limit: int = Query(50, ge=1, le=200, description="Сколько записей вернуть")) -> list[UserResponse]:
    return controller.list_users(limit)


@router.get(
    "/api/users/{user_id}/notifications",
    response_model=list[NotificationResponse],
    tags=["Пользователи"],
    summary="Уведомления пользователя",
    description="Здесь видно письма, которые система «отправила» пользователю, в том числе по событиям заказов.",
)
def list_notifications(user_id: int) -> list[NotificationResponse]:
    return controller.list_notifications(user_id)


@router.post(
    "/internal/notifications",
    tags=["Служебное API (для других сервисов)"],
    summary="Принять уведомление от другого сервиса",
    description="Вызывается джобой order-service при разборе outbox. Браузер эту ручку не вызывает.",
)
def create_internal_notification(request: InternalNotificationRequest) -> dict:
    return controller.create_internal_notification(request)
