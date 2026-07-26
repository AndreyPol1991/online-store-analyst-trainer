"""
УЧЕБНЫЕ РУЧКИ — НАМЕРЕННО НЕПРАВИЛЬНЫЙ КОД.

⚠️ ВНИМАНИЕ. Всё, что в этом файле, написано ПЛОХО СПЕЦИАЛЬНО.
В настоящем проекте такого кода быть не должно, и в прод он не попадает.

Зачем он здесь: чтобы на занятии можно было НАЖАТЬ КНОПКУ и увидеть,
что именно ломается, если делать «как проще». Объяснять словами, почему
нужна процедура с блокировкой, бесполезно — надо показать поломку.

Что здесь есть:
  POST /learning/reset-stock    — вернуть остаток товара в исходное состояние,
                                  чтобы опыт можно было повторять
  POST /learning/naive-reserve  — резервирование «в лоб»: прочитать остаток,
                                  подумать, записать. Без блокировки и без
                                  транзакции на все изменения.

Сравнивать с правильным вариантом: POST /internal/inventory/reserve,
который вызывает процедуру inventory_svc.sp_reserve_stock.
"""

import logging
import time

from fastapi import APIRouter
from pydantic import BaseModel, Field

from libs.common import db
from libs.common.errors import NotFoundError

log = logging.getLogger(__name__)

router = APIRouter(prefix="/learning", tags=["Учебные ручки (намеренно неправильные)"])


class ResetStockRequest(BaseModel):
    product_id: int = Field(6, description="Какой товар вернуть в исходное состояние")
    on_hand_qty: int = Field(1, ge=0, le=1000, description="Сколько штук положить на склад")


class ExpireReservationsRequest(BaseModel):
    order_id: int = Field(..., description="Заказ, резервы которого нужно состарить")


class NaiveReserveRequest(BaseModel):
    product_id: int = Field(6, description="Товар")
    qty: int = Field(1, gt=0, description="Сколько резервируем")
    think_ms: int = Field(
        400, ge=0, le=3000,
        description="Пауза между «прочитал остаток» и «записал резерв». "
                    "В жизни эту паузу создаёт сеть и работа приложения",
    )


@router.post("/reset-stock", summary="Вернуть остаток товара в исходное состояние")
def reset_stock(request: ResetStockRequest) -> dict:
    """
    Служебная ручка для повторяемости опытов.

    Снимает все резервы по товару и выставляет остаток заново.
    Нужна, чтобы демонстрацию можно было провести несколько раз подряд.
    """
    db.execute(
        "DELETE FROM inventory_svc.stock_reservations WHERE product_id = %s",
        (request.product_id,),
    )
    db.execute(
        """
        INSERT INTO inventory_svc.stock (product_id, on_hand_qty, reserved_qty)
        VALUES (%s, %s, 0)
        ON CONFLICT (product_id) DO UPDATE SET on_hand_qty = EXCLUDED.on_hand_qty, reserved_qty = 0
        """,
        (request.product_id, request.on_hand_qty),
    )
    log.info("Учебный сброс: товар %s -> %s шт., резервы сняты",
             request.product_id, request.on_hand_qty)
    return {
        "product_id": request.product_id,
        "on_hand_qty": request.on_hand_qty,
        "reserved_qty": 0,
        "message": "Остаток возвращён в исходное состояние",
    }


