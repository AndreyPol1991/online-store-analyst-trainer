/* =============================================================================
 * ЛОГИКА ВИТРИНЫ
 * =============================================================================
 * Написано на обычном JavaScript, без React и сборщиков, чтобы файл можно было
 * прочитать сверху вниз и показать ученикам, что именно происходит.
 *
 * ГЛАВНОЕ, ЧТО СТОИТ ЗАМЕТИТЬ:
 * фронтенд ходит В РАЗНЫЕ СЕРВИСЫ на разные порты. Каталог — на :8002,
 * заказы — на :8004. Это отлично видно в DevTools → Network.
 *
 * ДВА РЕЖИМА РАБОТЫ:
 *   «живой»  — есть запущенные сервисы, запросы уходят по сети (обычный запуск);
 *   «демо»   — сервисов нет (например, страница открыта на GitHub Pages),
 *              их поведение эмулирует mock-backend.js прямо в браузере.
 *              Запросы при этом идут через Service Worker (sw.js) на адреса
 *              ./__api/<сервис>/<путь> — и тоже видны в DevTools → Network.
 * Режим определяется автоматически при старте.
 * ========================================================================== */

const SERVICES = {
  user: 'http://localhost:8001',
  product: 'http://localhost:8002',
  inventory: 'http://localhost:8003',
  order: 'http://localhost:8004',
};

const SERVICE_INFO = [
  { key: 'user', name: 'user-service', port: 8001, schema: 'user_svc', icon: '👤',
    what: 'Регистрация, подтверждение кодом, профиль, уведомления',
    jobs: 'verification_cleanup_job — чистит просроченные коды' },
  { key: 'product', name: 'product-service', port: 8002, schema: 'product_svc', icon: '🏷️',
    what: 'Каталог, категории, цены и история их изменения',
    jobs: 'нет фоновых задач' },
  { key: 'inventory', name: 'inventory-service', port: 8003, schema: 'inventory_svc', icon: '📦',
    what: 'Остатки, резервы, движения товара',
    jobs: 'reservation_expiry_job — снимает протухшие резервы' },
  { key: 'order', name: 'order-service', port: 8004, schema: 'order_svc', icon: '🧾',
    what: 'Заказы, статусы, оркестрация остальных сервисов', orchestrator: true,
    jobs: 'order_cleanup_job — отменяет неоплаченные; outbox_dispatch_job — рассылает события' },
];

// Картинок товаров у нас нет, поэтому карточку «держит» эмодзи по категории.
const CATEGORY_ICON = { electronics: '🎧', home: '🏠', sport: '🏋️' };

let BACKEND_MODE = 'live';   // 'live' или 'demo'
let cart = [];               // корзина живёт только в памяти браузера
let lastRequestId = null;    // идентификатор последнего запроса — для трассировки
let DEMO_SW = false;         // в демо-режиме запросы идут через sw.js и видны в Network
let catalogCache = [];       // последняя загруженная витрина

const el = (id) => document.getElementById(id);
const money = (value) =>
  Number(value).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₽';

