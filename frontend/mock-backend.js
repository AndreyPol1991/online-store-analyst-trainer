/* =============================================================================
 * ДЕМО-РЕЖИМ: эмуляция бэкенда прямо в браузере
 * =============================================================================
 * ЗАЧЕМ ЭТОТ ФАЙЛ СУЩЕСТВУЕТ
 *
 * Настоящий стенд — это четыре программы на Python и база PostgreSQL.
 * Их нельзя запустить на статическом хостинге вроде GitHub Pages.
 * Чтобы ученик мог открыть ссылку и сразу работать, здесь воспроизведено
 * поведение бэкенда: те же адреса ручек, те же схемы ответов, те же коды
 * ошибок, та же статусная модель и та же трассировка межсервисных вызовов.
 *
 * ЧЕСТНАЯ ОГОВОРКА, которую стоит проговорить ученикам:
 * это ИМИТАЦИЯ. Здесь нет ни сети между сервисами, ни транзакций, ни блокировок
 * строк, ни настоящих процедур базы данных. Времена ответа выдуманы.
 * Всё, что здесь показано, в настоящем стенде происходит по-настоящему —
 * поэтому для занятий по коду и по базе данных нужен локальный запуск.
 *
 * ЧТО ЗДЕСЬ ВОСПРОИЗВЕДЕНО ЧЕСТНО:
 *   - разделение данных по сервисам (у каждого свой кусок state);
 *   - порядок шагов создания заказа и компенсация при отказе;
 *   - справочник переходов статусов и проверка по нему;
 *   - формула «доступно = остаток − резерв»;
 *   - outbox и фоновая доставка событий;
 *   - коды ошибок и HTTP-статусы один в один с настоящими сервисами.
 * ========================================================================== */

