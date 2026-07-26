# 4. Путь запроса: от кнопки до базы данных

Самый полезный разбор для аналитика. Берём одно нажатие кнопки
«Оформить заказ» и прослеживаем всё, что происходит дальше.

> **Показать вживую:** витрина → вкладка «Тренажёр» → кнопка «Запустить разбор».
> Система выполнит настоящий заказ и объяснит каждый шаг.

---

## Общая картина

```
 Браузер                                                    Что происходит
 ────────────────────────────────────────────────────────────────────────────
 [Оформить заказ]
      │
      │ POST http://localhost:8004/api/orders
      │ {"user_id": 1, "items": [...], "delivery_address": "..."}
      ▼
 order-service
      │
      ├─ middleware ──────────── присвоить request_id, засечь время
      ├─ схема (pydantic) ────── проверить структуру запроса
      ├─ routes ──────────────── найти обработчик для POST /api/orders
      ├─ controller ──────────── достать данные, позвать бизнес-логику
      │
      └─ core: create_order()
             │
             ├─ 1. validator ─────────── дубли, лимит на позицию
             ├─ 2. HTTP → user-service ── кто заказывает, активен ли
             ├─ 3. HTTP → product-service ─ цена каждой позиции
             ├─ 4. repository → БД ────── INSERT заказ + позиции
             │                            (триггер считает сумму)
             ├─ 5. HTTP → inventory-service ─ зарезервировать товар
             │                            (процедура sp_reserve_stock)
             └─ 6. repository → БД ────── CALL sp_change_order_status
                                          (проверка перехода, история, outbox)
      │
      ▼
 201 Created + карточка заказа
```

---

## Шаг за шагом, с файлами

### Шаг 0. Браузер отправляет запрос

**Файл:** [frontend/app.js](../frontend/app.js), обработчик кнопки `create-order`

```javascript
const order = await api('order', '/api/orders', {
  method: 'POST',
  body: JSON.stringify({
    user_id: Number(el('user-select').value),
    items: cart.map((i) => ({ product_id: i.product_id, qty: i.qty })),
    delivery_address: el('delivery-address').value,
  }),
});
```

**Обратите внимание:** браузер посылает только `product_id` и `qty`.
Ни цены, ни названия товара. Цену сервис узнаёт сам — иначе покупатель
прислал бы свою.

> Это можно и нужно показать в DevTools: [08-devtools.md](08-devtools.md)

---

### Шаг 1. Middleware: присвоение request_id

**Файл:** [libs/common/middleware.py](../libs/common/middleware.py)

Каждый входящий запрос сначала попадает в «прослойку», которая:

* берёт `X-Request-Id` из заголовка, а если его нет — создаёт новый;
* засекает время;
* после обработки пишет строку в лог и в трассировку;
* возвращает `X-Request-Id` клиенту в заголовке ответа.

**Зачем аналитику:** этот идентификатор — единственный способ связать
воедино записи в логах четырёх разных сервисов.

---

### Шаг 2. Проверка структуры запроса

**Файл:** [models/order_schemas.py](../services/order-service/models/order_schemas.py)

```python
class CreateOrderRequest(BaseModel):
    user_id: int
    items: list[OrderItemRequest] = Field(..., min_length=1)
    delivery_address: str = Field(..., min_length=5, max_length=500)
    comment: str | None = Field(None, max_length=500)
```

Если прислать заказ без адреса, дальше запрос не пройдёт вообще —
ответ будет `400 REQUEST_SCHEMA_INVALID` с указанием проблемного поля.

**Это первая линия проверки, и она бесплатная** — её описывает схема,
а выполняет библиотека.

---

### Шаг 3. Роут находит обработчик

**Файл:** [routes/order_routes.py](../services/order-service/routes/order_routes.py)

```python
@router.post("/api/orders", response_model=OrderResponse, status_code=201, ...)
def create_order(request: CreateOrderRequest):
    return controller.create_order(request)
```