/** Экранирование текста: защищает разметку от кавычек и угловых скобок в данных. */
const esc = (value) => String(value ?? '').replace(/[&<>"']/g,
  (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

/* --------------------------------------------------------------------------
 * ОДИН ВЫЗОВ API
 *
 * Здесь же видно, как читать заголовок X-Request-Id из ответа: именно он
 * связывает воедино записи в логах всех четырёх сервисов.
 * ------------------------------------------------------------------------ */
async function api(service, path, options = {}) {
  // Демо-режим с Service Worker (sw.js): идём настоящим fetch на ./__api/<сервис>/<путь>,
  // ответ собирает эмуляция — зато запрос виден в DevTools → Network, как с живым бэкендом.
  const url = BACKEND_MODE === 'demo' && DEMO_SW ? `__api/${service}${path}` : SERVICES[service] + path;
  if (BACKEND_MODE === 'demo' && !DEMO_SW) {
    const body = options.body ? JSON.parse(options.body) : null;
    const result = await MockBackend.request(service, options.method || 'GET', path, body);
    lastRequestId = result.requestId;
    if (result.status >= 400) {
      const error = (result.data && result.data.error) || {};
      throw { status: result.status, code: error.code || 'UNKNOWN',
              message: error.message || 'Неизвестная ошибка',
              details: error.details || {}, requestId: result.requestId };
    }
    return result.data;
  }

  const response = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });

  const requestId = response.headers.get('X-Request-Id');
  if (requestId) lastRequestId = requestId;

  const text = await response.text();
  const data = text ? JSON.parse(text) : null;

  if (!response.ok) {
    // Все сервисы возвращают ошибку в одном формате — см. libs/common/errors.py
    const error = (data && data.error) || {};
    throw {
      status: response.status,
      code: error.code || 'UNKNOWN',
      message: error.message || 'Неизвестная ошибка',
      details: error.details || {},
      requestId: error.request_id || requestId,
    };
  }
  return data;
}

/* --------------------------------------------------------------------------
 * Общие элементы интерфейса
 * ------------------------------------------------------------------------ */
function toast(title, text = '', kind = '') {
  const node = document.createElement('div');
  node.className = 'toast ' + kind;
  node.innerHTML = `
    <span class="toast-icon">${kind === 'err' ? '⚠️' : kind === 'ok' ? '✅' : 'ℹ️'}</span>
    <div>
      <div class="toast-title">${esc(title)}</div>
      ${text ? `<div class="toast-text">${esc(text)}</div>` : ''}
    </div>`;
  el('toasts').appendChild(node);
  setTimeout(() => {
    node.classList.add('leaving');
    setTimeout(() => node.remove(), 220);
  }, 3200);
}

function showError(container, error) {
  const details = Object.keys(error.details || {}).length
    ? `<pre>${esc(JSON.stringify(error.details, null, 2))}</pre>` : '';
  container.innerHTML = `
    <div class="error-box">
      <div class="error-head">
        <span class="error-status">HTTP ${error.status}</span>
        <span class="error-code">${esc(error.code)}</span>
      </div>
      <div>${esc(error.message)}</div>
      ${details}
      <div class="muted" style="margin-top:8px;font-size:11.5px">request_id: <code>${esc(error.requestId || '—')}</code></div>
    </div>`;
}

const skeletonCards = (count = 6) =>
  Array.from({ length: count }, () => '<div class="skeleton-card"></div>').join('');

const skeletonRows = (count = 4) =>
  Array.from({ length: count }, () => '<div class="skeleton-row"></div>').join('');

const emptyState = (icon, title, text) => `
  <div class="empty">
    <div class="empty-icon">${icon}</div>
    <div class="empty-title">${esc(title)}</div>
    <p>${text}</p>
  </div>`;

/* --------------------------------------------------------------------------
 * Тема
 * ------------------------------------------------------------------------ */
function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  el('theme-toggle').textContent = theme === 'dark' ? '☀️' : '🌙';
  localStorage.setItem('store-theme', theme);
}

el('theme-toggle').addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
});

// Системную тему спрашиваем осторожно: matchMedia есть не везде
// (например, в тестовых окружениях), а падать из-за оформления нельзя.
const prefersDark = typeof matchMedia === 'function'
  && matchMedia('(prefers-color-scheme: dark)').matches;

applyTheme(localStorage.getItem('store-theme') || (prefersDark ? 'dark' : 'light'));

/* --------------------------------------------------------------------------
 * Вкладки
 * ------------------------------------------------------------------------ */
el('tabs').addEventListener('click', (event) => {
  const tab = event.target.closest('.tab');
  if (!tab) return;

  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  document.querySelectorAll('.panel').forEach((p) => p.classList.remove('active'));
  tab.classList.add('active');
  el('tab-' + tab.dataset.tab).classList.add('active');

  if (tab.dataset.tab === 'orders') loadOrders();
  if (tab.dataset.tab === 'stock') loadStock();
  if (tab.dataset.tab === 'trace') loadTrace();
});

function openTab(name) {
  const tab = document.querySelector(`.tab[data-tab="${name}"]`);
  if (tab) tab.click();
}

/* --------------------------------------------------------------------------
 * Состояние сервисов (ручка /health каждого сервиса)
 * ------------------------------------------------------------------------ */
