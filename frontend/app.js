/* =============================================================================
 * ЛОГИКА ВИТРИНЫ
 * =============================================================================
 * Специально написано на обычном JavaScript, без React и сборщиков, чтобы файл
 * можно было прочитать сверху вниз и показать ученикам, что происходит.
 *
 * ГЛАВНОЕ, ЧТО СТОИТ ЗДЕСЬ ЗАМЕТИТЬ:
 * фронтенд ходит В РАЗНЫЕ СЕРВИСЫ на разные порты. Каталог — на :8002,
 * заказы — на :8004. Это отлично видно в DevTools → Network.
 * ========================================================================== */

const SERVICES = {
  user:      'http://localhost:8001',
  product:   'http://localhost:8002',
  inventory: 'http://localhost:8003',
  order:     'http://localhost:8004',
};

const SERVICE_INFO = [
  { key: 'user', name: 'user-service', port: 8001, schema: 'user_svc',
    what: 'Регистрация, подтверждение, профиль, уведомления',
    jobs: 'verification_cleanup_job — чистит просроченные коды' },
  { key: 'product', name: 'product-service', port: 8002, schema: 'product_svc',
    what: 'Каталог, категории, цены, история цен',
    jobs: 'нет фоновых задач' },
  { key: 'inventory', name: 'inventory-service', port: 8003, schema: 'inventory_svc',
    what: 'Остатки, резервы, движения товара',
    jobs: 'reservation_expiry_job — снимает протухшие резервы' },
  { key: 'order', name: 'order-service', port: 8004, schema: 'order_svc',
    what: 'Заказы, статусы, оркестрация всех остальных сервисов',
    jobs: 'order_cleanup_job — отменяет неоплаченные; outbox_dispatch_job — рассылает события' },
];

let cart = [];             // корзина живёт только в памяти браузера
let lastRequestId = null;  // идентификатор последнего запроса — для трассировки

/* --------------------------------------------------------------------------
 * Обёртка над fetch: один вызов API.
 * Здесь же показано, как читать заголовок X-Request-Id из ответа.
 * ------------------------------------------------------------------------ */
async function api(service, path, options = {}) {
  const url = SERVICES[service] + path;
  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });

  // Сервис возвращает сквозной идентификатор запроса в заголовке ответа.
  // Именно его вводят в панели «Трассировка», чтобы увидеть весь путь.
  const requestId = response.headers.get('X-Request-Id');
  if (requestId) lastRequestId = requestId;

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    // Все сервисы возвращают ошибку в одном формате — см. libs/common/errors.py
    const err = (data && data.error) || {};
    throw {
      status: response.status,
      code: err.code || 'UNKNOWN',
      message: err.message || 'Неизвестная ошибка',
      details: err.details || {},
      requestId: err.request_id || requestId,
    };
  }
  return data;
}

function showError(container, error) {
  const details = Object.keys(error.details || {}).length
    ? `<pre style="margin:6px 0 0;font-size:12px;white-space:pre-wrap">${JSON.stringify(error.details, null, 2)}</pre>`
    : '';
  container.innerHTML = `
    <div class="error-box">
      <div><b>HTTP ${error.status}</b> · <span class="error-code">${error.code}</span></div>
      <div style="margin-top:4px">${error.message}</div>
      ${details}
      <div class="muted" style="margin-top:6px">request_id: <code>${error.requestId || '—'}</code></div>
    </div>`;
}

const money = (value) => Number(value).toLocaleString('ru-RU', { minimumFractionDigits: 2 }) + ' ₽';
const el = (id) => document.getElementById(id);

/* --------------------------------------------------------------------------
 * Вкладки
 * ------------------------------------------------------------------------ */
document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
    document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
    tab.classList.add('active');
    el('tab-' + tab.dataset.tab).classList.add('active');

    if (tab.dataset.tab === 'orders') loadOrders();
    if (tab.dataset.tab === 'stock') loadStock();
    if (tab.dataset.tab === 'trace') loadTrace();
  });
});

/* --------------------------------------------------------------------------
 * Состояние сервисов (ручка /health каждого сервиса)
 * ------------------------------------------------------------------------ */
