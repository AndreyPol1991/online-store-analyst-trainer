/* =============================================================================
 * SERVICE WORKER ДЕМО-РЕЖИМА: делает запросы видимыми в DevTools → Network
 * =============================================================================
 * В демо-режиме бэкенда нет, его поведение эмулирует mock-backend.js на странице.
 * Раньше витрина вызывала эмуляцию как обычную функцию — сетевых запросов не было,
 * и вкладка Network оставалась пустой.
 *
 * Теперь витрина в демо-режиме делает настоящий fetch на адрес вида
 *   ./__api/order/api/orders
 * Этот файл перехватывает такие запросы, передаёт их странице (там живёт
 * эмуляция со всеми данными), получает ответ и отдаёт его браузеру как обычный
 * HTTP-ответ: со статусом, заголовком X-Request-Id и телом JSON.
 * В Network запрос виден с пометкой «(ServiceWorker)» в колонке Size.
 * ========================================================================== */

const PREFIX = '/__api/';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const at = url.pathname.indexOf(PREFIX);
  if (url.origin !== location.origin || at === -1) return;   // остальное — как обычно

  event.respondWith((async () => {
    // путь после префикса: <сервис>/<путь ручки>?<параметры>
    const rest = url.pathname.slice(at + PREFIX.length);
    const slash = rest.indexOf('/');
    const service = slash === -1 ? rest : rest.slice(0, slash);
    const path = (slash === -1 ? '/' : rest.slice(slash)) + url.search;
    const method = event.request.method;
    const text = method === 'GET' || method === 'HEAD' ? '' : await event.request.text();

    const client = await self.clients.get(event.clientId);
    if (!client) return json(503, { error: { code: 'DEMO_PAGE_NOT_FOUND', message: 'Страница с эмуляцией бэкенда не найдена — обновите вкладку', details: {} } });

    // спрашиваем эмуляцию на странице и ждём ответ по отдельному каналу
    const reply = await new Promise((resolve) => {
      const channel = new MessageChannel();
      const timer = setTimeout(() => resolve({ status: 504, data: { error: { code: 'DEMO_TIMEOUT', message: 'Эмуляция не ответила за 10 секунд', details: {} } } }), 10000);
      channel.port1.onmessage = (msg) => { clearTimeout(timer); resolve(msg.data); };
      client.postMessage({ type: 'mock-request', service, method, path, body: text || null }, [channel.port2]);
    });
    return json(reply.status, reply.data, reply.requestId);
  })());
});

function json(status, data, requestId) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'X-Backend-Mode': 'demo (mock-backend.js)' };
  if (requestId) headers['X-Request-Id'] = requestId;
  return new Response(data == null ? '' : JSON.stringify(data), { status, headers });
}