async function checkHealth() {
  const results = await Promise.all(SERVICE_INFO.map(async (service) => {
    try {
      const data = await api(service.key, '/health');
      const suffix = data.status === 'ok' ? '' : ' · без БД';
      return `<span class="health-item up">${service.name}:${service.port}${suffix}</span>`;
    } catch {
      return `<span class="health-item down">${service.name}:${service.port} не отвечает</span>`;
    }
  }));
  el('health-panel').innerHTML = results.join('');
}

/* --------------------------------------------------------------------------
 * КАТАЛОГ
 * ------------------------------------------------------------------------ */
async function loadCategories() {
  try {
    const categories = await api('product', '/api/categories');
    el('category-filter').innerHTML =
      '<option value="">Все категории</option>' +
      categories.map((c) => `<option value="${esc(c.code)}">${esc(c.name)}</option>`).join('');
  } catch { /* ошибку покажет загрузка каталога */ }
}

function productCard(product) {
  const inCart = cart.find((i) => i.product_id === product.product_id);
  const icon = CATEGORY_ICON[product.category_code] || '📦';

  const stockClass = !product.in_stock ? 'no-stock'
    : product.available_qty <= 3 ? 'low-stock' : 'in-stock';
  const stockText = !product.in_stock ? 'Нет в наличии'
    : product.available_qty <= 3 ? `Осталось ${product.available_qty} шт.`
    : `В наличии ${product.available_qty} шт.`;

  // ОДНА главная кнопка на карточке. Когда товар уже в корзине,
  // кнопка превращается в счётчик — это шаблон quick-add.
  const action = !product.in_stock
    ? '<button class="btn wide" disabled>Нет в наличии</button>'
    : inCart
      ? `<div class="stepper">
           <button data-action="dec" data-id="${product.product_id}" aria-label="Уменьшить">−</button>
           <span class="qty">${inCart.qty} шт. · ${money(inCart.qty * product.price)}</span>
           <button data-action="inc" data-id="${product.product_id}" aria-label="Увеличить">+</button>
         </div>`
      : `<button class="btn primary wide" data-action="add" data-id="${product.product_id}">
           В корзину
         </button>`;

  // Картинка приходит из базы полем image_url — там хранится только ПУТЬ.
  // Если файла нет, onerror прячет изображение и остаётся эмодзи-заглушка.
  const cover = product.image_url
    ? `<img src="${esc(product.image_url)}" alt="${esc(product.product_name)}"
            loading="lazy" onerror="this.remove()">`
    : '';

  return `
    <article class="product ${product.in_stock ? '' : 'is-out'}">
      <div class="product-cover">
        <span class="fallback-icon">${icon}</span>
        ${cover}
        <span class="chip">${esc(product.category_name)}</span>
      </div>
      <div class="product-body">
        <div class="product-name">${esc(product.product_name)}</div>
        <div class="product-sku">${esc(product.sku)}</div>
        <div class="product-desc">${esc(product.description)}</div>
        <div class="price">${money(product.price)}</div>
        <div class="stock-line ${stockClass}">${stockText}</div>
      </div>
      <div class="product-actions">${action}</div>
    </article>`;
}

async function loadCatalog() {
  const container = el('catalog');
  container.innerHTML = skeletonCards();

  const params = new URLSearchParams();
  if (el('category-filter').value) params.set('category', el('category-filter').value);
  if (el('only-available').checked) params.set('only_available', 'true');

  try {
    catalogCache = await api('product', '/api/products?' + params.toString());
    container.innerHTML = catalogCache.length
      ? catalogCache.map(productCard).join('')
      : emptyState('🔍', 'Ничего не нашлось',
          'Попробуйте выбрать другую категорию или снять фильтр «только в наличии».');
  } catch (error) {
    container.innerHTML = '';
    showError(container, error);
  }
}

/** Перерисовать только кнопки карточек — без повторного запроса к сервису. */
function refreshCatalogActions() {
  if (!catalogCache.length) return;
  el('catalog').innerHTML = catalogCache.map(productCard).join('');
}

// Делегирование событий: один обработчик на весь каталог вместо onclick в разметке.
// Так имена товаров с кавычками не могут сломать разметку и обработчик не теряется.
el('catalog').addEventListener('click', (event) => {
  const button = event.target.closest('[data-action]');
  if (!button) return;

  const productId = Number(button.dataset.id);
  const product = catalogCache.find((p) => p.product_id === productId);
  if (!product) return;

  if (button.dataset.action === 'add') addToCart(product);
  if (button.dataset.action === 'inc') changeQty(productId, +1);
  if (button.dataset.action === 'dec') changeQty(productId, -1);
});

