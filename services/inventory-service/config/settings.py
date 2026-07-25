"""Конфигурация сервиса склада."""

from libs.common.config import load_config

config = load_config(service_name="inventory-service", default_port=8003)