async function checkHealth() {
  const panel = el('health-panel');
  const results = await Promise.all(SERVICE_INFO.map(async (svc) => {
    try {
      const data = await api(svc.key, '/health');
      return `<span class="health-item up">● ${svc.name}:${svc.port}${data.status === 'ok' ? '' : ' (без БД)'}</span>`;
    } catch {
      return `<span class="health-item down">● ${svc.name}:${svc.port} не отвечает</span>`;
    }
  }));
  panel.innerHTML = results.join('');
}

/* --------------------------------------------------------------------------
 * КАТАЛОГ
 * ------------------------------------------------------------------------ */
async function loadCategories() {
  const categories = await api('product', '/api/categories');
  el('category-filter').innerHTML =
    '<option value="">Все категории</option>' +
    categories.map((c) => `<option value="${c.code}">${c.name}</option>`).join('');
}

async function loadCatalog() {
  const container = el('catalog');
  container.innerHTML = '<p class="muted">Загружаем…</p>';

  const params = new URLSearchParams();
  if (el('category-filter').value) params.set('category', el('category-filter').value);
  if (el('only-available').checked) params.set('only_available', 'true');

  try {
    const products = await api('product', '/api/products?' + params.toString());
    container.innerHTML = products.map((p) => `
      <div class="card">
        <div class="chip">${p.category_name}</div>
        <div class="product-name" style="margin-top:8px">${p.product_name}</div>
        <div class="product-sku">Артикул: ${p.sku}</div>
        <div class="product-desc">${p.description}</div>
        <div class="price">${money(p.price)}</div>
        <div class="stock-line ${p.in_stock ? 'in-stock' : 'no-stock'}">
          ${p.in_stock ? 'В наличии: ' + p.available_qty + ' шт.' : 'Нет в наличии'}
        </div>
        <button class="btn ${p.in_stock ? 'primary' : ''}" ${p.in_stock ? '' : 'disabled'}
                onclick="addToCart(${p.product_id}, '${p.product_name.replace(/'/g, "\\'")}', ${p.price})">
          В корзину
        </button>
      </div>`).join('');
  } catch (error) {
    showError(container, error);
  }
}

/* --------------------------------------------------------------------------
 * КОРЗИНА
 * ------------------------------------------------------------------------ */
function addToCart(productId, name, price) {
  const existing = cart.find((i) => i.product_id === productId);
  if (existing) existing.qty += 1;
  else cart.push({ product_id: productId, name, price, qty: 1 });
  renderCart();
}

function changeQty(productId, delta) {
  const item = cart.find((i) => i.product_id === productId);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) cart = cart.filter((i) => i.product_id !== productId);
  renderCart();
}

function renderCart() {
  const container = el('cart-items');
  if (!cart.length) {
    container.innerHTML = '<p class="muted">Корзина пуста — добавьте товары в каталоге.</p>';
    el('cart-total').textContent = '';
    return;
  }
  container.innerHTML = cart.map((i) => `
    <div class="cart-line">
      <div>${i.name}<div class="muted" style="font-size:12px">${money(i.price)} × ${i.qty}</div></div>
      <div style="display:flex;gap:6px;align-items:center">
        <button class="btn small" onclick="changeQty(${i.product_id}, -1)">−</button>
        <b>${i.qty}</b>
        <button class="btn small" onclick="changeQty(${i.product_id}, 1)">+</button>
      </div>
    </div>`).join('');
  const total = cart.reduce((sum, i) => sum + i.price * i.qty, 0);
  el('cart-total').textContent = 'Итого: ' + money(total);
}

/* --------------------------------------------------------------------------
 * ПОЛЬЗОВАТЕЛИ
 * ------------------------------------------------------------------------ */
async function loadUsers() {
  try {
    const users = await api('user', '/api/users');
    el('user-select').innerHTML = users.map((u) =>
      `<option value="${u.id}">${u.full_name} — ${u.email} (${u.status})</option>`).join('');
  } catch (error) {
    el('user-select').innerHTML = '<option>сервис пользователей недоступен</option>';
  }
}

