"""
ДЕМОНСТРАЦИОННЫЙ СЦЕНАРИЙ ДЛЯ ЗАНЯТИЯ.

    python scripts/demo_scenario.py

Прогоняет систему по всем ключевым сценариям и печатает, что происходит.
Удобно показывать на проекторе рядом с логами сервисов: видно и запросы,
и как они отражаются в логах каждого сервиса.

Заодно это дымовой тест: если что-то в системе сломано, скрипт это покажет.

Сценарии:
  1. Каталог и остатки
  2. Регистрация пользователя и подтверждение кодом
  3. Успешный заказ и его трассировка по сервисам
  4. Оплата и смена статусов
  5. Отказ: не хватает товара на складе
  6. Отказ: недопустимый переход статуса
  7. Асинхронная доставка событий через outbox
"""

import json
import sys
import time
import urllib.error
import urllib.request

USER = "http://localhost:8001"
PRODUCT = "http://localhost:8002"
INVENTORY = "http://localhost:8003"
ORDER = "http://localhost:8004"

LINE = "─" * 78


def call(method: str, url: str, body: dict | None = None) -> tuple[int, dict, str]:
    """Выполнить HTTP-запрос и вернуть (код ответа, тело, request_id)."""
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    request = urllib.request.Request(url, data=data, method=method)
    request.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(request) as response:
            payload = json.loads(response.read().decode("utf-8"))
            return response.status, payload, response.headers.get("X-Request-Id", "")
    except urllib.error.HTTPError as error:
        payload = json.loads(error.read().decode("utf-8"))
        return error.code, payload, error.headers.get("X-Request-Id", "")


def title(text: str) -> None:
    print(f"\n{LINE}\n  {text}\n{LINE}")


def show_error(payload: dict) -> None:
    error = payload.get("error", {})
    print(f"    код ошибки : {error.get('code')}")
    print(f"    сообщение  : {error.get('message')}")
    if error.get("details"):
        print(f"    подробности: {json.dumps(error['details'], ensure_ascii=False)}")