const MockBackend = (function () {

  // ---------------------------------------------------------------------------
  // ДАННЫЕ. Разложены по «владельцам» — так же, как схемы в настоящей базе.
  // ---------------------------------------------------------------------------
  const state = {
    // --- схема product_svc ---
    categories: [
      { id: 1, code: 'electronics', name: 'Электроника' },
      { id: 2, code: 'home', name: 'Товары для дома' },
      { id: 3, code: 'sport', name: 'Спорт и отдых' },
    ],
    products: [
      { id: 1, sku: 'EL-1001', name: 'Наушники беспроводные Sonic X2', description: 'Bluetooth 5.3, 30 часов работы, шумоподавление', category_id: 1, price: 5990, is_active: true },
      { id: 2, sku: 'EL-1002', name: 'Умная колонка HomeVoice', description: 'Голосовой помощник, Wi-Fi, подсветка', category_id: 1, price: 7490, is_active: true },
      { id: 3, sku: 'EL-1003', name: 'Powerbank 20000 мАч', description: 'Быстрая зарядка 45 Вт, два порта USB-C', category_id: 1, price: 2790, is_active: true },
      { id: 4, sku: 'HM-2001', name: 'Чайник электрический SteelPro', description: '1.7 л, нержавеющая сталь, автоотключение', category_id: 2, price: 3290, is_active: true },
      { id: 5, sku: 'HM-2002', name: 'Набор контейнеров, 5 шт.', description: 'Стекло, крышки с защёлками, для СВЧ', category_id: 2, price: 1490, is_active: true },
      { id: 6, sku: 'HM-2003', name: 'Гирлянда интерьерная, 5 м', description: 'Тёплый белый свет, 220 В, IP20', category_id: 2, price: 990, is_active: true },
      { id: 7, sku: 'SP-3001', name: 'Коврик для йоги ProMat', description: '183x61 см, толщина 6 мм, нескользящий', category_id: 3, price: 2190, is_active: true },
      { id: 8, sku: 'SP-3002', name: 'Гантели разборные, 2х10 кг', description: 'Сталь с виниловым покрытием, набор дисков', category_id: 3, price: 6890, is_active: true },
    ],
    priceHistory: [],

    // --- схема inventory_svc ---
    // Товар 6 намеренно в одном экземпляре, товар 8 — отсутствует:
    // так на занятии легко показать обе ошибки склада.
    stock: {
      1: { on_hand: 25, reserved: 0 }, 2: { on_hand: 12, reserved: 0 },
      3: { on_hand: 40, reserved: 0 }, 4: { on_hand: 18, reserved: 0 },
      5: { on_hand: 33, reserved: 0 }, 6: { on_hand: 1, reserved: 0 },
      7: { on_hand: 15, reserved: 0 }, 8: { on_hand: 0, reserved: 0 },
    },
    reservations: [],
    movements: [],

    // --- схема user_svc ---
    users: [
      { id: 1, email: 'demo@example.com', phone: '+79990000001', full_name: 'Демо Покупатель',
        status: 'ACTIVE', created_at: new Date().toISOString() },
    ],
    codes: [],
    notifications: [],

    // --- схема order_svc ---
    orders: [],
    orderItems: [],
    statusHistory: [],
    outbox: [],
    transitions: [
      { from_status: 'NEW', to_status: 'RESERVED', description: 'Товар успешно зарезервирован на складе' },
      { from_status: 'NEW', to_status: 'CANCELLED', description: 'Отмена сразу после создания' },
      { from_status: 'RESERVED', to_status: 'PAID', description: 'Покупатель оплатил заказ' },
      { from_status: 'RESERVED', to_status: 'CANCELLED', description: 'Не оплатили вовремя или отменил покупатель' },
      { from_status: 'PAID', to_status: 'SHIPPED', description: 'Заказ передан в доставку' },
      { from_status: 'PAID', to_status: 'CANCELLED', description: 'Отмена оплаченного заказа, требуется возврат денег' },
      { from_status: 'SHIPPED', to_status: 'DELIVERED', description: 'Заказ вручён покупателю' },
    ],

    // --- схема trace ---
    trace: [],

    seq: { user: 1, order: 0, item: 0, code: 0, notification: 0, outbox: 0, trace: 0, reservation: 0, product: 8 },

    // «Выключенные» сервисы — для учебного опыта «что будет, если сосед упал».
    // В настоящем стенде для этого останавливают процесс сервиса.
    down: new Set(),
  };

  const RESERVATION_TTL_MINUTES = 15;
  const MAX_QTY_PER_ITEM = 10;
  const MAX_ORDER_AMOUNT = 300000;

  // ---------------------------------------------------------------------------
  // Вспомогательное
  // ---------------------------------------------------------------------------
  const nextId = (key) => ++state.seq[key];
  const now = () => new Date().toISOString();
  const randomId = () => Math.random().toString(16).slice(2, 10);

  /** Ошибка в том же формате, что отдают настоящие сервисы. */
  function fail(status, code, message, details = {}) {
    throw { __apiError: true, status, code, message, details };
  }

  /** Правдоподобная длительность шага, чтобы трассировка выглядела живой. */
  const ms = (min, max) => Math.round(min + Math.random() * (max - min));

  /**
   * Проверка «сосед жив?».
   *
   * Если сервис «выключен», получается ровно то же, что в жизни: сетевая ошибка.
   * Она НЕ бизнес-ошибка, поэтому превращается в 502 UPSTREAM_SERVICE_ERROR,
   * а не в 404 или 422. Именно это различие разбирается в уроке про интеграции.
   */
  function requireAlive(service) {
    if (state.down.has(service)) {
      fail(502, 'UPSTREAM_SERVICE_ERROR', `Сервис «${service}» недоступен`, {
        upstream_service: service,
        reason: 'ConnectError: соединение не установлено (сервис выключен)',
      });
    }
  }

  /** Записать шаг в трассировку — аналог таблицы trace.calls. */
  function trace(requestId, direction, source, target, method, path, status, duration, note) {
    state.trace.push({
      id: nextId('trace'), request_id: requestId, direction,
      source_service: source, target_service: target,
      http_method: method, path, status_code: status, duration_ms: duration,
      note: note || null, created_at: new Date().toTimeString().slice(0, 8),
    });
  }

  /** Пара шагов «сосед принял» + «мы позвали» — так же, как в настоящей системе. */
  function traceCall(requestId, caller, target, method, path, status) {
    const inner = ms(2, 12);
    trace(requestId, 'in', caller, target, method, path, status, inner);
    trace(requestId, 'out', caller, target, method, path, status, inner + ms(6, 20));
  }

  const availableQty = (productId) => {
    const row = state.stock[productId];
    return row ? row.on_hand - row.reserved : 0;
  };

  const findProduct = (id) => state.products.find((p) => p.id === Number(id));
  const findUser = (id) => state.users.find((u) => u.id === Number(id));
  const findOrder = (id) => state.orders.find((o) => o.id === Number(id));

  const categoryOf = (product) => state.categories.find((c) => c.id === product.category_id);

  function catalogRow(product) {
    const category = categoryOf(product);
    return {
      product_id: product.id, sku: product.sku, product_name: product.name,
      description: product.description,
      category_code: category.code, category_name: category.name,
      price: product.price,
      // В настоящей базе это колонка product_svc.products.image_url:
      // хранится ПУТЬ к файлу, а не сам файл.
      image_url: `img/${product.sku}.jpg`,
      available_qty: availableQty(product.id),
      in_stock: availableQty(product.id) > 0,
    };
  }

  function orderCard(order) {
    return {
      ...order,
      items: state.orderItems.filter((i) => i.order_id === order.id).map((i) => ({
        product_id: i.product_id, product_name: i.product_name,
        unit_price: i.unit_price, qty: i.qty, line_total: i.unit_price * i.qty,
      })),
      status_history: state.statusHistory
        .filter((h) => h.order_id === order.id)
        .map((h) => ({ from_status: h.from_status, to_status: h.to_status,
                       reason: h.reason, changed_at: h.changed_at })),
    };
  }

  // ---------------------------------------------------------------------------
  // Аналог процедуры order_svc.sp_change_order_status
  // ---------------------------------------------------------------------------
  function changeOrderStatus(orderId, newStatus, reason, changedBy = 'system') {
    const order = findOrder(orderId);
    if (!order) fail(404, 'NOT_FOUND', 'Заказ не найден', { order_id: orderId });
    if (order.status === newStatus) return;  // идемпотентность

    const allowed = state.transitions.some(
      (t) => t.from_status === order.status && t.to_status === newStatus);

    if (!allowed) {
      fail(422, 'BUSINESS_RULE_VIOLATED', 'Недопустимая смена статуса заказа', {
        order_id: orderId, requested_status: newStatus,
        database_message: `Недопустимый переход статуса заказа ${orderId}: ${order.status} -> ${newStatus}`,
      });
    }

    const from = order.status;
    order.status = newStatus;
    if (newStatus === 'PAID') order.paid_at = now();
    if (newStatus === 'CANCELLED') order.cancelled_reason = reason;

    state.statusHistory.push({
      order_id: orderId, from_status: from, to_status: newStatus, reason,
      changed_by: changedBy,
      changed_at: new Date().toLocaleString('ru-RU'),
    });

    // Событие в outbox — в той же «транзакции», что и смена статуса
    state.outbox.push({
      id: nextId('outbox'), aggregate_id: orderId,
      event_type: 'ORDER_' + newStatus, status: 'NEW', attempts: 0,
      created_at: new Date().toTimeString().slice(0, 8),
      payload: { order_id: orderId, user_id: order.user_id, from_status: from,
                 to_status: newStatus, total_amount: order.total_amount, reason },
    });
  }

  // ---------------------------------------------------------------------------
  // Аналог процедуры inventory_svc.sp_reserve_stock
  // ---------------------------------------------------------------------------
  function reserveStock(orderId, items, ttlMinutes) {
    const reserved = [];
    try {
      for (const item of items) {
        const row = state.stock[item.product_id];
        if (!row) fail(404, 'NOT_FOUND', 'Товар отсутствует на складе', { product_id: item.product_id });

        const free = availableQty(item.product_id);
        if (free < item.qty) {
          fail(422, 'BUSINESS_RULE_VIOLATED', 'Недостаточно товара на складе', {
            product_id: item.product_id,
            database_message: `Недостаточно товара ${item.product_id}: доступно ${free}, запрошено ${item.qty}`,
            upstream_service: 'inventory-service',
          });
        }

        row.reserved += item.qty;
        state.reservations.push({
          id: nextId('reservation'), order_id: orderId, product_id: item.product_id,
          qty: item.qty, status: 'ACTIVE',
          expires_at_ms: Date.now() + ttlMinutes * 60000,
          expires_at: new Date(Date.now() + ttlMinutes * 60000).toTimeString().slice(0, 8),
        });
        state.movements.push({
          id: state.movements.length + 1, product_id: item.product_id, qty_delta: 0,
          reason: `Резерв ${item.qty} шт. под заказ ${orderId}`, order_id: orderId,
          created_at: new Date().toLocaleString('ru-RU'),
        });
        reserved.push(item);
      }
    } catch (error) {
      // Правило «всё или ничего»: снимаем то, что успели зарезервировать
      if (reserved.length) releaseReservation(orderId, 'RELEASED');
      throw error;
    }
  }

  function consumeReservation(orderId) {
    state.reservations.filter((r) => r.order_id === orderId && r.status === 'ACTIVE').forEach((r) => {
      const row = state.stock[r.product_id];
      row.on_hand -= r.qty;
      row.reserved -= r.qty;
      r.status = 'CONSUMED';
      state.movements.push({
        id: state.movements.length + 1, product_id: r.product_id, qty_delta: -r.qty,
        reason: `Списание по оплаченному заказу ${orderId}`, order_id: orderId,
        created_at: new Date().toLocaleString('ru-RU'),
      });
    });
  }

  function releaseReservation(orderId, reason) {
    state.reservations.filter((r) => r.order_id === orderId && r.status === 'ACTIVE').forEach((r) => {
      state.stock[r.product_id].reserved -= r.qty;
      r.status = reason === 'EXPIRED' ? 'EXPIRED' : 'RELEASED';
      state.movements.push({
        id: state.movements.length + 1, product_id: r.product_id, qty_delta: 0,
        reason: `Снятие резерва ${r.qty} шт. по заказу ${orderId} (${reason})`, order_id: orderId,
        created_at: new Date().toLocaleString('ru-RU'),
      });
    });
  }

  // ---------------------------------------------------------------------------
  // ФОНОВЫЕ ЗАДАЧИ — те же, что в настоящих сервисах
  // ---------------------------------------------------------------------------

  /** outbox_dispatch_job: раз в 5 секунд доставляет события в user-service */
  setInterval(() => {
    const pending = state.outbox.filter((m) => m.status === 'NEW').slice(0, 20);
    if (!pending.length) return;

    const requestId = 'job-' + randomId().slice(0, 4);
    pending.forEach((message) => {
      const templates = {
        ORDER_RESERVED: ['Заказ оформлен', (p) => `Заказ №${p.order_id} на сумму ${p.total_amount} руб. оформлен. Ожидаем оплату.`],
        ORDER_PAID: ['Заказ оплачен', (p) => `Заказ №${p.order_id} оплачен на сумму ${p.total_amount} руб. Готовим к отправке.`],
        ORDER_CANCELLED: ['Заказ отменён', (p) => `Заказ №${p.order_id} отменён. Причина: ${p.reason || 'не указана'}.`],
        ORDER_SHIPPED: ['Заказ отправлен', (p) => `Заказ №${p.order_id} передан в доставку.`],
        ORDER_DELIVERED: ['Заказ доставлен', (p) => `Заказ №${p.order_id} доставлен. Спасибо за покупку!`],
      };
      const template = templates[message.event_type];
      if (template) {
        state.notifications.push({
          id: nextId('notification'), user_id: message.payload.user_id,
          channel: 'EMAIL', subject: template[0], body: template[1](message.payload),
          created_at: now(),
        });
        traceCall(requestId, 'order-service', 'user-service', 'POST', '/internal/notifications', 200);
      }
      message.status = 'SENT';
    });
  }, 5000);

  /** reservation_expiry_job: раз в 30 секунд снимает протухшие резервы */
  setInterval(() => {
    const expired = state.reservations.filter((r) => r.status === 'ACTIVE' && r.expires_at_ms < Date.now());
    const orderIds = [...new Set(expired.map((r) => r.order_id))];
    orderIds.forEach((orderId) => releaseReservation(orderId, 'EXPIRED'));
  }, 30000);

  /** order_cleanup_job: отменяет заказы, не оплаченные вовремя */
  setInterval(() => {
    state.orders
      .filter((o) => o.status === 'RESERVED' && Date.now() - o.created_ms > RESERVATION_TTL_MINUTES * 60000)
      .forEach((order) => {
        releaseReservation(order.id, 'EXPIRED');
        try { changeOrderStatus(order.id, 'CANCELLED', 'Не оплачен вовремя', 'order_cleanup_job'); }
        catch { /* уже в другом статусе — не страшно */ }
      });
  }, 30000);

  // ---------------------------------------------------------------------------
  // МАРШРУТИЗАЦИЯ ЗАПРОСОВ — аналог routes/ каждого сервиса
  // ---------------------------------------------------------------------------
  const ROUTES = {

    // ============ user-service ============
    user: (method, path, body, query, requestId) => {
      let m;

      if (path === '/health') return { service: 'user-service', status: 'ok', database: 'ok' };

      if (method === 'GET' && path === '/api/users') return state.users.map(publicUser);

      if (method === 'POST' && path === '/api/users/register') {
        const problems = [];
        if (!/^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$/.test(body.email || ''))
          problems.push({ field: 'email', problem: 'Неверный формат электронной почты' });
        if (!/^\+7\d{10}$/.test(body.phone || ''))
          problems.push({ field: 'phone', problem: 'Телефон должен быть в формате +7XXXXXXXXXX' });
        if ((body.full_name || '').trim().split(/\s+/).length < 2)
          problems.push({ field: 'full_name', problem: 'Укажите фамилию и имя' });
        if ((body.password || '').length < 8)
          problems.push({ field: 'password', problem: 'Пароль короче 8 символов' });
        if (problems.length)
          fail(400, 'VALIDATION_ERROR', 'Данные регистрации не прошли проверку', { fields: problems });

        if (state.users.some((u) => u.email.toLowerCase() === body.email.toLowerCase()))
          fail(409, 'CONFLICT', 'Пользователь с такой электронной почтой уже зарегистрирован', { email: body.email });

        const user = {
          id: nextId('user'), email: body.email.toLowerCase(), phone: body.phone,
          full_name: body.full_name.trim(), status: 'PENDING_VERIFICATION', created_at: now(),
        };
        state.users.push(user);

        const code = String(Math.floor(Math.random() * 1000000)).padStart(6, '0');
        state.codes.push({ id: nextId('code'), user_id: user.id, code, attempts: 0,
                           max_attempts: 3, expires_ms: Date.now() + 15 * 60000, confirmed: false });
        state.notifications.push({ id: nextId('notification'), user_id: user.id, channel: 'EMAIL',
          subject: 'Подтверждение регистрации',
          body: `Ваш код подтверждения: ${code}. Он действует 15 минут.`, created_at: now() });

        return { user_id: user.id, status: user.status, verification_code: code,
                 code_expires_at: new Date(Date.now() + 15 * 60000).toISOString() };
      }

      if ((m = path.match(/^\/api\/users\/(\d+)\/confirm$/)) && method === 'POST') {
        const userId = Number(m[1]);
        const user = findUser(userId);
        if (!user) fail(404, 'NOT_FOUND', 'Пользователь не найден', { user_id: userId });
        if (user.status === 'ACTIVE') fail(409, 'CONFLICT', 'Пользователь уже подтверждён', { user_id: userId });

        const record = [...state.codes].reverse().find((c) => c.user_id === userId && !c.confirmed);
        if (!record) fail(404, 'NOT_FOUND', 'Код подтверждения не выпускался или уже использован', { user_id: userId });
        if (record.expires_ms < Date.now())
          fail(422, 'BUSINESS_RULE_VIOLATED', 'Срок действия кода истёк, запросите новый', {});
        if (record.attempts >= record.max_attempts)
          fail(422, 'BUSINESS_RULE_VIOLATED', 'Превышено количество попыток ввода кода',
               { max_attempts: record.max_attempts });

        if (record.code !== String(body.code)) {
          record.attempts += 1;
          fail(400, 'VALIDATION_ERROR', 'Неверный код подтверждения',
               { attempts_left: Math.max(record.max_attempts - record.attempts, 0) });
        }

        record.confirmed = true;
        user.status = 'ACTIVE';
        state.notifications.push({ id: nextId('notification'), user_id: userId, channel: 'EMAIL',
          subject: 'Регистрация завершена',
          body: 'Ваш аккаунт активирован. Добро пожаловать в магазин!', created_at: now() });
        return publicUser(user);
      }

      if ((m = path.match(/^\/api\/users\/(\d+)\/notifications$/)) && method === 'GET') {
        return state.notifications.filter((n) => n.user_id === Number(m[1])).reverse();
      }

      if ((m = path.match(/^\/api\/users\/(\d+)$/)) && method === 'GET') {
        const user = findUser(m[1]);
        if (!user) fail(404, 'NOT_FOUND', 'Пользователь не найден', { user_id: Number(m[1]) });
        return publicUser(user);
      }

      fail(404, 'NOT_FOUND', `Ручка ${method} ${path} не найдена в user-service`, {});
    },

    // ============ product-service ============
    product: (method, path, body, query) => {
      let m;

      if (path === '/health') return { service: 'product-service', status: 'ok', database: 'ok' };

      if (method === 'GET' && path === '/api/categories') return state.categories;

      if (method === 'GET' && path === '/api/products') {
        let rows = state.products.filter((p) => p.is_active).map(catalogRow);
        if (query.category) rows = rows.filter((r) => r.category_code === query.category);
        if (query.only_available === 'true') rows = rows.filter((r) => r.in_stock);
        return rows;
      }

      // Цены списком — одним запросом вместо запроса на каждую позицию (задача #1)
      if (method === 'GET' && path === '/internal/products/prices') {
        const ids = String(query.ids || '').split(',').map((v) => Number(v.trim())).filter(Boolean);
        if (!ids.length) fail(400, 'VALIDATION_ERROR', 'Список товаров пуст', { field: 'ids' });

        const unique = [...new Set(ids)].sort((a, b) => a - b);
        const rows = unique.map((id) => findProduct(id));

        const missing = unique.filter((id, i) => !rows[i]);
        if (missing.length) fail(404, 'NOT_FOUND', 'Часть товаров не найдена', { product_ids: missing });

        const inactive = rows.filter((p) => !p.is_active).map((p) => p.id);
        if (inactive.length)
          fail(400, 'VALIDATION_ERROR', 'Часть товаров недоступна для заказа', { product_ids: inactive });

        return { items: rows.map((p) => ({ product_id: p.id, product_name: p.name,
                                           price: p.price, is_active: p.is_active })) };
      }

      if ((m = path.match(/^\/internal\/products\/(\d+)\/price$/)) && method === 'GET') {
        const product = findProduct(m[1]);
        if (!product) fail(404, 'NOT_FOUND', 'Товар не найден', { product_id: Number(m[1]) });
        if (!product.is_active)
          fail(400, 'VALIDATION_ERROR', 'Товар недоступен для заказа', { product_id: product.id });
        return { product_id: product.id, product_name: product.name,
                 price: product.price, is_active: product.is_active };
      }

      if ((m = path.match(/^\/api\/products\/(\d+)\/price$/)) && method === 'PATCH') {
        const product = findProduct(m[1]);
        if (!product) fail(404, 'NOT_FOUND', 'Товар не найден', { product_id: Number(m[1]) });

        const change = Math.abs(body.price - product.price) / product.price * 100;
        if (change > 50) {
          fail(400, 'VALIDATION_ERROR',
               'Цена меняется более чем на 50% — требуется подтверждение',
               { old_price: product.price, new_price: body.price, change_percent: Math.round(change * 10) / 10 });
        }

        const old = product.price;
        product.price = body.price;
        // Аналог ТРИГГЕРА trg_products_price_history: историю пишет «база», а не код
        state.priceHistory.unshift({ product_id: product.id, old_price: old, new_price: body.price,
                                     changed_at: new Date().toLocaleString('ru-RU') });
        return { product_id: product.id, old_price: old, new_price: body.price,
                 history: state.priceHistory.filter((h) => h.product_id === product.id) };
      }

      if ((m = path.match(/^\/api\/products\/(\d+)$/)) && method === 'GET') {
        const product = findProduct(m[1]);
        if (!product) fail(404, 'NOT_FOUND', 'Товар не найден', { product_id: Number(m[1]) });
        return catalogRow(product);
      }

      fail(404, 'NOT_FOUND', `Ручка ${method} ${path} не найдена в product-service`, {});
    },

    // ============ inventory-service ============
    inventory: (method, path, body) => {
      let m;

      if (path === '/health') return { service: 'inventory-service', status: 'ok', database: 'ok' };

      if (method === 'GET' && path === '/api/inventory') {
        return Object.keys(state.stock).map((id) => {
          const product = findProduct(id);
          return {
            product_id: Number(id), product_name: product ? product.name : null,
            sku: product ? product.sku : null,
            on_hand_qty: state.stock[id].on_hand, reserved_qty: state.stock[id].reserved,
            available_qty: availableQty(id),
            active_reservations: state.reservations.filter(
              (r) => r.product_id === Number(id) && r.status === 'ACTIVE').length,
          };
        });
      }

      if ((m = path.match(/^\/api\/inventory\/reservations\/(\d+)$/)) && method === 'GET') {
        return state.reservations.filter((r) => r.order_id === Number(m[1]));
      }

      if ((m = path.match(/^\/api\/inventory\/(\d+)\/movements$/)) && method === 'GET') {
        return state.movements.filter((v) => v.product_id === Number(m[1])).reverse();
      }

      if ((m = path.match(/^\/api\/inventory\/(\d+)$/)) && method === 'GET') {
        const id = Number(m[1]);
        const row = state.stock[id];
        if (!row) return { product_id: id, on_hand_qty: 0, reserved_qty: 0, available_qty: 0 };
        return { product_id: id, on_hand_qty: row.on_hand,
                 reserved_qty: row.reserved, available_qty: availableQty(id) };
      }

      // --- Учебные ручки: намеренно неправильная реализация ---
      // Те же самые, что и в настоящем inventory-service (routes/learning_routes.py).
      if (method === 'POST' && path === '/learning/reset-stock') {
        const id = body.product_id || 6;
        state.reservations = state.reservations.filter((r) => r.product_id !== id);
        state.stock[id] = { on_hand: body.on_hand_qty ?? 1, reserved: 0 };
        return { product_id: id, on_hand_qty: state.stock[id].on_hand, reserved_qty: 0,
                 message: 'Остаток возвращён в исходное состояние' };
      }

      if (method === 'POST' && path === '/learning/naive-reserve') {
        const id = body.product_id || 6;
        const row = state.stock[id];
        if (!row) fail(404, 'NOT_FOUND', 'Товар отсутствует на складе', { product_id: id });

        // ШАГ 1. Остаток прочитан БЕЗ блокировки в момент ОТПРАВКИ запроса
        // (см. request() ниже: значение снимается заранее, как это и происходит
        // в жизни — оба покупателя успевают прочитать до того, как кто-то записал).
        const seen = body.__seen_available;

        // ШАГ 2. Проверяем по УЖЕ УСТАРЕВШЕМУ числу.
        if (seen < body.qty) {
          return { result: 'REFUSED', saw_available: seen,
                   message: `Отказ: видели ${seen}, запрошено ${body.qty}` };
        }

        // ШАГ 3. Записываем.
        row.reserved += body.qty;

        // Ограничение таблицы «резерв не больше остатка» — последний рубеж.
        // В настоящей базе это CHECK, здесь воспроизводим его поведение.
        if (row.reserved > row.on_hand) {
          row.reserved -= body.qty;
          fail(500, 'INTERNAL_ERROR',
               'new row for relation "stock" violates check constraint "ck_stock_reserved_le_on_hand"',
               { hint: 'Техническая ошибка базы. Пользователь увидит «Внутренняя ошибка сервиса»' });
        }

        return { result: 'RESERVED', saw_available: seen,
                 on_hand_qty: row.on_hand, reserved_qty: row.reserved,
                 message: `Зарезервировано ${body.qty} шт. (видели доступно ${seen})` };
      }

      if (method === 'POST' && path === '/internal/inventory/reserve') {
        reserveStock(body.order_id, body.items, body.ttl_minutes || RESERVATION_TTL_MINUTES);
        return { order_id: body.order_id, status: 'RESERVED',
                 message: `Зарезервировано позиций: ${body.items.length}` };
      }

      if (method === 'POST' && path === '/internal/inventory/consume') {
        consumeReservation(body.order_id);
        return { order_id: body.order_id, status: 'CONSUMED', message: 'Товар списан со склада' };
      }

      if (method === 'POST' && path === '/internal/inventory/release') {
        releaseReservation(body.order_id, body.reason || 'RELEASED');
        return { order_id: body.order_id, status: 'RELEASED', message: 'Резерв снят' };
      }

      fail(404, 'NOT_FOUND', `Ручка ${method} ${path} не найдена в inventory-service`, {});
    },

    // ============ order-service ============
    order: (method, path, body, query, requestId) => {
      let m;

      if (path === '/health') return { service: 'order-service', status: 'ok', database: 'ok' };

      if (path === '/debug/trace' && method === 'GET') {
        const groups = {};
        state.trace.forEach((step) => {
          const g = groups[step.request_id] || (groups[step.request_id] = { steps: [], first: step });
          g.steps.push(step);
        });
        return {
          items: Object.keys(groups).reverse().slice(0, Number(query.limit) || 25).map((id) => {
            const steps = groups[id].steps;
            const incoming = steps.find((s) => s.direction === 'in');
            return {
              request_id: id, started_at_text: groups[id].first.created_at,
              steps: steps.length,
              http_method: incoming ? incoming.http_method : '',
              path: incoming ? incoming.path : '',
              total_ms: Math.max(...steps.map((s) => s.duration_ms)),
            };
          }),
        };
      }

      if ((m = path.match(/^\/debug\/trace\/(.+)$/)) && method === 'GET') {
        return { request_id: m[1], steps: state.trace.filter((s) => s.request_id === m[1]) };
      }

      if (method === 'GET' && path === '/api/orders/meta/status-model') return state.transitions;

      if (method === 'GET' && path === '/api/orders/meta/outbox') {
        return [...state.outbox].reverse().slice(0, Number(query.limit) || 30);
      }

      if (method === 'POST' && path === '/api/orders') {
        return createOrder(body, requestId);
      }

      if (method === 'GET' && path === '/api/orders') {
        let rows = [...state.orders].reverse();
        if (query.user_id) rows = rows.filter((o) => o.user_id === Number(query.user_id));
        return rows.slice(0, Number(query.limit) || 50).map(orderCard);
      }

      if ((m = path.match(/^\/api\/orders\/(\d+)\/pay$/)) && method === 'POST') {
        const order = findOrder(m[1]);
        if (!order) fail(404, 'NOT_FOUND', 'Заказ не найден', { order_id: Number(m[1]) });
        requireAlive('inventory-service');
        if (order.status !== 'RESERVED') {
          fail(422, 'BUSINESS_RULE_VIOLATED', 'Оплатить можно только заказ в статусе RESERVED',
               { order_id: order.id, current_status: order.status });
        }
        traceCall(requestId, 'order-service', 'inventory-service', 'POST', '/internal/inventory/consume', 200);
        consumeReservation(order.id);
        changeOrderStatus(order.id, 'PAID', 'Оплата получена', 'order-service');
        return orderCard(order);
      }

      if ((m = path.match(/^\/api\/orders\/(\d+)\/cancel$/)) && method === 'POST') {
        const order = findOrder(m[1]);
        if (!order) fail(404, 'NOT_FOUND', 'Заказ не найден', { order_id: Number(m[1]) });
        if (['CANCELLED', 'DELIVERED'].includes(order.status)) {
          fail(422, 'BUSINESS_RULE_VIOLATED', 'Заказ уже закрыт и не может быть отменён',
               { order_id: order.id, current_status: order.status });
        }
        traceCall(requestId, 'order-service', 'inventory-service', 'POST', '/internal/inventory/release', 200);
        releaseReservation(order.id, 'RELEASED');
        changeOrderStatus(order.id, 'CANCELLED', body.reason || 'Отменён покупателем', 'customer');
        return orderCard(order);
      }

      if ((m = path.match(/^\/api\/orders\/(\d+)\/status$/)) && method === 'PATCH') {
        const order = findOrder(m[1]);
        if (!order) fail(404, 'NOT_FOUND', 'Заказ не найден', { order_id: Number(m[1]) });
        changeOrderStatus(order.id, body.new_status, body.reason, 'manual');
        return orderCard(order);
      }

      if ((m = path.match(/^\/api\/orders\/(\d+)$/)) && method === 'GET') {
        const order = findOrder(m[1]);
        if (!order) fail(404, 'NOT_FOUND', 'Заказ не найден', { order_id: Number(m[1]) });
        return orderCard(order);
      }

      fail(404, 'NOT_FOUND', `Ручка ${method} ${path} не найдена в order-service`, {});
    },
  };

  const publicUser = (u) => ({ id: u.id, email: u.email, phone: u.phone,
                               full_name: u.full_name, status: u.status, created_at: u.created_at });

  // ---------------------------------------------------------------------------
  // СОЗДАНИЕ ЗАКАЗА — тот же порядок шагов, что в core/order_service.py
  // ---------------------------------------------------------------------------
  function createOrder(body, requestId) {
    const items = body.items || [];

    // Шаг 1. Дешёвые проверки, без обращения к соседям
    const problems = [];
    const ids = items.map((i) => i.product_id);
    const duplicates = [...new Set(ids.filter((id) => ids.filter((x) => x === id).length > 1))];
    if (duplicates.length)
      problems.push({ field: 'items', problem: `Товар не может встречаться в заказе дважды: ${duplicates}` });
    items.forEach((i) => {
      if (i.qty > MAX_QTY_PER_ITEM)
        problems.push({ field: `items.product_id=${i.product_id}`,
                        problem: `Не более ${MAX_QTY_PER_ITEM} шт. одного товара в заказе` });
    });
    if ((body.delivery_address || '').length < 5)
      fail(400, 'REQUEST_SCHEMA_INVALID', 'Тело запроса не соответствует схеме',
           { fields: [{ field: 'delivery_address', problem: 'String should have at least 5 characters' }] });
    if (problems.length)
      fail(400, 'VALIDATION_ERROR', 'Состав заказа не прошёл проверку', { fields: problems });

    // Шаг 2. Кто заказывает — вызов user-service
    requireAlive('user-service');
    const user = findUser(body.user_id);
    traceCall(requestId, 'order-service', 'user-service', 'GET', `/api/users/${body.user_id}`, user ? 200 : 404);
    if (!user) {
      fail(404, 'NOT_FOUND', 'Пользователь не найден',
           { user_id: body.user_id, upstream_service: 'user-service' });
    }
    if (user.status !== 'ACTIVE') {
      fail(422, 'BUSINESS_RULE_VIOLATED',
           user.status === 'BLOCKED'
             ? 'Пользователь заблокирован и не может оформлять заказы'
             : 'Подтвердите регистрацию, чтобы оформлять заказы',
           { user_id: user.id, status: user.status });
    }

    // Шаг 3. Цены — ОДИН вызов на весь заказ, а не по вызову на позицию.
    // Раньше здесь был цикл: заказ из десяти позиций порождал десять запросов
    // («проблема N+1»). Исправлено в задаче #1.
    requireAlive('product-service');
    const idsParam = items.map((i) => i.product_id).join(',');
    const missing = items.filter((i) => !findProduct(i.product_id)).map((i) => i.product_id);
    traceCall(requestId, 'order-service', 'product-service', 'GET',
              `/internal/products/prices?ids=${idsParam}`, missing.length ? 404 : 200);
    if (missing.length) {
      fail(404, 'NOT_FOUND', 'Часть товаров не найдена',
           { product_ids: missing, upstream_service: 'product-service' });
    }

    const enriched = [];
    let total = 0;
    for (const item of items) {
      const product = findProduct(item.product_id);
      total += product.price * item.qty;
      enriched.push({ product_id: product.id, product_name: product.name,
                      unit_price: product.price, qty: item.qty });
    }

    if (total > MAX_ORDER_AMOUNT) {
      fail(422, 'BUSINESS_RULE_VIOLATED',
           `Сумма заказа превышает лимит ${MAX_ORDER_AMOUNT} руб.`,
           { total_amount: total, limit: MAX_ORDER_AMOUNT });
    }

    // Шаг 4. Создаём заказ у себя
    const order = {
      id: nextId('order'), user_id: user.id, status: 'NEW', total_amount: total,
      delivery_address: body.delivery_address, comment: body.comment || null,
      created_at: now(), created_ms: Date.now(), paid_at: null, cancelled_reason: null,
    };
    state.orders.push(order);
    enriched.forEach((item) => state.orderItems.push({ id: nextId('item'), order_id: order.id, ...item }));

    // Шаг 5. Резерв на складе
    try {
      requireAlive('inventory-service');
      reserveStock(order.id, enriched.map((i) => ({ product_id: i.product_id, qty: i.qty })),
                   RESERVATION_TTL_MINUTES);
      traceCall(requestId, 'order-service', 'inventory-service', 'POST', '/internal/inventory/reserve', 200);
    } catch (error) {
      traceCall(requestId, 'order-service', 'inventory-service', 'POST',
                '/internal/inventory/reserve', error.status || 500);
      // КОМПЕНСАЦИЯ: заказ не должен остаться «висяком»
      changeOrderStatus(order.id, 'CANCELLED', 'Не удалось зарезервировать товар', 'order-service');
      throw error;
    }

    // Шаг 6. Смена статуса
    changeOrderStatus(order.id, 'RESERVED', 'Товар зарезервирован', 'order-service');
    return orderCard(order);
  }

  // ---------------------------------------------------------------------------
  // ВНЕШНИЙ ИНТЕРФЕЙС: тот же вызов, что и у настоящего fetch
  // ---------------------------------------------------------------------------
  function request(service, method, fullPath, body) {
    const [rawPath, rawQuery] = fullPath.split('?');
    const query = {};
    new URLSearchParams(rawQuery || '').forEach((value, key) => { query[key] = value; });

    const requestId = randomId();
    const serviceName = { user: 'user-service', product: 'product-service',
                          inventory: 'inventory-service', order: 'order-service' }[service];

    // Учебная гонка: «наивная» ручка читает остаток В МОМЕНТ ОТПРАВКИ запроса.
    // Поэтому два одновременных вызова видят одно и то же число — ровно как
    // два покупателя, нажавших «Купить» в одну секунду.
    if (rawPath === '/learning/naive-reserve' && body) {
      body.__seen_available = availableQty(body.product_id || 6);
    }

    return new Promise((resolve) => {
      // Небольшая задержка, чтобы интерфейс вёл себя как с настоящей сетью
      setTimeout(() => {
        let status = 200;
        let data;

        // Сервис «выключен» — он не отвечает вообще, даже на /health.
        // Именно поэтому индикатор в шапке витрины станет красным.
        if (state.down.has(serviceName)) {
          resolve({
            status: 503,
            data: { error: { code: 'SERVICE_UNAVAILABLE',
                             message: `Сервис «${serviceName}» выключен`,
                             details: { hint: 'Включите его в уроке «Межсервисное взаимодействие»' },
                             request_id: requestId } },
            requestId,
          });
          return;
        }

        try {
          data = ROUTES[service](method, rawPath, body || {}, query, requestId);
          if (method === 'POST' && rawPath === '/api/orders') status = 201;
          if (method === 'POST' && rawPath === '/api/users/register') status = 201;
        } catch (error) {
          if (!error.__apiError) {
            status = 500;
            data = { error: { code: 'INTERNAL_ERROR', message: String(error.message || error),
                              details: {}, request_id: requestId } };
          } else {
            status = error.status;
            data = { error: { code: error.code, message: error.message,
                              details: error.details, request_id: requestId } };
          }
        }

        // Записываем «входящий» шаг — так же, как это делает middleware
        const traced = !rawPath.startsWith('/debug') && !rawPath.startsWith('/health');
        if (traced) {
          const steps = state.trace.filter((s) => s.request_id === requestId);
          const own = { id: nextId('trace'), request_id: requestId, direction: 'in',
                        source_service: 'frontend', target_service: serviceName,
                        http_method: method, path: rawPath, status_code: status,
                        duration_ms: ms(20, 60) + steps.reduce((sum, s) => sum + s.duration_ms, 0) / 2,
                        note: null, created_at: new Date().toTimeString().slice(0, 8) };
          own.duration_ms = Math.round(own.duration_ms);
          // Ставим шаг первым в группе, чтобы трассировка читалась сверху вниз
          const index = state.trace.findIndex((s) => s.request_id === requestId);
          if (index === -1) state.trace.push(own); else state.trace.splice(index, 0, own);
        }

        resolve({ status, data, requestId });
      }, 60 + Math.random() * 120);
    });
  }

  /** Учебное управление: «выключить» и «включить» сервис. */
  function setServiceDown(service, isDown) {
    if (isDown) state.down.add(service); else state.down.delete(service);
  }

  const isServiceDown = (service) => state.down.has(service);

  return { request, state, setServiceDown, isServiceDown };
})();