el('register-user').addEventListener('click', async () => {
  const box = el('register-result');
  box.innerHTML = '';
  try {
    // Шаг 1: регистрация. Сервис вернёт код подтверждения
    // (в настоящей системе он ушёл бы на почту).
    const created = await api('user', '/api/users/register', {
      method: 'POST',
      body: JSON.stringify({
        email: el('reg-email').value,
        phone: el('reg-phone').value,
        full_name: el('reg-name').value,
        password: el('reg-password').value,
      }),
    });

    // Шаг 2: сразу подтверждаем — чтобы пользователь мог оформлять заказы.
    await api('user', `/api/users/${created.user_id}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ code: created.verification_code }),
    });

    box.innerHTML = `<div class="result-ok">Пользователь создан (id=${created.user_id})
      и подтверждён кодом <code>${created.verification_code}</code></div>`;
    loadUsers();
  } catch (error) {
    showError(box, error);
  }
});

/* --------------------------------------------------------------------------
 * СОЗДАНИЕ ЗАКАЗА — главный сценарий проекта
 * ------------------------------------------------------------------------ */
el('create-order').addEventListener('click', async () => {
  if (!cart.length) { alert('Корзина пуста'); return; }

  const card = el('create-order').parentElement;
  const old = card.querySelector('.error-box, .result-ok');
  if (old) old.remove();

  try {
    const order = await api('order', '/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        user_id: Number(el('user-select').value),
        items: cart.map((i) => ({ product_id: i.product_id, qty: i.qty })),
        delivery_address: el('delivery-address').value,
        comment: el('order-comment').value || null,
      }),
    });

    cart = [];
    renderCart();

    const message = document.createElement('div');
    message.className = 'result-ok';
    message.innerHTML = `Заказ №${order.id} создан, статус <b>${order.status}</b>,
      сумма ${money(order.total_amount)}.<br>
      request_id: <code>${lastRequestId}</code> — посмотрите его во вкладке «Трассировка».`;
    card.appendChild(message);
  } catch (error) {
    const box = document.createElement('div');
    card.appendChild(box);
    showError(box, error);
  }
});

/* --------------------------------------------------------------------------
 * ЗАКАЗЫ
 * ------------------------------------------------------------------------ */
async function loadOrders() {
  const container = el('orders');
  container.innerHTML = '<p class="muted">Загружаем…</p>';
  try {
    const orders = await api('order', '/api/orders?limit=30');
    if (!orders.length) { container.innerHTML = '<p class="muted">Заказов пока нет.</p>'; return; }

    container.innerHTML = orders.map((o) => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
          <div>
            <b>Заказ №${o.id}</b>
            <span class="status status-${o.status}">${o.status}</span>
            <span class="muted" style="font-size:12.5px">· покупатель ${o.user_id}
              · ${new Date(o.created_at).toLocaleString('ru-RU')}</span>
          </div>
          <div style="display:flex;gap:6px">
            ${o.status === 'RESERVED' ? `<button class="btn small primary" onclick="payOrder(${o.id})">Оплатить</button>` : ''}
            ${['CANCELLED','DELIVERED'].includes(o.status) ? '' : `<button class="btn small danger" onclick="cancelOrder(${o.id})">Отменить</button>`}
            ${o.status === 'PAID' ? `<button class="btn small" onclick="advance(${o.id}, 'SHIPPED')">Отправить</button>` : ''}
            ${o.status === 'SHIPPED' ? `<button class="btn small" onclick="advance(${o.id}, 'DELIVERED')">Вручить</button>` : ''}
            <button class="btn small" onclick="showOrderCard(${o.id})">Подробно</button>
          </div>
        </div>
        <div class="muted" style="font-size:13px;margin-top:6px">${o.delivery_address}</div>
        <table style="margin-top:10px">
          <tr><th>Товар</th><th class="num">Цена</th><th class="num">Кол-во</th><th class="num">Сумма</th></tr>
          ${o.items.map((i) => `<tr>
            <td>${i.product_name}</td>
            <td class="num">${money(i.unit_price)}</td>
            <td class="num">${i.qty}</td>
            <td class="num">${money(i.line_total)}</td></tr>`).join('')}
          <tr><td colspan="3"><b>Итого</b></td><td class="num"><b>${money(o.total_amount)}</b></td></tr>
        </table>
        <div id="order-detail-${o.id}"></div>
      </div>`).join('');
  } catch (error) {
    showError(container, error);
  }
}

async function payOrder(orderId) {
  const box = el('order-detail-' + orderId);
  try { await api('order', `/api/orders/${orderId}/pay`, { method: 'POST' }); loadOrders(); }
  catch (error) { showError(box, error); }
}

async function cancelOrder(orderId) {
  const box = el('order-detail-' + orderId);
  try {
    await api('order', `/api/orders/${orderId}/cancel`, {
      method: 'POST', body: JSON.stringify({ reason: 'Отменён покупателем' }),
    });
    loadOrders();
  } catch (error) { showError(box, error); }
}

async function advance(orderId, newStatus) {
  const box = el('order-detail-' + orderId);
  try {
    await api('order', `/api/orders/${orderId}/status`, {
      method: 'PATCH', body: JSON.stringify({ new_status: newStatus, reason: 'Смена статуса вручную' }),
    });
    loadOrders();
  } catch (error) { showError(box, error); }
}

async function showOrderCard(orderId) {
  const box = el('order-detail-' + orderId);
  try {
    const order = await api('order', `/api/orders/${orderId}`);
    const reservations = await api('inventory', `/api/inventory/reservations/${orderId}`);
    box.innerHTML = `
      <div style="margin-top:12px">
        <b style="font-size:13px">История статусов</b>
        <table style="margin-top:6px">
          <tr><th>Из</th><th>В</th><th>Причина</th><th>Когда</th></tr>
          ${order.status_history.map((h) => `<tr>
            <td>${h.from_status || '—'}</td><td><span class="status status-${h.to_status}">${h.to_status}</span></td>
            <td>${h.reason || ''}</td><td>${h.changed_at}</td></tr>`).join('')}
        </table>
        <b style="font-size:13px;display:block;margin-top:12px">Резервы на складе</b>
        <table style="margin-top:6px">
          <tr><th>Товар</th><th class="num">Кол-во</th><th>Статус</th><th>Держим до</th></tr>
          ${reservations.map((r) => `<tr>
            <td>${r.product_id}</td><td class="num">${r.qty}</td>
            <td>${r.status}</td><td>${r.expires_at}</td></tr>`).join('')}
        </table>
      </div>`;
  } catch (error) { showError(box, error); }
}

el('show-status-model').addEventListener('click', async () => {
  const box = el('orders-extra');
  try {
    const transitions = await api('order', '/api/orders/meta/status-model');
    box.innerHTML = `
      <div class="card">
        <h3>Статусная модель заказа</h3>
        <p class="hint">Справочник <code>order_svc.order_status_transitions</code>.
        Процедура <code>sp_change_order_status</code> сверяется с ним при каждой смене статуса.</p>
        <table>
          <tr><th>Из статуса</th><th>В статус</th><th>Когда происходит</th></tr>
          ${transitions.map((t) => `<tr>
            <td><span class="status status-${t.from_status}">${t.from_status}</span></td>
            <td><span class="status status-${t.to_status}">${t.to_status}</span></td>
            <td>${t.description}</td></tr>`).join('')}
        </table>
      </div>`;
  } catch (error) { showError(box, error); }
});

el('show-outbox').addEventListener('click', async () => {
  const box = el('orders-extra');
  try {
    const messages = await api('order', '/api/orders/meta/outbox');
    box.innerHTML = `
      <div class="card">
        <h3>Очередь исходящих событий (outbox)</h3>
        <p class="hint">События кладёт процедура смены статуса, а забирает джоба
        <code>outbox_dispatch_job</code> раз в 5 секунд и отправляет в user-service.
        Статус NEW живёт недолго — обновите через пару секунд и увидите SENT.</p>
        <table>
          <tr><th>#</th><th>Событие</th><th>Статус</th><th class="num">Попыток</th><th>Создано</th><th>Тело</th></tr>
          ${messages.map((m) => `<tr>
            <td>${m.id}</td><td>${m.event_type}</td>
            <td>${m.status}</td><td class="num">${m.attempts}</td><td>${m.created_at}</td>
            <td><code style="font-size:11px">${JSON.stringify(m.payload)}</code></td></tr>`).join('')}
        </table>
      </div>`;
  } catch (error) { showError(box, error); }
});

/* --------------------------------------------------------------------------
 * СКЛАД
 * ------------------------------------------------------------------------ */
async function loadStock() {
  const container = el('stock');
  try {
    const rows = await api('inventory', '/api/inventory');
    container.innerHTML = `
      <table>
        <tr><th>#</th><th>Товар</th><th>Артикул</th>
            <th class="num">На складе</th><th class="num">В резерве</th>
            <th class="num">Доступно</th><th class="num">Активных резервов</th></tr>
        ${rows.map((r) => `<tr>
          <td>${r.product_id}</td><td>${r.product_name || '—'}</td><td>${r.sku || '—'}</td>
          <td class="num">${r.on_hand_qty}</td>
          <td class="num">${r.reserved_qty}</td>
          <td class="num"><b class="${r.available_qty > 0 ? 'in-stock' : 'no-stock'}">${r.available_qty}</b></td>
          <td class="num">${r.active_reservations}</td></tr>`).join('')}
      </table>`;
  } catch (error) { showError(container, error); }
}

/* --------------------------------------------------------------------------
 * ТРАССИРОВКА
 * ------------------------------------------------------------------------ */
async function loadTrace() {
  const container = el('trace');
  try {
    const data = await api('order', '/debug/trace?limit=25');
    if (!data.items.length) { container.innerHTML = '<p class="muted">Запросов пока не было.</p>'; return; }

    container.innerHTML = data.items.map((item) => `
      <div class="trace-row" onclick="toggleTrace('${item.request_id}', this)">
        <div class="trace-head">
          <span class="trace-id">${item.request_id}</span>
          <span><b>${item.http_method || ''}</b> ${item.path || ''}</span>
          <span class="muted">${item.started_at_text}</span>
          <span class="muted">шагов: ${item.steps}</span>
          <span class="muted">${item.total_ms} мс</span>
        </div>
        <div class="trace-steps" style="display:none"></div>
      </div>`).join('');
  } catch (error) { showError(container, error); }
}

async function toggleTrace(requestId, row) {
  const box = row.querySelector('.trace-steps');
  if (box.style.display === 'block') { box.style.display = 'none'; return; }

  const data = await api('order', `/debug/trace/${requestId}`);
  box.innerHTML = data.steps.map((s) => {
    const codeClass = s.status_code && s.status_code < 400 ? 'code-ok' : 'code-err';
    const arrow = s.direction === 'in' ? '►' : '  └►';
    return `<div class="step">
      <span class="dir">${arrow}</span>
      <span class="svc">${s.source_service} <span class="arrow">→</span> <b>${s.target_service}</b></span>
      <span style="min-width:340px">${s.http_method} ${s.path}</span>
      <span class="${codeClass}" style="min-width:44px">${s.status_code ?? 'нет ответа'}</span>
      <span class="muted">${s.duration_ms} мс</span>
      <span class="muted">${s.note || ''}</span>
    </div>`;
  }).join('');
  box.style.display = 'block';
}

/* --------------------------------------------------------------------------
 * КАРТА СИСТЕМЫ
 * ------------------------------------------------------------------------ */
function renderServiceCards() {
  el('service-cards').innerHTML = SERVICE_INFO.map((s) => `
    <div class="card">
      <div class="product-name">${s.name}</div>
      <div class="product-sku">порт ${s.port} · схема БД <code>${s.schema}</code></div>
      <div class="product-desc">${s.what}</div>
      <div style="font-size:12.5px;color:#6b7280;margin:8px 0">Фоновые задачи: ${s.jobs}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">
        <a class="btn small" href="${SERVICES[s.key]}/docs" target="_blank">Swagger</a>
        <a class="btn small" href="${SERVICES[s.key]}/health" target="_blank">/health</a>
        <a class="btn small" href="${SERVICES[s.key]}/debug/db/objects" target="_blank">Объекты БД</a>
      </div>
    </div>`).join('');
}

/* --------------------------------------------------------------------------
 * Кнопки и первый запуск
 * ------------------------------------------------------------------------ */
el('reload-catalog').addEventListener('click', loadCatalog);
el('category-filter').addEventListener('change', loadCatalog);
el('only-available').addEventListener('change', loadCatalog);
el('reload-orders').addEventListener('click', loadOrders);
el('reload-stock').addEventListener('click', loadStock);
el('reload-trace').addEventListener('click', loadTrace);

checkHealth();
setInterval(checkHealth, 15000);
loadCategories().then(loadCatalog).catch(() => {});
loadUsers();
renderServiceCards();
renderCart();