/* --------------------------------------------------------------------------
 * КОРЗИНА
 * ------------------------------------------------------------------------ */
function addToCart(product) {
  const existing = cart.find((i) => i.product_id === product.product_id);
  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({
      product_id: product.product_id, name: product.product_name,
      price: product.price, qty: 1, available: product.available_qty,
    });
  }
  renderCart();
  refreshCatalogActions();
  // Видимая реакция на действие — иначе пользователь не понимает, сработало ли.
  toast('Добавлено в корзину', product.product_name, 'ok');
}

function changeQty(productId, delta) {
  const item = cart.find((i) => i.product_id === productId);
  if (!item) return;

  item.qty += delta;
  if (item.qty <= 0) {
    cart = cart.filter((i) => i.product_id !== productId);
    toast('Товар убран из корзины', item.name);
  }
  renderCart();
  refreshCatalogActions();
}

function cartTotal() {
  return cart.reduce((sum, item) => sum + item.price * item.qty, 0);
}

function renderCart() {
  const count = cart.reduce((sum, item) => sum + item.qty, 0);
  const badge = el('cart-badge');

  badge.hidden = count === 0;
  if (count) {
    badge.textContent = count;
    badge.classList.remove('bump');
    void badge.offsetWidth;      // перезапуск анимации
    badge.classList.add('bump');
  }

  const container = el('cart-items');
  if (!cart.length) {
    container.innerHTML = emptyState('🛒', 'Корзина пуста',
      'Перейдите в каталог и добавьте товары — кнопка «В корзину» на карточке.');
    el('cart-total').innerHTML = '';
    el('create-order').disabled = true;
    return;
  }

  container.innerHTML = cart.map((item) => `
    <div class="cart-line">
      <div>
        <div class="cart-line-name">${esc(item.name)}</div>
        <div class="cart-line-sub">${money(item.price)} за штуку</div>
      </div>
      <div class="cart-line-controls">
        <button class="btn small" data-cart="dec" data-id="${item.product_id}">−</button>
        <b style="min-width:24px;text-align:center">${item.qty}</b>
        <button class="btn small" data-cart="inc" data-id="${item.product_id}">+</button>
        <span class="cart-line-sum">${money(item.price * item.qty)}</span>
      </div>
    </div>`).join('');

  el('cart-total').innerHTML = `<span>Итого к оплате</span><span>${money(cartTotal())}</span>`;
  el('create-order').disabled = false;
}

el('cart-items').addEventListener('click', (event) => {
  const button = event.target.closest('[data-cart]');
  if (!button) return;
  changeQty(Number(button.dataset.id), button.dataset.cart === 'inc' ? +1 : -1);
});

/* --------------------------------------------------------------------------
 * ПОЛЬЗОВАТЕЛИ
 * ------------------------------------------------------------------------ */
async function loadUsers() {
  try {
    const users = await api('user', '/api/users');
    el('user-select').innerHTML = users
      .map((u) => `<option value="${u.id}">${esc(u.full_name)} — ${esc(u.email)} (${u.status})</option>`)
      .join('');
  } catch {
    el('user-select').innerHTML = '<option>сервис пользователей недоступен</option>';
  }
}

el('register-user').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const box = el('register-result');
  box.innerHTML = '';
  button.classList.add('is-loading');

  try {
    // Шаг 1: регистрация. Сервис вернёт код подтверждения
    // (в настоящей системе он ушёл бы на почту, а не в ответе API).
    const created = await api('user', '/api/users/register', {
      method: 'POST',
      body: JSON.stringify({
        email: el('reg-email').value,
        phone: el('reg-phone').value,
        full_name: el('reg-name').value,
        password: el('reg-password').value,
      }),
    });

    // Шаг 2: сразу подтверждаем — чтобы покупатель мог оформлять заказы.
    await api('user', `/api/users/${created.user_id}/confirm`, {
      method: 'POST',
      body: JSON.stringify({ code: created.verification_code }),
    });

    box.innerHTML = `<div class="success-box">
      Пользователь создан (id=${created.user_id}) и подтверждён кодом
      <code>${esc(created.verification_code)}</code></div>`;
    toast('Покупатель зарегистрирован', 'Статус: ACTIVE', 'ok');
    loadUsers();
  } catch (error) {
    showError(box, error);
    toast('Не удалось зарегистрировать', error.message, 'err');
  } finally {
    button.classList.remove('is-loading');
  }
});

