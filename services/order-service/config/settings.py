"""
Конфигурация сервиса заказов.

Кроме общих настроек здесь два БИЗНЕС-параметра. Обратите внимание:
они вынесены в конфиг, а не зашиты в код, потому что бизнес меняет их
без участия разработчика.
"""

import os

from libs.common.config import load_config

config = load_config(service_name="order-service", default_port=8004)

# Сколько минут держим товар в резерве и ждём оплату.
# На занятии удобно поставить 1, чтобы джоба отмены сработала быстро:
#     RESERVATION_TTL_MINUTES=1
RESERVATION_TTL_MINUTES = int(os.getenv("RESERVATION_TTL_MINUTES", "15"))

# Максимальное количество одной позиции в заказе — защита от опечатки и от перекупщиков.
MAX_QTY_PER_ITEM = int(os.getenv("MAX_QTY_PER_ITEM", "10"))

# Максимальная сумма заказа без дополнительного подтверждения.
MAX_ORDER_AMOUNT = float(os.getenv("MAX_ORDER_AMOUNT", "300000"))