Здесь же написано описание ручки, которое вы потом увидите в Swagger —
включая перечень кодов ошибок.

---

### Шаг 4. Контроллер

**Файл:** [controllers/order_controller.py](../services/order-service/controllers/order_controller.py)

```python
def create_order(self, request: CreateOrderRequest) -> dict:
    items = [{"product_id": i.product_id, "qty": i.qty} for i in request.items]
    return _service.create_order(
        user_id=request.user_id,
        items=items,
        delivery_address=request.delivery_address,
        comment=request.comment,
    )
```

Четыре строчки. Контроллер ничего не решает — он передаёт работу дальше.

---

### Шаг 5. Бизнес-логика: проверки без сети

**Файл:** [core/order_service.py](../services/order-service/core/order_service.py)

```python
self.validator.validate_items(items)
```

Проверяются дубли товаров и лимит на позицию.

**Почему это первым:** незачем дёргать три соседних сервиса, если в заказе
один и тот же товар дважды. Правило: **сначала дешёвые проверки, потом дорогие.**

---

### Шаг 6. Вызов user-service

```python
user = self.user_client.get(f"/api/users/{user_id}")
self.validator.validate_user_can_order(user)
```

По сети уходит `GET http://localhost:8001/api/users/1` с заголовками
`X-Request-Id` и `X-Caller-Service: order-service`.

**Что важно:** данных о пользователе в базе заказов НЕТ. `order_svc.orders.user_id` —
это просто число, без внешнего ключа. Чтобы проверить статус пользователя,
приходится идти по сети. Это цена микросервисов, и её нужно учитывать
в требованиях: что делать, если сосед не ответил.

---

### Шаг 7. Один вызов product-service за ценами

```python
product_ids = ",".join(str(item["product_id"]) for item in items)
prices_response = self.product_client.get("/internal/products/prices",
                                          params={"ids": product_ids})
```

Один запрос на весь заказ — сколько бы позиций в нём ни было.

**А раньше здесь был цикл.** По вызову на каждую позицию: заказ из десяти
позиций порождал десять запросов по сети. Это называется **«проблема N+1»**,
и вот чем она плоха:

* время создания заказа растёт линейно с размером корзины;
* нагрузка на product-service кратна числу позиций;
* при недоступности соседа шансов упасть в N раз больше.

**Как её нашли — это и есть работа аналитика.** Не чтением кода, а взглядом
на панель «Трассировка»: заказ из двух позиций, а вызовов к product-service
почему-то два. Дальше — задача, требование, исправление:

> При создании заказа из N позиций к product-service выполняется ровно один
> запрос независимо от N. Если хотя бы один товар не найден или неактивен,
> заказ не создаётся, а клиент получает ошибку с указанием проблемного товара.