/* --------------------------------------------------------------------------
 * СОЗДАНИЕ ЗАКАЗА — главный сценарий проекта
 * ------------------------------------------------------------------------ */
el('create-order').addEventListener('click', async (event) => {
  if (!cart.length) return;

  const button = event.currentTarget;
  const box = el('order-result');
  box.innerHTML = '';
  button.classList.add('is-loading');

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
    refreshCatalogActions();

    box.innerHTML = `<div class="success-box">
      Заказ №${order.id} создан, статус <b>${esc(order.status)}</b>, сумма ${money(order.total_amount)}.<br>
      request_id: <code>${esc(lastRequestId)}</code> — посмотрите его во вкладке «Трассировка».
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn small" data-goto="orders">Перейти к заказам</button>
        <button class="btn small" data-goto="trace">Открыть трассировку</button>
      </div>
    </div>`;
    toast('Заказ оформлен', `№${order.id} · ${money(order.total_amount)}`, 'ok');
  } catch (error) {
    showError(box, error);
    toast('Заказ не оформлен', error.message, 'err');
  } finally {
    button.classList.remove('is-loading');
  }
});

el('order-result').addEventListener('click', (event) => {
  const button = event.target.closest('[data-goto]');
  if (button) openTab(button.dataset.goto);
});

/* --------------------------------------------------------------------------
 * ЗАКАЗЫ
 * ------------------------------------------------------------------------ */
async function loadOrders() {
  const container = el('orders');
  container.innerHTML = skeletonRows(3);

  try {
    const orders = await api('order', '/api/orders?limit=30');
    if (!orders.length) {
      container.innerHTML = emptyState('🧾', 'Заказов пока нет',
        'Соберите корзину в каталоге и оформите заказ — он появится здесь.');
      return;
    }

    container.innerHTML = orders.map((order) => `
      <div class="card">
        <div class="order-head">
          <div class="order-title">
            <b>Заказ №${order.id}</b>
            <span class="status status-${order.status}">${order.status}</span>
            <span class="order-meta">покупатель ${order.user_id} ·
              ${new Date(order.created_at).toLocaleString('ru-RU')}</span>
          </div>
          <div class="controls">
            ${order.status === 'RESERVED' ? `<button class="btn small primary" data-order="pay" data-id="${order.id}">Оплатить</button>` : ''}
            ${order.status === 'PAID' ? `<button class="btn small" data-order="ship" data-id="${order.id}">Отправить</button>` : ''}
            ${order.status === 'SHIPPED' ? `<button class="btn small" data-order="deliver" data-id="${order.id}">Вручить</button>` : ''}
            ${['CANCELLED', 'DELIVERED'].includes(order.status) ? '' : `<button class="btn small danger" data-order="cancel" data-id="${order.id}">Отменить</button>`}
            <button class="btn small" data-order="details" data-id="${order.id}">Подробно</button>
          </div>
        </div>
        <div class="order-meta" style="margin-bottom:12px">${esc(order.delivery_address)}</div>
        <div class="table-wrap">
          <table>
            <tr><th>Товар</th><th class="num">Цена</th><th class="num">Кол-во</th><th class="num">Сумма</th></tr>
            ${order.items.map((item) => `<tr>
              <td>${esc(item.product_name)}</td>
              <td class="num">${money(item.unit_price)}</td>
              <td class="num">${item.qty}</td>
              <td class="num">${money(item.line_total)}</td></tr>`).join('')}
            <tr><td colspan="3"><b>Итого</b></td><td class="num"><b>${money(order.total_amount)}</b></td></tr>
          </table>
        </div>
        <div id="order-detail-${order.id}"></div>
      </div>`).join('');
  } catch (error) {
    container.innerHTML = '';
    showError(container, error);
  }
}

