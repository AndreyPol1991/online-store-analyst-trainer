"""
ДЖОБА: снятие протухших резервов.

САМАЯ НАГЛЯДНАЯ ДЖОБА ПРОЕКТА — её работу видно на витрине.

Сценарий для демонстрации на занятии:
  1. Создать заказ на товар, которого мало (например, id=6, остаток 1 шт.).
  2. Обновить каталог — товара больше нет в наличии (он в резерве).
  3. НЕ оплачивать заказ.
  4. Подождать, пока истечёт срок резерва.
  5. Джоба сработает — и товар снова появится в продаже, сам собой.

Чтобы не ждать 15 минут, запускайте order-service с коротким сроком резерва:
    RESERVATION_TTL_MINUTES=1

Что делает джоба технически: вызывает процедуру
inventory_svc.sp_release_expired_reservations(), которая находит все резервы
с expires_at < now() и снимает их.
"""

import logging

from repositories.inventory_repository import InventoryRepository

log = logging.getLogger(__name__)

_repository = InventoryRepository()


def run() -> None:
    # Сначала считаем, сколько резервов протухло, — чтобы было что написать в лог.
    # Без этого джоба работала бы «молча», и на занятии нечего было бы показать.
    expired_count = _repository.count_expired_reservations()
    if expired_count == 0:
        return

    log.info("Джоба резервов: найдено %s истёкших резервов, снимаем", expired_count)
    _repository.release_expired()
    log.info("Джоба резервов: товар возвращён в свободный остаток")