@router.post(
    "/expire-reservations",
    summary="Состарить резервы заказа — имитация срабатывания фоновой задачи",
    description=(
        "Переводит активные резервы заказа в статус `EXPIRED` и возвращает товар "
        "в свободный остаток — то же самое, что делает джоба `reservation_expiry_job`, "
        "когда истекает срок резерва.\n\n"
        "Нужна, чтобы на занятии воспроизвести окно между двумя фоновыми задачами "
        "за секунду, а не ждать 15 минут (задача #3).\n\n"
        "После вызова заказ остаётся в статусе `RESERVED`, но резерва под него уже нет — "
        "попробуйте его оплатить."
    ),
)
def expire_reservations(request: ExpireReservationsRequest) -> dict:
    """
    Имитируем срабатывание джобы склада: резерв снят, а заказ ещё не отменён.

    Это ровно то состояние, в котором раньше можно было оплатить заказ
    и получить PAID с несписанным товаром.
    """
    before = db.fetch_one(
        "SELECT count(*) AS n FROM inventory_svc.stock_reservations "
        "WHERE order_id = %s AND status = 'ACTIVE'",
        (request.order_id,),
    )
    db.call_procedure("inventory_svc.sp_release_reservation", request.order_id, "EXPIRED")

    log.warning("Учебная имитация: резервы заказа %s состарены (%s шт.)",
                request.order_id, before["n"] if before else 0)
    return {
        "order_id": request.order_id,
        "expired_reservations": before["n"] if before else 0,
        "message": "Резервы сняты. Заказ остался в статусе RESERVED — попробуйте его оплатить",
    }


@router.post(
    "/naive-reserve",
    summary="Резервирование «в лоб» — так делать НЕЛЬЗЯ",
    description=(
        "Намеренно неправильная реализация для демонстрации.\n\n"
        "Делает ровно то, что кажется очевидным:\n"
        "1. прочитать доступный остаток;\n"
        "2. проверить, что хватает;\n"
        "3. записать резерв.\n\n"
        "**Чего здесь нет:** блокировки строки и общей транзакции. "
        "Если вызвать эту ручку одновременно двумя запросами на последний товар, "
        "оба пройдут проверку — и второй либо создаст перепродажу, либо упадёт "
        "с технической ошибкой ограничения таблицы.\n\n"
        "Правильный вариант — `POST /internal/inventory/reserve`, "
        "который вызывает процедуру `sp_reserve_stock` с `FOR UPDATE`."
    ),
)
def naive_reserve(request: NaiveReserveRequest) -> dict:
    """
    ШАГ 1. Читаем остаток — обычным SELECT, без блокировки.

    Именно здесь и кроется беда: строка не заблокирована, и её в этот же момент
    может прочитать кто-то ещё и увидеть ровно то же самое число.
    """
    row = db.fetch_one(
        """
        SELECT on_hand_qty, reserved_qty,
               inventory_svc.fn_available_qty(product_id) AS available_qty
        FROM inventory_svc.stock
        WHERE product_id = %s
        """,
        (request.product_id,),
    )
    if row is None:
        raise NotFoundError("Товар отсутствует на складе", {"product_id": request.product_id})

    available = row["available_qty"]
    log.info("НАИВНЫЙ резерв: прочитали доступно=%s для товара %s", available, request.product_id)

    # ШАГ 2. «Думаем». В жизни эту паузу создаёт сеть, сериализация,
    # обращение к другому сервису — что угодно. Здесь она явная,
    # чтобы гонку было видно на занятии, а не раз в тысячу запусков.
    time.sleep(request.think_ms / 1000)

    # ШАГ 3. Проверяем по УЖЕ УСТАРЕВШЕМУ числу.
    if available < request.qty:
        return {
            "result": "REFUSED",
            "saw_available": available,
            "message": f"Отказ: видели {available}, запрошено {request.qty}",
        }

    # ШАГ 4. Записываем. За время «раздумий» остаток мог измениться —
    # и мы об этом не знаем.
    db.execute(
        "UPDATE inventory_svc.stock SET reserved_qty = reserved_qty + %s WHERE product_id = %s",
        (request.qty, request.product_id),
    )

    after = db.fetch_one(
        """
        SELECT on_hand_qty, reserved_qty,
               inventory_svc.fn_available_qty(product_id) AS available_qty
        FROM inventory_svc.stock WHERE product_id = %s
        """,
        (request.product_id,),
    )
    log.warning("НАИВНЫЙ резерв: записали. Теперь резерв=%s при остатке=%s",
                after["reserved_qty"], after["on_hand_qty"])

    return {
        "result": "RESERVED",
        "saw_available": available,
        "on_hand_qty": after["on_hand_qty"],
        "reserved_qty": after["reserved_qty"],
        "message": f"Зарезервировано {request.qty} шт. (видели доступно {available})",
    }