Разбор целиком — [задача #1](https://github.com/AndreyPol1991/online-store-analyst-trainer/issues/1)
и [Pull Request #2](https://github.com/AndreyPol1991/online-store-analyst-trainer/pull/2)
в репозитории. Их полезно показать ученикам как пример полного цикла:
заметили по трассировке → описали требование → изменили контракт → проверили.

Обратите внимание, что старая ручка `GET /internal/products/{id}/price`
осталась на месте. Её удаление было бы **ломающим изменением** — ей могли
пользоваться другие потребители, о которых мы не знаем.

Внутри product-service цена берётся не из таблицы напрямую, а через
**функцию базы данных** `fn_product_price`, которая заодно проверяет,
что товар активен.

---

### Шаг 8. Сохранение заказа в базу

```python
order_id = self.repository.create_order(user_id, delivery_address, comment)
for item in enriched_items:
    self.repository.add_item(order_id, ...)
```

Уходит `INSERT INTO order_svc.orders ...`, затем по одному
`INSERT INTO order_svc.order_items ...`.

**Скрытое действие:** после каждой вставки позиции срабатывает
**триггер** `trg_order_items_recalc` и пересчитывает `orders.total_amount`.
В коде сервиса сумма не считается вообще — поэтому она никогда не разойдётся
с позициями.

Название и цена товара **копируются** в позицию заказа. Это осознанное
дублирование: если завтра товар подорожает, старый заказ не должен измениться.

---

### Шаг 9. Резервирование товара

```python
self.inventory_client.post("/internal/inventory/reserve", json={...})
```

inventory-service вызывает **процедуру** `sp_reserve_stock`, которая:

1. блокирует строку остатка (`FOR UPDATE`) — чтобы два покупателя
   не купили один последний товар;
2. проверяет доступное количество;
3. увеличивает `reserved_qty`;
4. создаёт запись резерва со сроком жизни 15 минут;
5. пишет строку в журнал движений.

Все пять действий — в одной транзакции. Не хватило товара на шаге 2 —
не произойдёт ничего.

**Если резерв не удался**, срабатывает компенсация:

```python
except Exception as exc:
    self.repository.change_status(order_id, "CANCELLED", "Не удалось зарезервировать товар")
    raise
```

Заказ не остаётся «висяком». Это компенсирующее действие обязательно
описывается в требованиях.

---

### Шаг 10. Смена статуса

```python
self.repository.change_status(order_id, "RESERVED", "Товар зарезервирован", "order-service")
```

Уходит `CALL order_svc.sp_change_order_status(...)`. Процедура:

1. проверяет по справочнику, разрешён ли переход `NEW → RESERVED`;
2. меняет статус;
3. пишет строку в историю статусов;
4. кладёт событие `ORDER_RESERVED` в таблицу `outbox_messages`.

---

### Шаг 11. Ответ пользователю

```
HTTP 201 Created
X-Request-Id: 5a381b38
{ "id": 4, "status": "RESERVED", "total_amount": 11570.00, "items": [...] }
```

Пользователь получил ответ. **Но система ещё не закончила работу.**

---

### Шаг 12. Асинхронное продолжение (уже после ответа)

Через 5 секунд просыпается джоба `outbox_dispatch_job`, забирает событие
`ORDER_RESERVED` и отправляет уведомление в user-service:

```
POST http://localhost:8001/internal/notifications
{"user_id": 1, "subject": "Заказ оформлен", "body": "Заказ №4 на сумму ..."}
```

Покупатель к этому моменту давно закрыл страницу. И это правильно:
скорость ответа не должна зависеть от сервиса уведомлений.

---

## Итог: сколько всего произошло

Одно нажатие кнопки:

| Что | Сколько |
|---|---|
| HTTP-запросов между сервисами | 4 |
| Запросов в базу данных | около 12 |
| Вызовов процедур БД | 2 |
| Вызовов функций БД | 2 |
| Сработавших триггеров | 3 |
| Изменённых таблиц | 5 |
| Асинхронных событий | 1 |

**Всё это видно в панели «Трассировка»** — и это главный аргумент,
когда бизнес спрашивает «почему такая простая кнопка делается две недели».

---

## Упражнение

Пройдите тот же путь для сценария **оплаты заказа** (`POST /api/orders/{id}/pay`)
и ответьте:

1. К каким сервисам обращается order-service при оплате?
2. Какая процедура вызывается и что она меняет в остатках?
3. Почему нельзя сначала пометить заказ оплаченным, а потом списать товар?

<details>
<summary>Ответы</summary>

1. Только к `inventory-service` — `POST /internal/inventory/consume`.
   Пользователя и цены перепроверять не нужно, они уже зафиксированы в заказе.
2. `sp_consume_reservation`: уменьшает и `on_hand_qty`, и `reserved_qty`,
   переводит резерв в статус `CONSUMED`, пишет движение со знаком минус.
3. Если сначала пометить оплаченным, а склад откажет, заказ окажется
   оплаченным без товара. Порядок «сначала внешнее действие, потом фиксация
   у себя» — общее правило для таких сценариев.

</details>

---

Дальше: [5. Межсервисное взаимодействие](05-mezhservisnoe-vzaimodejstvie.md)