el('orders').addEventListener('click', async (event) => {
  const button = event.target.closest('[data-order]');
  if (!button) return;

  const orderId = Number(button.dataset.id);
  const box = el('order-detail-' + orderId);
  const action = button.dataset.order;
  button.classList.add('is-loading');

  try {
    if (action === 'pay') {
      await api('order', `/api/orders/${orderId}/pay`, { method: 'POST' });
      toast('Заказ оплачен', `№${orderId} · товар списан со склада`, 'ok');
      loadOrders();
    } else if (action === 'cancel') {
      await api('order', `/api/orders/${orderId}/cancel`, {
        method: 'POST', body: JSON.stringify({ reason: 'Отменён покупателем' }),
      });
      toast('Заказ отменён', `№${orderId} · резерв снят`, 'ok');
      loadOrders();
    } else if (action === 'ship' || action === 'deliver') {
      const status = action === 'ship' ? 'SHIPPED' : 'DELIVERED';
      await api('order', `/api/orders/${orderId}/status`, {
        method: 'PATCH', body: JSON.stringify({ new_status: status, reason: 'Смена статуса вручную' }),
      });
      toast('Статус изменён', `Заказ №${orderId} → ${status}`, 'ok');
      loadOrders();
    } else if (action === 'details') {
      await showOrderDetails(orderId, box);
    }
  } catch (error) {
    showError(box, error);
    toast('Действие не выполнено', error.message, 'err');
  } finally {
    button.classList.remove('is-loading');
  }
});

async function showOrderDetails(orderId, box) {
  const order = await api('order', `/api/orders/${orderId}`);
  const reservations = await api('inventory', `/api/inventory/reservations/${orderId}`);

  box.innerHTML = `
    <div style="margin-top:16px">
      <h3 style="font-size:13px;margin-bottom:8px">История статусов</h3>
      <div class="table-wrap">
        <table>
          <tr><th>Из</th><th>В</th><th>Причина</th><th>Когда</th></tr>
          ${order.status_history.map((h) => `<tr>
            <td>${h.from_status ? `<span class="status status-${h.from_status}">${h.from_status}</span>` : '—'}</td>
            <td><span class="status status-${h.to_status}">${h.to_status}</span></td>
            <td>${esc(h.reason || '')}</td><td>${esc(h.changed_at)}</td></tr>`).join('')}
        </table>
      </div>
      <h3 style="font-size:13px;margin:16px 0 8px">Резервы на складе</h3>
      <div class="table-wrap">
        <table>
          <tr><th>Товар</th><th class="num">Кол-во</th><th>Статус</th><th>Держим до</th></tr>
          ${reservations.length ? reservations.map((r) => `<tr>
            <td>${r.product_id}</td><td class="num">${r.qty}</td>
            <td>${esc(r.status)}</td><td>${esc(r.expires_at)}</td></tr>`).join('')
            : '<tr><td colspan="4" class="muted">Резервов нет</td></tr>'}
        </table>
      </div>
    </div>`;
}

el('show-status-model').addEventListener('click', async () => {
  const box = el('orders-extra');
  try {
    const transitions = await api('order', '/api/orders/meta/status-model');
    box.innerHTML = `
      <div class="card">
        <h3>Статусная модель заказа</h3>
        <p class="hint">Справочник <code>order_svc.order_status_transitions</code>.
          Процедура <code>sp_change_order_status</code> сверяется с ним при каждой смене статуса —
          то есть это не картинка в документации, а работающее правило.</p>
        <div class="table-wrap" style="margin-top:12px">
          <table>
            <tr><th>Из статуса</th><th>В статус</th><th>Когда происходит</th></tr>
            ${transitions.map((t) => `<tr>
              <td><span class="status status-${t.from_status}">${t.from_status}</span></td>
              <td><span class="status status-${t.to_status}">${t.to_status}</span></td>
              <td>${esc(t.description)}</td></tr>`).join('')}
          </table>
        </div>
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
        <div class="table-wrap" style="margin-top:12px">
          <table>
            <tr><th>#</th><th>Событие</th><th>Статус</th><th class="num">Попыток</th><th>Создано</th><th>Тело</th></tr>
            ${messages.map((m) => `<tr>
              <td>${m.id}</td><td>${esc(m.event_type)}</td>
              <td>${esc(m.status)}</td><td class="num">${m.attempts}</td><td>${esc(m.created_at)}</td>
              <td><code style="font-size:11px">${esc(JSON.stringify(m.payload))}</code></td></tr>`).join('')}
          </table>
        </div>
      </div>`;
  } catch (error) { showError(box, error); }
});