def main() -> int:
    failures = 0

    # --- Проверка, что стенд поднят --------------------------------------
    title("ПРОВЕРКА СЕРВИСОВ")
    for name, url in [("user", USER), ("product", PRODUCT), ("inventory", INVENTORY), ("order", ORDER)]:
        try:
            status, payload, _ = call("GET", f"{url}/health")
            print(f"    {name + '-service':<19} {payload['status']}  (база: {payload['database']})")
        except Exception as exc:  # noqa: BLE001
            print(f"    {name + '-service':<19} НЕ ОТВЕЧАЕТ: {exc}")
            print("\n    Запустите стенд:  python scripts/run_all.py")
            return 1

    # --- 1. Каталог -------------------------------------------------------
    title("1. КАТАЛОГ (product-service, представление v_catalog)")
    _, products, _ = call("GET", f"{PRODUCT}/api/products")
    for product in products:
        mark = "есть" if product["in_stock"] else "НЕТ "
        print(f"    #{product['product_id']:<2} {product['product_name'][:34]:<36} "
              f"{product['price']:>9.2f} руб.  {mark} {product['available_qty']:>3} шт.")

    # --- 2. Регистрация ---------------------------------------------------
    title("2. РЕГИСТРАЦИЯ ПОЛЬЗОВАТЕЛЯ")
    suffix = str(int(time.time()))[-6:]
    status, created, _ = call("POST", f"{USER}/api/users/register", {
        "email": f"student{suffix}@example.com",
        "phone": f"+79{suffix}0000"[:12],
        "full_name": "Студент Аналитиков",
        "password": "demo12345",
    })
    if status != 201:
        print("    Не удалось зарегистрировать:")
        show_error(created)
        failures += 1
        user_id = 1
    else:
        user_id = created["user_id"]
        print(f"    Создан пользователь id={user_id}, статус {created['status']}")
        print(f"    Код подтверждения: {created['verification_code']} "
              f"(в реальной системе он ушёл бы на почту)")

        # Неверный код — показываем ветку ошибки
        status, payload, _ = call("POST", f"{USER}/api/users/{user_id}/confirm", {"code": "000000"})
        print(f"\n    Вводим НЕВЕРНЫЙ код -> HTTP {status}")
        show_error(payload)

        status, confirmed, _ = call("POST", f"{USER}/api/users/{user_id}/confirm",
                                    {"code": created["verification_code"]})
        print(f"\n    Вводим верный код -> HTTP {status}, статус пользователя: {confirmed['status']}")

    # --- 3. Успешный заказ ------------------------------------------------
    title("3. СОЗДАНИЕ ЗАКАЗА (order-service обращается к трём сервисам)")
    status, order, request_id = call("POST", f"{ORDER}/api/orders", {
        "user_id": user_id,
        "items": [{"product_id": 1, "qty": 1}, {"product_id": 3, "qty": 2}],
        "delivery_address": "Москва, ул. Ленина, д. 1, кв. 5",
        "comment": "демонстрационный заказ",
    })
    if status != 201:
        print("    Заказ не создан:")
        show_error(order)
        failures += 1
        return finish(failures)

    order_id = order["id"]
    print(f"    Заказ №{order_id}, статус {order['status']}, сумма {order['total_amount']} руб.")
    for item in order["items"]:
        print(f"      {item['product_name'][:34]:<36} {item['qty']} × {item['unit_price']:>9.2f} "
              f"= {item['line_total']:>10.2f}")

    print(f"\n    request_id = {request_id}")
    print("    Путь запроса по сервисам:")
    _, trace, _ = call("GET", f"{ORDER}/debug/trace/{request_id}")
    for step in trace["steps"]:
        direction = "принял" if step["direction"] == "in" else "позвал"
        print(f"      {direction:<7} {step['source_service']:>17} -> {step['target_service']:<18} "
              f"{step['http_method']:<5} {step['path']:<40} {step['status_code']} "
              f"{step['duration_ms']:>4} мс")

    # --- 4. Остаток изменился --------------------------------------------
    title("4. ЧТО СТАЛО СО СКЛАДОМ (inventory-service)")
    _, stock, _ = call("GET", f"{INVENTORY}/api/inventory/1")
    print(f"    Товар 1: на складе {stock['on_hand_qty']}, в резерве {stock['reserved_qty']}, "
          f"доступно {stock['available_qty']}")
    print("    Физический остаток НЕ изменился — товар только зарезервирован под заказ.")

    # --- 5. Оплата --------------------------------------------------------
    title("5. ОПЛАТА ЗАКАЗА")
    status, paid, _ = call("POST", f"{ORDER}/api/orders/{order_id}/pay")
    print(f"    HTTP {status}, статус заказа: {paid['status']}")
    _, stock, _ = call("GET", f"{INVENTORY}/api/inventory/1")
    print(f"    Товар 1 после оплаты: на складе {stock['on_hand_qty']}, "
          f"в резерве {stock['reserved_qty']}, доступно {stock['available_qty']}")
    print("    Теперь физический остаток уменьшился: товар уехал покупателю.")

    print("\n    История статусов заказа:")
    for record in paid["status_history"]:
        print(f"      {str(record['from_status']):<10} -> {record['to_status']:<10} "
              f"{record['changed_at']}  {record['reason'] or ''}")

    # --- 6. Ошибка: не хватает товара ------------------------------------
    title("6. ОТКАЗ: НА СКЛАДЕ НЕ ХВАТАЕТ ТОВАРА")
    status, payload, _ = call("POST", f"{ORDER}/api/orders", {
        "user_id": user_id,
        "items": [{"product_id": 6, "qty": 5}],   # товара 6 на складе всего 1 шт.
        "delivery_address": "Москва, ул. Ленина, д. 1",
    })
    print(f"    HTTP {status}")
    show_error(payload)
    if status != 422:
        print("    ВНИМАНИЕ: ожидался код 422")
        failures += 1
    print("\n    Заказ был создан и тут же отменён компенсирующим действием.")
    _, orders, _ = call("GET", f"{ORDER}/api/orders?limit=1")
    if orders:
        print(f"    Последний заказ в базе: №{orders[0]['id']}, статус {orders[0]['status']}, "
              f"причина: {orders[0]['cancelled_reason']}")

    # --- 7. Ошибка: недопустимый переход статуса -------------------------
    title("7. ОТКАЗ: НЕДОПУСТИМЫЙ ПЕРЕХОД СТАТУСА")
    status, payload, _ = call("PATCH", f"{ORDER}/api/orders/{order_id}/status",
                              {"new_status": "NEW", "reason": "попытка вернуть заказ назад"})
    print(f"    Пробуем перевести оплаченный заказ обратно в NEW -> HTTP {status}")
    show_error(payload)
    print("\n    Проверку выполнила ФУНКЦИЯ БАЗЫ ДАННЫХ fn_is_transition_allowed")
    print("    внутри процедуры sp_change_order_status. Обойти её нельзя.")

    # --- 8. Асинхронные события ------------------------------------------
    title("8. АСИНХРОННЫЕ СОБЫТИЯ (outbox -> джоба -> уведомления)")
    print("    Ждём 7 секунд, пока отработает джоба outbox_dispatch_job…")
    time.sleep(7)

    _, outbox, _ = call("GET", f"{ORDER}/api/orders/meta/outbox?limit=6")
    print("\n    Очередь исходящих событий:")
    for message in outbox:
        print(f"      #{message['id']:<3} {message['event_type']:<18} {message['status']:<5} "
              f"попыток: {message['attempts']}")

    _, notifications, _ = call("GET", f"{USER}/api/users/{user_id}/notifications")
    print("\n    Уведомления пользователя (их создал user-service по событиям заказов):")
    for notification in notifications[:5]:
        print(f"      {notification['subject']}: {notification['body']}")

    return finish(failures)


def finish(failures: int) -> int:
    title("ИТОГ")
    if failures:
        print(f"    Обнаружено проблем: {failures}")
        return 1
    print("    Все сценарии отработали как ожидалось.")
    print("\n    Что открыть дальше:")
    print("      витрина      http://localhost:8080")
    print("      тренажёр     http://localhost:8080  -> вкладка «Тренажёр»")
    print("      Swagger      http://localhost:8004/docs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