/* --------------------------------------------------------------------------
 * СКЛАД
 * ------------------------------------------------------------------------ */
async function loadStock() {
  const container = el('stock');
  container.innerHTML = skeletonRows(5);
  try {
    const rows = await api('inventory', '/api/inventory');
    container.innerHTML = `
      <div class="table-wrap">
        <table>
          <tr><th>#</th><th>Товар</th><th>Артикул</th>
              <th class="num">На складе</th><th class="num">В резерве</th>
              <th class="num">Доступно</th><th class="num">Активных резервов</th></tr>
          ${rows.map((r) => `<tr>
            <td>${r.product_id}</td><td>${esc(r.product_name || '—')}</td>
            <td><code>${esc(r.sku || '—')}</code></td>
            <td class="num">${r.on_hand_qty}</td>
            <td class="num">${r.reserved_qty}</td>
            <td class="num"><b class="${r.available_qty > 0 ? 'in-stock' : 'no-stock'}">${r.available_qty}</b></td>
            <td class="num">${r.active_reservations}</td></tr>`).join('')}
        </table>
      </div>`;
  } catch (error) {
    container.innerHTML = '';
    showError(container, error);
  }
}

/* --------------------------------------------------------------------------
 * ТРАССИРОВКА
 * ------------------------------------------------------------------------ */
async function loadTrace() {
  const container = el('trace');
  container.innerHTML = skeletonRows(4);
  try {
    const data = await api('order', '/debug/trace?limit=25');
    if (!data.items.length) {
      container.innerHTML = emptyState('🔗', 'Запросов пока не было',
        'Оформите заказ или откройте каталог — здесь появится путь каждого запроса по сервисам.');
      return;
    }
    container.innerHTML = data.items.map((item) => `
      <div class="trace-row" data-request="${esc(item.request_id)}">
        <div class="trace-head">
          <span class="trace-id">${esc(item.request_id)}</span>
          <span><b>${esc(item.http_method || '')}</b> ${esc(item.path || '')}</span>
          <span class="muted">${esc(item.started_at_text)}</span>
          <span class="muted">шагов: ${item.steps}</span>
          <span class="muted">${item.total_ms} мс</span>
        </div>
        <div class="trace-steps" hidden></div>
      </div>`).join('');
  } catch (error) {
    container.innerHTML = '';
    showError(container, error);
  }
}

el('trace').addEventListener('click', async (event) => {
  const row = event.target.closest('.trace-row');
  if (!row) return;

  const box = row.querySelector('.trace-steps');
  if (!box.hidden) { box.hidden = true; return; }

  const data = await api('order', `/debug/trace/${row.dataset.request}`);
  box.innerHTML = renderTraceSteps(data.steps);
  box.hidden = false;
});

function renderTraceSteps(steps) {
  return steps.map((step) => {
    const codeClass = step.status_code && step.status_code < 400 ? 'code-ok' : 'code-err';
    const arrow = step.direction === 'in' ? '►' : '└►';
    return `<div class="step">
      <span class="dir">${arrow}</span>
      <span class="svc">${esc(step.source_service)} <span class="arrow">→</span> <b>${esc(step.target_service)}</b></span>
      <span class="path">${esc(step.http_method)} ${esc(step.path)}</span>
      <span class="${codeClass}" style="min-width:44px">${step.status_code ?? 'нет ответа'}</span>
      <span class="muted">${step.duration_ms} мс</span>
      <span class="muted">${esc(step.note || '')}</span>
    </div>`;
  }).join('');
}

/* --------------------------------------------------------------------------
 * КАРТА СИСТЕМЫ
 * ------------------------------------------------------------------------ */
function renderArchitecture() {
  el('arch-services').innerHTML = SERVICE_INFO.map((service) => `
    <div class="node node-service ${service.orchestrator ? 'orchestrator' : ''}">
      ${service.icon} ${service.name}
      <span>:${service.port} · ${service.schema}${service.orchestrator ? ' · оркестратор' : ''}</span>
    </div>`).join('');

  el('service-cards').innerHTML = SERVICE_INFO.map((service) => `
    <div class="card">
      <div class="product-name">${service.icon} ${service.name}</div>
      <div class="product-sku">порт ${service.port} · схема БД <code>${service.schema}</code></div>
      <p class="hint">${service.what}</p>
      <p class="hint"><b>Фоновые задачи:</b> ${service.jobs}</p>
      ${BACKEND_MODE === 'live' ? `
        <div class="controls" style="margin-top:12px">
          <a class="btn small" href="${SERVICES[service.key]}/docs" target="_blank" rel="noopener">Swagger</a>
          <a class="btn small" href="${SERVICES[service.key]}/health" target="_blank" rel="noopener">/health</a>
          <a class="btn small" href="${SERVICES[service.key]}/debug/db/objects" target="_blank" rel="noopener">Объекты БД</a>
        </div>` : `
        <p class="hint" style="margin-top:12px">
          Swagger и объекты БД доступны только при локальном запуске стенда.
        </p>`}
    </div>`).join('');
}

/* --------------------------------------------------------------------------
 * Кнопки панелей
 * ------------------------------------------------------------------------ */
el('reload-catalog').addEventListener('click', loadCatalog);
el('category-filter').addEventListener('change', loadCatalog);
el('only-available').addEventListener('change', loadCatalog);
el('reload-orders').addEventListener('click', loadOrders);
el('reload-stock').addEventListener('click', loadStock);
el('reload-trace').addEventListener('click', loadTrace);

el('demo-banner-close').addEventListener('click', () => { el('demo-banner').hidden = true; });
el('demo-help-link').addEventListener('click', (event) => {
  event.preventDefault();
  toast('Как запустить настоящий стенд',
        'Скачайте репозиторий и выполните scripts\\start.ps1 — поднимутся Postgres и четыре сервиса.');
});

/* --------------------------------------------------------------------------
 * ЗАПУСК
 *
 * Сначала выясняем, есть ли живые сервисы. Если их нет — переходим
 * в демо-режим и честно сообщаем об этом пользователю.
 * ------------------------------------------------------------------------ */
async function detectBackend() {
  const isLocal = ['localhost', '127.0.0.1', ''].includes(location.hostname);
  if (!isLocal) return 'demo';   // страница открыта на хостинге — сервисов там нет

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const response = await fetch(SERVICES.order + '/health', { signal: controller.signal });
    clearTimeout(timer);
    return response.ok ? 'live' : 'demo';
  } catch {
    return 'demo';
  }
}

/* --------------------------------------------------------------------------
 * ДЕМО-РЕЖИМ ЧЕРЕЗ SERVICE WORKER
 *
 * sw.js перехватывает запросы на ./__api/... и пересылает их сюда, эмуляции
 * mock-backend.js; ответ уходит обратно и становится обычным HTTP-ответом.
 * Если Service Worker недоступен (старый браузер, file://), эмуляция
 * вызывается напрямую — всё работает, только в Network запросов не видно.
 * ------------------------------------------------------------------------ */
async function enableDemoServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return false;
  navigator.serviceWorker.addEventListener('message', async (event) => {
    const msg = event.data;
    if (!msg || msg.type !== 'mock-request' || !event.ports[0]) return;
    const body = msg.body ? JSON.parse(msg.body) : null;
    const result = await MockBackend.request(msg.service, msg.method, msg.path, body);
    event.ports[0].postMessage({ status: result.status, data: result.data, requestId: result.requestId });
  });
  try {
    await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    // при первом открытии страница ещё не под управлением воркера — ждём clients.claim()
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, 3000);
        navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(timer); resolve(); }, { once: true });
      });
    }
    return Boolean(navigator.serviceWorker.controller);
  } catch {
    return false;
  }
}

(async function start() {
  BACKEND_MODE = await detectBackend();
  if (BACKEND_MODE === 'demo') {
    el('demo-banner').hidden = false;
    DEMO_SW = await enableDemoServiceWorker();
  }

  renderArchitecture();
  renderCart();
  checkHealth();
  setInterval(checkHealth, 20000);

  await loadCategories();
  await loadCatalog();
  loadUsers();

  document.dispatchEvent(new CustomEvent('backend-ready', { detail: { mode: BACKEND_MODE } }));
})();
