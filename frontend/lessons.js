/* =============================================================================
 * УЧЕБНИК — все темы документации в интерактивном виде
 * =============================================================================
 * Каждый урок соответствует документу из папки docs/, но здесь его можно
 * не только прочитать, а потрогать: развернуть дерево проекта, посмотреть
 * настоящий код слоя, поискать файл, выключить сервис, изучить схему базы.
 *
 * Источники данных:
 *   LEARNING  (learning-content.js) — дерево проекта, фрагменты кода, индекс файлов
 *   DB_SCHEMA (db-schema.js)        — структура настоящей базы данных
 * Оба файла генерируются скриптами из scripts/ и потому не расходятся с проектом.
 * ========================================================================== */

const DOCS_BASE = '../docs/';
const REPO_URL = 'https://github.com/AndreyPol1991/online-store-analyst-trainer';

const LESSONS = [
  { id: 'why',        icon: '❓', title: 'Зачем это нужно',              doc: '12-zachem-eto-nuzhno.md' },
  { id: 'start',      icon: '🚀', title: 'С чего начать',                doc: '01-s-chego-nachat.md' },
  { id: 'structure',  icon: '🧩', title: 'Структура проекта',            doc: '02-struktura-proekta.md' },
  { id: 'search',     icon: '🔎', title: 'Как искать файлы',             doc: '03-kak-iskat-fajly.md' },
  { id: 'request',    icon: '➡️', title: 'Путь запроса',                 doc: '04-put-zaprosa.md' },
  { id: 'integration',icon: '🔗', title: 'Межсервисное взаимодействие',  doc: '05-mezhservisnoe-vzaimodejstvie.md' },
  { id: 'database',   icon: '🐘', title: 'База данных',                  doc: '06-baza-dannyh.md' },
  { id: 'api',        icon: '📡', title: 'API и Swagger',                doc: '07-api-i-swagger.md' },
  { id: 'devtools',   icon: '🛠️', title: 'DevTools',                     doc: '08-devtools.md' },
  { id: 'git',        icon: '🌿', title: 'Git, GitHub и GitLab',         doc: '09-git-github-gitlab.md' },
];

let currentLesson = 'why';

/* ==========================================================================
 * ОБЩИЕ КИРПИЧИКИ
 * ========================================================================== */

function codeBlock(snippetId) {
  const snippet = LEARNING.snippets.find((s) => s.id === snippetId);
  if (!snippet) return '';
  return `
    <div class="code-card">
      <div class="code-head">
        <span class="code-file">${esc(snippet.file)}</span>
        <span class="muted">строка ${snippet.first_line}</span>
      </div>
      <pre class="code"><code>${esc(snippet.code)}</code></pre>
      <div class="code-note">${esc(snippet.note)}</div>
    </div>`;
}

const lessonHeader = (lesson, subtitle) => `
  <div class="lesson-head">
    <div>
      <h2>${lesson.icon} ${esc(lesson.title)}</h2>
      <p class="hint">${subtitle}</p>
    </div>
    <a class="btn small" href="${DOCS_BASE}${lesson.doc}" target="_blank" rel="noopener">Полный текст ↗</a>
  </div>`;

/* ==========================================================================
 * УРОК: ЗАЧЕМ ЭТО НУЖНО — справочник по всем элементам системы
 *
 * Каждый элемент разобран по одной схеме: какую проблему решает, что будет
 * без него, кто вызывает и когда, простое правило «нужно, если…».
 * У части элементов есть ЖИВОЙ ОПЫТ: две кнопки — «как ломается»
 * и «как решено», обе выполняют настоящие запросы к системе.
 * ========================================================================== */
let whyGroup = 'all';
let whyQuery = '';
let whyOpen = null;

function whyMatches(item) {
  if (whyGroup !== 'all' && item.group !== whyGroup) return false;
  if (!whyQuery) return true;
  const needle = whyQuery.toLowerCase();
  return [item.name, item.what, item.problem, item.without, item.who, item.ask]
    .concat(item.rule, item.where)
    .join(' ').toLowerCase().includes(needle);
}

function renderWhyLesson(lesson) {
  const items = WHY_CATALOG.items.filter(whyMatches);
  const withDemo = WHY_CATALOG.items.filter((i) => i.demo).length;

  return `
    ${lessonHeader(lesson,
      'Справочник по всем элементам системы — от контроллера до CI. У каждого: какую проблему решает, ' +
      'что сломается без него, кто вызывает и когда. У 14 элементов есть живой опыт, который можно запустить.')}

    <div class="stat-row">
      <div class="stat"><div class="stat-value">${WHY_CATALOG.items.length}</div><div class="stat-label">элементов разобрано</div></div>
      <div class="stat"><div class="stat-value">${withDemo}</div><div class="stat-label">с живым опытом</div></div>
      <div class="stat"><div class="stat-value">${WHY_CATALOG.groups.length}</div><div class="stat-label">раздела</div></div>
    </div>

    <div class="card">
      <div class="sandbox-row">
        <input type="text" id="why-search" placeholder="поиск: процедура, таймаут, индекс, джоба…" value="${esc(whyQuery)}">
      </div>
      <div class="db-tabs" style="margin-top:12px">
        <button class="db-tab ${whyGroup === 'all' ? 'active' : ''}" data-whygroup="all">Все</button>
        ${WHY_CATALOG.groups.map((g) => `
          <button class="db-tab ${whyGroup === g.id ? 'active' : ''}" data-whygroup="${g.id}">
            ${g.icon} ${esc(g.title)}
          </button>`).join('')}
      </div>
    </div>

    ${whyGroup !== 'all' ? `<p class="hint">${esc(WHY_CATALOG.groups.find((g) => g.id === whyGroup).intro)}</p>` : ''}

    ${items.length ? items.map((item) => renderWhyCard(item)).join('')
      : emptyState('🔍', 'Ничего не нашлось', 'Попробуйте другое слово или снимите фильтр по разделу.')}`;
}

function renderWhyCard(item) {
  const index = WHY_CATALOG.items.indexOf(item);
  const open = whyOpen === index;
  const group = WHY_CATALOG.groups.find((g) => g.id === item.group);

  return `
    <div class="why-card ${open ? 'open' : ''}">
      <div class="why-head" data-why="${index}">
        <span class="why-icon">${item.icon}</span>
        <div>
          <div class="why-name">${esc(item.name)}</div>
          <div class="why-what">${esc(item.what)}</div>
        </div>
        <span class="chip">${group.icon} ${esc(group.title)}</span>
        ${item.demo ? '<span class="chip demo-chip">▶ есть опыт</span>' : ''}
        <span class="flow-toggle">${open ? '−' : '+'}</span>
      </div>

      ${open ? `
        <div class="why-body">
          <div class="why-block">
            <div class="why-label">Какую проблему решает</div>
            <p>${esc(item.problem)}</p>
          </div>

          <div class="why-block why-danger">
            <div class="why-label">Что будет без этого</div>
            <p>${esc(item.without)}</p>
          </div>

          <div class="two-cols">
            <div class="why-block">
              <div class="why-label">Кто вызывает</div>
              <p>${esc(item.who)}</p>
            </div>
            <div class="why-block">
              <div class="why-label">Когда срабатывает</div>
              <p>${esc(item.when)}</p>
            </div>
          </div>

          <div class="why-block why-rule">
            <div class="why-label">Простое правило — нужно, если</div>
            <ul>${item.rule.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
          </div>

          <div class="why-block">
            <div class="why-label">Где посмотреть</div>
            ${item.where.map((w) => `<div class="code-file">${esc(w)}</div>`).join('')}
          </div>

          <div class="qa-box">
            <b>Что с этим делать аналитику.</b><br>${esc(item.ask)}
          </div>

          ${item.issue || item.pr ? `
            <div class="why-block">
              <div class="why-label">В репозитории</div>
              <div class="controls">
                ${item.issue ? `<a class="btn small" target="_blank" rel="noopener"
                   href="${REPO_URL}/issues/${item.issue}">Задача #${item.issue}</a>` : ''}
                ${item.pr ? `<a class="btn small" target="_blank" rel="noopener"
                   href="${REPO_URL}/pull/${item.pr}">Pull Request #${item.pr} — как это чинят</a>`
                  : '<span class="muted" style="font-size:12.5px">исправления нет — это задание для самостоятельной работы</span>'}
              </div>
            </div>` : ''}

          ${item.demo ? renderDemoBlock(item, index) : ''}
        </div>` : ''}
    </div>`;
}

function renderDemoBlock(item, index) {
  const demo = item.demo;
  return `
    <div class="demo-block">
      <div class="demo-title">▶ Живой опыт</div>
      <p class="hint">${esc(demo.intro)}</p>
      <div class="controls">
        ${demo.problem ? `<button class="btn danger" data-demo="${index}" data-part="problem">❌ ${esc(demo.problem.title)}</button>` : ''}
        ${demo.solution ? `<button class="btn primary" data-demo="${index}" data-part="solution">✅ ${esc(demo.solution.title)}</button>` : ''}
      </div>
      <div id="demo-out-${index}" class="demo-out"></div>
    </div>`;
}

/* --------------------------------------------------------------------------
 * ДВИЖОК ОПЫТОВ: выполняет шаги по-настоящему и показывает ответы
 * ------------------------------------------------------------------------ */
const demoMemory = { last_order: null, last_request: null };

function fillPlaceholders(text) {
  return String(text)
    .replace('{last_order}', demoMemory.last_order ?? 0)
    .replace('{last_request}', demoMemory.last_request ?? '-');
}

function remember(data) {
  if (data && typeof data === 'object') {
    if (data.id && data.status && data.total_amount !== undefined) demoMemory.last_order = data.id;
    if (Array.isArray(data) && data.length && data[0] && data[0].id) demoMemory.last_order = data[0].id;
  }
  if (lastRequestId) demoMemory.last_request = lastRequestId;
}

/** Запомнить идентификатор запроса до того, как его перезапишет следующий шаг. */
function rememberRequestId() {
  if (lastRequestId) demoMemory.last_request = lastRequestId;
}

async function callStep(service, method, path, body) {
  const options = { method };
  if (body) {
    // Подстановка вида {last_order} работает и в адресе, и в теле запроса —
    // так шаг опыта может сослаться на результат предыдущего шага.
    const filled = JSON.parse(fillPlaceholders(JSON.stringify(body)));
    for (const key of Object.keys(filled)) {
      if (typeof filled[key] === 'string' && /^\d+$/.test(filled[key])) {
        filled[key] = Number(filled[key]);
      }
    }
    options.body = JSON.stringify(filled);
  }
  try {
    const data = await api(service, fillPlaceholders(path), options);
    remember(data);
    return { ok: true, status: method === 'POST' ? 201 : 200, data };
  } catch (error) {
    if (lastRequestId) demoMemory.last_request = lastRequestId;
    return { ok: false, status: error.status, error };
  }
}

function stepResultHtml(label, method, path, result) {
  const badge = result.ok
    ? `<span class="sandbox-status ok">HTTP ${result.status}</span>`
    : `<span class="sandbox-status err">HTTP ${result.status} · ${esc(result.error.code)}</span>`;
  const payload = result.ok
    ? JSON.stringify(result.data, null, 2)
    : JSON.stringify({ error: { code: result.error.code, message: result.error.message,
                                details: result.error.details } }, null, 2);
  return `
    <div class="demo-step">
      <div class="demo-step-head">
        <b>${esc(label)}</b>
        <code>${esc(method)} ${esc(fillPlaceholders(path))}</code>
        ${badge}
      </div>
      <pre class="code small"><code>${esc(payload.slice(0, 900))}</code></pre>
    </div>`;
}

async function runDemo(index, partName) {
  const item = WHY_CATALOG.items[index];
  const part = item.demo[partName];
  const box = el('demo-out-' + index);
  box.innerHTML = `<div class="demo-running">Выполняем: ${esc(part.title)}…</div>`;

  const chunks = [];
  const flush = () => { box.innerHTML = chunks.join(''); };

  for (const step of part.steps) {
    if (step.note) {
      chunks.push(`<div class="demo-note">${esc(step.note)}</div>`);
      flush();
    }

    if (step.wait) {
      chunks.push(`<div class="demo-step"><div class="demo-step-head"><b>${esc(step.label || 'Пауза')}</b></div></div>`);
      flush();
      await new Promise((r) => setTimeout(r, step.wait));

    } else if (step.kill || step.revive) {
      const service = step.kill || step.revive;
      if (BACKEND_MODE === 'demo') {
        MockBackend.setServiceDown(service, Boolean(step.kill));
        checkHealth();
        chunks.push(`<div class="demo-step"><div class="demo-step-head">
          <b>${esc(step.label)}</b>
          <span class="sandbox-status ${step.kill ? 'err' : 'ok'}">${step.kill ? 'выключен' : 'включён'}</span>
        </div></div>`);
      } else {
        chunks.push(`<div class="hint-box">Этот шаг («${esc(step.label)}») работает только в демо-режиме.
          На живом стенде выполните в терминале:
          <code>docker compose ${step.kill ? 'stop' : 'start'} ${esc(service)}</code></div>`);
      }
      flush();

    } else if (step.parallel) {
      chunks.push(`<div class="demo-step-head" style="margin-top:10px"><b>${esc(step.label)}</b>
        <span class="chip">одновременно</span></div>`);
      flush();
      const results = await Promise.all(step.parallel.map(([s, m, p, b]) => callStep(s, m, p, b)));
      results.forEach((result, i) => {
        const [s, m, p] = step.parallel[i];
        chunks.push(stepResultHtml(`Покупатель ${i + 1}`, m, p, result));
      });
      flush();

    } else if (step.api) {
      const [service, method, path, body] = step.api;
      const result = await callStep(service, method, path, body);
      chunks.push(stepResultHtml(step.label || path, method, path, result));
      flush();
    }

    if (step.expect) {
      chunks.push(`<div class="demo-expect">${esc(step.expect)}</div>`);
      flush();
    }
  }

  chunks.push('<div class="demo-done">Опыт завершён</div>');
  flush();
}

/* ==========================================================================
 * УРОК 1. С ЧЕГО НАЧАТЬ
 * ========================================================================== */
const START_STEPS = [
  { n: 1, title: 'Прочитать README', time: '2 мин',
    text: 'Что за система, как запустить, куда смотреть дальше. Если README пустой — это уже информация о зрелости команды.',
    action: null },
  { n: 2, title: 'Понять состав системы', time: '5 мин',
    text: 'Не читая код, узнать: из скольких частей состоит система. Смотреть в docker-compose.yml — там перечислены все сервисы, порты и зависимости.',
    action: { tab: 'map', label: 'Открыть карту системы' } },
  { n: 3, title: 'Понять границы: кто чем владеет', time: '10 мин',
    text: 'Главный вопрос микросервисной системы. В схему order_svc пишет только order-service. Нужен статус заказа — идёте к нему, а не в чужую базу.',
    action: { lesson: 'database', label: 'Посмотреть схемы базы' } },
  { n: 4, title: 'Открыть API одного сервиса', time: '5 мин',
    text: 'Самый быстрый способ понять, что сервис умеет: список ручек, поля запроса и ответа, коды ошибок.',
    action: { lesson: 'api', label: 'Перейти к уроку про API' } },
  { n: 5, title: 'Пройти один сценарий насквозь', time: '20 мин',
    text: 'Самое ценное. Берёте главный сценарий и проходите его целиком: от кнопки до строки в базе.',
    action: { lesson: 'request', label: 'Разобрать путь запроса' } },
  { n: 6, title: 'Понять, что происходит само', time: '10 мин',
    text: 'В любой системе есть работа по расписанию — джобы. Без них вы будете долго искать, кто отменил заказ.',
    action: { lesson: 'structure', label: 'Посмотреть слой jobs' } },
  { n: 7, title: 'Найти, где живут бизнес-правила', time: '10 мин',
    text: 'Правила разбросаны по трём местам: валидаторы, бизнес-логика и сама база. И это нормально — важно знать, где искать.',
    action: { lesson: 'structure', label: 'Разобрать слои' } },
];

function renderStartLesson(lesson) {
  const done = JSON.parse(localStorage.getItem('lesson-start-progress') || '[]');
  return `
    ${lessonHeader(lesson, 'Порядок действий, который работает на любом проекте, а не только на этом. Отмечайте шаги по мере прохождения.')}
    <div class="steps">
      ${START_STEPS.map((step) => `
        <div class="step-card ${done.includes(step.n) ? 'done' : ''}" data-step="${step.n}">
          <button class="step-check" data-check="${step.n}" title="Отметить">${done.includes(step.n) ? '✓' : step.n}</button>
          <div class="step-body">
            <div class="step-title">${esc(step.title)} <span class="chip">${step.time}</span></div>
            <p class="step-text">${esc(step.text)}</p>
            ${step.action ? `<button class="btn small" data-jump='${JSON.stringify(step.action)}'>${esc(step.action.label)}</button>` : ''}
          </div>
        </div>`).join('')}
    </div>
    <div class="card" style="margin-top:16px">
      <h3>Чек-лист: вы разобрались в проекте, если можете ответить</h3>
      <ul class="check-list">
        <li>Из каких сервисов состоит система и на каких портах они работают?</li>
        <li>Какой сервис владеет какими данными?</li>
        <li>Какой сценарий главный и через какие сервисы он проходит?</li>
        <li>Какие есть фоновые задачи и что они делают?</li>
        <li>Что произойдёт, если один из сервисов выключить?</li>
        <li>Где найти правило «не более N штук в заказе»?</li>
      </ul>
    </div>`;
}

/* ==========================================================================
 * УРОК 2. СТРУКТУРА ПРОЕКТА — интерактивное дерево
 * ========================================================================== */
let selectedNode = 'services/order-service/core/';

function renderStructureLesson(lesson) {
  const node = LEARNING.tree.find((t) => t.path === selectedNode) || LEARNING.tree[0];
  const snippet = node.layer ? LEARNING.snippets.find((s) => s.id === node.layer) : null;

  return `
    ${lessonHeader(lesson, 'Нажмите на любую папку слева — справа появится, зачем она нужна, какой вопрос закрывает и настоящий код оттуда.')}
    <div class="explorer">
      <div class="explorer-nav">
        ${LEARNING.tree.map((item) => `
          <button class="tree-item ${item.path === node.path ? 'active' : ''}" data-node="${esc(item.path)}">
            <span class="tree-icon">${item.icon}</span>
            <span class="tree-path">${esc(item.path)}</span>
          </button>`).join('')}
      </div>
      <div class="explorer-body">
        <h3>${node.icon} ${esc(node.title)}</h3>
        <div class="code-file" style="margin-bottom:12px">${esc(node.path)}</div>
        <p>${esc(node.what)}</p>
        <div class="qa-box">
          <b>Какой вопрос аналитика закрывает этот слой:</b><br>«${esc(node.question)}»
        </div>
        ${snippet ? codeBlock(node.layer) : '<p class="hint">Это папка верхнего уровня — выберите слой внутри сервиса, чтобы увидеть код.</p>'}
      </div>
    </div>

    <div class="card" style="margin-top:16px">
      <h3>Путь запроса по слоям</h3>
      <p class="hint">Правило, одинаковое во всех четырёх сервисах. Стрелка вниз — вызов, стрелка вверх — ответ.</p>
      <div class="layer-flow">
        ${[
          ['🌐', 'Браузер', 'отправляет HTTP-запрос'],
          ['🛡️', 'middleware', 'присваивает request_id, засекает время, ловит ошибки'],
          ['🗺️', 'routes', 'находит обработчик по адресу'],
          ['📥', 'controllers', 'распаковывает запрос'],
          ['🧠', 'core', 'выполняет сценарий: проверки, вызовы соседей, сохранение'],
          ['🗄️', 'repositories', 'единственный слой, который ходит в базу'],
          ['🐘', 'PostgreSQL', 'таблицы, функции, процедуры, триггеры'],
        ].map((row, i, arr) => `
          <div class="layer-row">
            <span class="layer-icon">${row[0]}</span>
            <span class="layer-name">${row[1]}</span>
            <span class="layer-desc">${row[2]}</span>
          </div>
          ${i < arr.length - 1 ? '<div class="layer-arrow">↓</div>' : ''}`).join('')}
      </div>
      <div class="qa-box" style="margin-top:12px">
        <b>Главное правило:</b> в базу ходит только слой <code>repositories</code>,
        к соседним сервисам обращается только <code>core</code>.
        Контроллер не знает ни про SQL, ни про соседей — поэтому его легко читать.
      </div>
    </div>`;
}

/* ==========================================================================
 * УРОК 3. ПОИСК ФАЙЛОВ — работающий тренажёр поиска
 * ========================================================================== */
const SEARCH_TASKS = [
  { q: 'Недостаточно товара на складе', why: 'Текст ошибки со скриншота пользователя' },
  { q: 'MAX_QTY_PER_ITEM', why: 'Имя параметра из требований бизнеса' },
  { q: 'call_procedure', why: 'Все вызовы процедур базы данных' },
  { q: 'fn_available_qty', why: 'Формула доступного остатка' },
  { q: 'ServiceClient', why: 'Все межсервисные вызовы — карта зависимостей' },
  { q: 'order_status_history', why: 'Кто пишет в эту таблицу' },
];

function renderSearchLesson(lesson) {
  return `
    ${lessonHeader(lesson, 'Тренажёр поиска работает по настоящему индексу файлов проекта. Введите запрос — увидите, где это лежит.')}

    <div class="card">
      <h3>Поиск по проекту</h3>
      <div class="sandbox-row">
        <input type="text" id="search-input" placeholder="текст ошибки, имя функции, имя таблицы…">
        <button class="btn primary" id="search-run">Найти</button>
      </div>
      <div class="controls" style="margin-top:10px">
        <span class="muted" style="font-size:12.5px">Попробуйте:</span>
        ${SEARCH_TASKS.map((t) => `<button class="btn small" data-search="${esc(t.q)}" title="${esc(t.why)}">${esc(t.q)}</button>`).join('')}
      </div>
      <div id="search-result"></div>
    </div>

    <div class="card">
      <h3>Пять горячих клавиш, которых достаточно</h3>
      <div class="table-wrap">
        <table>
          <tr><th>Клавиши</th><th>Что делает</th><th>Когда применять</th></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>P</kbd></td><td>переход к файлу по имени</td><td>знаете имя файла или его часть</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>F</kbd></td><td>поиск по тексту во всех файлах</td><td>знаете текст ошибки, имя поля, название таблицы</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>T</kbd></td><td>поиск по именам функций и классов</td><td>знаете имя метода</td></tr>
          <tr><td><kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd></td><td>оглавление текущего файла</td><td>файл длинный, нужен конкретный метод</td></tr>
          <tr><td><kbd>F12</kbd></td><td>перейти к определению</td><td>курсор на имени функции</td></tr>
        </table>
      </div>
    </div>

    <div class="card warn-card">
      <h3>⚠️ Ловушка, на которой попадаются все</h3>
      <p>Найдите в коде <code>product-service</code> место, где записывается история изменения цены.
      Попробуйте поискать <code>price_history</code> — и посмотрите, в каких файлах оно находится.</p>
      <p style="margin-top:10px"><b>Вы не найдёте этого в коде сервиса.</b> Историю пишет ТРИГГЕР
      внутри базы данных. Поиск по коду такую логику не находит.</p>
      <p style="margin-top:10px">Правило: если поле или таблица заполняются «сами собой» — ищите
      триггер в папке <code>database/</code>.</p>
      <button class="btn small" data-jump='{"lesson":"database","label":""}'>Посмотреть триггеры в базе</button>
    </div>`;
}

function runSearch(query) {
  const box = el('search-result');
  const needle = query.trim().toLowerCase();
  if (!needle) { box.innerHTML = ''; return; }

  const matches = LEARNING.search_index
    .map((file) => {
      const inPath = file.path.toLowerCase().includes(needle);
      const hits = file.keywords.filter((k) => k.toLowerCase().includes(needle));
      return { file, inPath, hits };
    })
    .filter((r) => r.inPath || r.hits.length)
    .slice(0, 12);

  if (!matches.length) {
    box.innerHTML = `
      <div class="hint-box" style="margin-top:12px">
        Ничего не нашлось. Попробуйте более короткий фрагмент — например,
        часть текста ошибки без цифр и имён, или имя функции.
        <br><br>А если ищете то, что заполняется «само» — возможно, это логика
        в базе данных, и в коде её нет.
      </div>`;
    return;
  }

  box.innerHTML = `
    <div class="search-results">
      <div class="muted" style="font-size:12.5px;margin:12px 0 8px">Найдено файлов: ${matches.length}</div>
      ${matches.map((m) => `
        <div class="search-hit">
          <div class="code-file">${esc(m.file.path)} <span class="muted">· ${m.file.lines} строк</span></div>
          ${m.hits.length ? `<div class="search-keys">${m.hits.slice(0, 4).map((h) => `<code>${esc(h)}</code>`).join(' ')}</div>` : ''}
        </div>`).join('')}
    </div>`;
}

/* ==========================================================================
 * УРОК 4. ПУТЬ ЗАПРОСА
 * ========================================================================== */
const REQUEST_STEPS = [
  { n: 0, layer: 'Браузер', title: 'Отправка запроса', file: 'frontend/app.js',
    text: 'Браузер посылает только product_id и qty. Ни цены, ни названия товара — иначе покупатель прислал бы свою цену. Базовое правило безопасности: не доверяй данным клиента.' },
  { n: 1, layer: 'middleware', title: 'Присвоение request_id', file: 'libs/common/middleware.py', snippet: 'middleware',
    text: 'Каждый входящий запрос получает сквозной идентификатор. Он вернётся клиенту в заголовке X-Request-Id и уйдёт дальше во все соседние сервисы.' },
  { n: 2, layer: 'схема', title: 'Проверка структуры запроса', file: 'models/order_schemas.py', snippet: 'models',
    text: 'Первая линия проверки, и она бесплатная: её описывает схема, а выполняет библиотека. Нет адреса — ответ 400 REQUEST_SCHEMA_INVALID.' },
  { n: 3, layer: 'routes', title: 'Поиск обработчика', file: 'routes/order_routes.py', snippet: 'routes',
    text: 'Здесь же написано описание ручки, которое вы потом увидите в Swagger, включая перечень кодов ошибок.' },
  { n: 4, layer: 'controllers', title: 'Контроллер', file: 'controllers/order_controller.py', snippet: 'controllers',
    text: 'Четыре строчки. Контроллер ничего не решает — он передаёт работу дальше.' },
  { n: 5, layer: 'core', title: 'Проверки без сети', file: 'core/order_service.py', snippet: 'core',
    text: 'Сначала дешёвые проверки: дубли товаров, лимит на позицию. Незачем дёргать три сервиса, если в заказе один товар дважды.' },
  { n: 6, layer: 'core → user-service', title: 'Кто заказывает', file: 'core/order_service.py',
    text: 'Данных о пользователе в базе заказов НЕТ. Чтобы проверить статус, приходится идти по сети. Это цена микросервисов, и её надо учитывать в требованиях.' },
  { n: 7, layer: 'core → product-service', title: 'Сколько это стоит', file: 'core/order_service.py',
    text: 'По одному запросу на позицию — это «проблема N+1». В боевой системе сделали бы ручку «дай цены списком». Оставлено намеренно, чтобы вы это заметили.' },
  { n: 8, layer: 'repositories → БД', title: 'Сохранение заказа', file: 'repositories/order_repository.py',
    text: 'После каждой вставки позиции срабатывает ТРИГГЕР и пересчитывает сумму заказа. В коде сервиса сумма не считается вообще — поэтому она не может разойтись с позициями.' },
  { n: 9, layer: 'core → inventory-service', title: 'Резервирование товара', file: 'database/schema/06_procedures.sql', snippet: 'db-procedure',
    text: 'Процедура блокирует строку остатка, проверяет количество, создаёт резерв и пишет движение — всё в одной транзакции. Не хватило товара — не произойдёт ничего.' },
  { n: 10, layer: 'core', title: 'Компенсация при отказе', file: 'core/order_service.py', snippet: 'core-compensation',
    text: 'Если резерв не удался, заказ переводится в CANCELLED. Он не остаётся «висяком». Это компенсирующее действие обязательно описывают в требованиях.' },
  { n: 11, layer: 'repositories → БД', title: 'Смена статуса', file: 'database/schema/06_procedures.sql', snippet: 'outbox',
    text: 'Процедура проверяет допустимость перехода, меняет статус, пишет историю и кладёт событие в outbox. Четыре действия в одной транзакции.' },
  { n: 12, layer: 'джоба', title: 'Асинхронное продолжение', file: 'jobs/outbox_dispatch_job.py', snippet: 'jobs',
    text: 'Покупатель уже получил ответ. Через несколько секунд джоба заберёт событие из outbox и отправит уведомление. Скорость ответа не зависит от сервиса писем.' },
];

let openRequestStep = 5;

function renderRequestLesson(lesson) {
  return `
    ${lessonHeader(lesson, 'Одно нажатие кнопки «Оформить заказ» — и вот что происходит. Нажмите на шаг, чтобы раскрыть подробности и код.')}

    <div class="card">
      <div class="controls">
        <button class="btn primary" id="lesson-run-walkthrough">Выполнить сценарий по-настоящему</button>
        <span class="muted" style="font-size:12.5px">система создаст настоящий заказ и покажет трассировку</span>
      </div>
      <div id="lesson-walkthrough"></div>
    </div>

    <div class="request-flow">
      ${REQUEST_STEPS.map((step) => `
        <div class="flow-step ${step.n === openRequestStep ? 'open' : ''}" data-flow="${step.n}">
          <div class="flow-head">
            <span class="flow-num">${step.n}</span>
            <span class="flow-layer">${esc(step.layer)}</span>
            <span class="flow-title">${esc(step.title)}</span>
            <span class="flow-toggle">${step.n === openRequestStep ? '−' : '+'}</span>
          </div>
          <div class="flow-body" ${step.n === openRequestStep ? '' : 'hidden'}>
            <p>${esc(step.text)}</p>
            <div class="code-file" style="margin-top:8px">${esc(step.file)}</div>
            ${step.snippet ? codeBlock(step.snippet) : ''}
          </div>
        </div>`).join('')}
    </div>

    <div class="card">
      <h3>Сколько всего произошло от одного нажатия</h3>
      <div class="stat-row">
        ${[['4', 'HTTP-запроса между сервисами'], ['~12', 'запросов в базу'],
           ['2', 'вызова процедур'], ['2', 'вызова функций'],
           ['3', 'сработавших триггера'], ['5', 'изменённых таблиц'],
           ['1', 'асинхронное событие']].map(([v, t]) => `
          <div class="stat"><div class="stat-value">${v}</div><div class="stat-label">${t}</div></div>`).join('')}
      </div>
      <p class="hint">Это главный аргумент, когда бизнес спрашивает, почему такая простая кнопка делается две недели.</p>
    </div>`;
}

/* ==========================================================================
 * УРОК 5. МЕЖСЕРВИСНОЕ ВЗАИМОДЕЙСТВИЕ — симулятор отказов
 * ========================================================================== */
function renderIntegrationLesson(lesson) {
  const canSimulate = BACKEND_MODE === 'demo';
  return `
    ${lessonHeader(lesson, 'Синхронные и асинхронные вызовы, таймауты, компенсации. И главное — что происходит, когда сосед не отвечает.')}

    <div class="card">
      <h3>Кто кого вызывает</h3>
      <div class="table-wrap">
        <table>
          <tr><th>Кто</th><th>Кого</th><th>Зачем</th><th>Как</th><th>Если сосед не ответит</th></tr>
          <tr><td>order-service</td><td>user-service</td><td>проверить покупателя</td><td><span class="tag sync">синхронно</span></td><td>отказ, заказ не создаётся</td></tr>
          <tr><td>order-service</td><td>product-service</td><td>узнать цену</td><td><span class="tag sync">синхронно</span></td><td>отказ, заказ не создаётся</td></tr>
          <tr><td>order-service</td><td>inventory-service</td><td>резерв товара</td><td><span class="tag sync">синхронно</span></td><td>заказ создан и тут же отменён</td></tr>
          <tr><td>order-service</td><td>user-service</td><td>уведомление о заказе</td><td><span class="tag async">асинхронно</span></td><td>событие ждёт в очереди и уйдёт позже</td></tr>
          <tr><td>product-service</td><td>inventory-service</td><td>остаток для карточки</td><td><span class="tag sync">синхронно</span></td><td>карточка покажется без точного остатка</td></tr>
        </table>
      </div>
    </div>

    <div class="card">
      <h3>🔌 Симулятор отказа</h3>
      ${canSimulate ? `
        <p class="hint">Выключите сервис и попробуйте оформить заказ. Посмотрите, какой код ошибки
        вернётся и что станет с заказом. Индикаторы в шапке страницы тоже покорёжит.</p>
        <div class="sim-switches">
          ${['user-service', 'product-service', 'inventory-service'].map((service) => `
            <label class="switch">
              <input type="checkbox" data-kill="${service}" ${MockBackend.isServiceDown(service) ? 'checked' : ''}>
              <span class="switch-track"><span class="switch-thumb"></span></span>
              <span>Выключить <b>${service}</b></span>
            </label>`).join('')}
        </div>
        <div class="controls" style="margin-top:14px">
          <button class="btn primary" id="sim-order">Попробовать оформить заказ</button>
          <button class="btn" id="sim-reset">Включить все сервисы</button>
        </div>
        <div id="sim-result"></div>` : `
        <p class="hint">Сейчас витрина работает с настоящими сервисами, поэтому симулятор выключен —
        «убивать» живые сервисы кнопкой на странице было бы плохой идеей.</p>
        <p class="hint">Чтобы провести этот опыт на настоящем стенде, остановите сервис командой:</p>
        <pre class="code"><code>docker compose stop inventory-service</code></pre>
        <p class="hint">Либо откройте эту страницу без запущенных сервисов — она перейдёт
        в демо-режим, и симулятор станет доступен.</p>`}
    </div>

    <div class="card">
      <h3>Ошибка соседа ≠ авария соседа</h3>
      <p class="hint">Тонкое место, которое часто делают неправильно.</p>
      <div class="table-wrap">
        <table>
          <tr><th>Что ответил сосед</th><th>Что это значит</th><th>Что отдаём клиенту</th></tr>
          <tr><td><code>422</code> нет товара</td><td>осознанный отказ, система работает правильно</td><td>ту же ошибку и тот же код</td></tr>
          <tr><td><code>404</code> объекта нет</td><td>осознанный отказ</td><td>ту же ошибку</td></tr>
          <tr><td><code>500</code>, таймаут, нет связи</td><td>авария</td><td><code>502 UPSTREAM_SERVICE_ERROR</code></td></tr>
        </table>
      </div>
      <div class="qa-box" style="margin-top:12px">
        Если не различать, покупатель увидит «сервис недоступен» вместо «нет в наличии» —
        и пойдёт писать в поддержку вместо того, чтобы выбрать другой товар.
      </div>
      ${codeBlock('http-errors')}
    </div>

    <div class="card">
      <h3>Три вещи, которые нужны каждому межсервисному вызову</h3>
      ${codeBlock('http-client')}
    </div>

    <div class="card">
      <h3>Асинхронное взаимодействие: шаблон Outbox</h3>
      <p class="hint">Заказ оплачен, надо отправить письмо. Если отправлять сразу и сервис писем лежит —
      либо теряем письмо, либо не можем завершить оплату. Оба варианта плохие.</p>
      <div class="outbox-flow">
        <div class="ob-step"><b>1</b> Процедура меняет статус <i>и в той же транзакции</i> кладёт событие в таблицу outbox</div>
        <div class="layer-arrow">↓</div>
        <div class="ob-step"><b>2</b> Покупатель получает ответ — он не ждёт письма</div>
        <div class="layer-arrow">↓</div>
        <div class="ob-step"><b>3</b> Джоба раз в 5 секунд забирает событие и отправляет в user-service</div>
        <div class="layer-arrow">↓</div>
        <div class="ob-step"><b>4</b> Не получилось — попробует снова. После 5 неудач событие уходит в FAILED</div>
      </div>
      <div class="controls" style="margin-top:14px">
        <button class="btn" data-jump='{"tab":"orders","label":""}'>Посмотреть очередь событий</button>
      </div>
      ${codeBlock('outbox')}
    </div>

    <div class="card">
      <h3>Чек-лист аналитика для описания интеграции</h3>
      <ul class="check-list">
        <li>Кто кого вызывает и по какому адресу</li>
        <li>Синхронно или асинхронно</li>
        <li>Таймаут — сколько ждём ответ</li>
        <li>Повторы — сколько раз и с какой паузой</li>
        <li>Идемпотентность — безопасно ли повторить операцию</li>
        <li>Что делать при отказе: ошибка, деградация или отложить</li>
        <li>Компенсация — что откатываем, если следующий шаг не удался</li>
        <li>Что видит пользователь при каждом виде отказа</li>
        <li>Как отслеживать — request_id, логи, метрики</li>
      </ul>
    </div>`;
}

async function runFailureSimulation() {
  const box = el('sim-result');
  box.innerHTML = '<p class="muted">Оформляем заказ…</p>';
  try {
    const order = await api('order', '/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        user_id: 1, items: [{ product_id: 1, qty: 1 }],
        delivery_address: 'Симулятор отказов, д. 1',
      }),
    });
    box.innerHTML = `<div class="success-box">
      Все сервисы на месте — заказ №${order.id} создан, статус <b>${order.status}</b>.
      Выключите какой-нибудь сервис и попробуйте снова.</div>`;
  } catch (error) {
    const orders = await api('order', '/api/orders?limit=1').catch(() => []);
    const last = orders[0];
    box.innerHTML = '';
    showError(box, error);
    box.insertAdjacentHTML('beforeend', `
      <div class="qa-box" style="margin-top:12px">
        <b>Что произошло:</b> ${error.status === 502
          ? 'сосед не ответил — это авария, поэтому код 502 UPSTREAM_SERVICE_ERROR, а не бизнес-ошибка.'
          : 'сосед ответил осознанным отказом, и его код пробросили клиенту без искажения.'}
        ${last && last.status === 'CANCELLED' ? `<br><br><b>Компенсация сработала:</b>
          заказ №${last.id} создан и тут же отменён с причиной «${esc(last.cancelled_reason || '')}».
          Он не остался «висяком».` : ''}
      </div>`);
  }
}

/* ==========================================================================
 * УРОК 6. БАЗА ДАННЫХ — интерактивная схема
 * ========================================================================== */
let dbView = 'tables';
let dbSelected = null;

function renderDatabaseLesson(lesson) {
  const tables = DB_SCHEMA.tables.filter((t) => t.kind === 'table');
  const views = DB_SCHEMA.tables.filter((t) => t.kind === 'view');
  const functions = DB_SCHEMA.routines.filter((r) => r.kind === 'function');
  const procedures = DB_SCHEMA.routines.filter((r) => r.kind === 'procedure');
  const triggers = DB_SCHEMA.tables.flatMap((t) =>
    t.triggers.map((g) => ({ ...g, table: `${t.schema}.${t.name}` })));

  return `
    ${lessonHeader(lesson, 'Настоящая структура базы, выгруженная из работающего PostgreSQL. Нажимайте на объекты — увидите колонки, ключи, ограничения и исходный код.')}

    <div class="stat-row">
      ${[[DB_SCHEMA.schemas.length, 'схем'], [tables.length, 'таблиц'], [views.length, 'представлений'],
         [functions.length, 'функций'], [procedures.length, 'процедур'], [triggers.length, 'триггеров'],
         [DB_SCHEMA.foreign_keys.length, 'внешних ключей']].map(([v, t]) => `
        <div class="stat"><div class="stat-value">${v}</div><div class="stat-label">${t}</div></div>`).join('')}
    </div>

    <div class="card">
      <h3>Схемы: кто чем владеет</h3>
      <p class="hint">Схема — это «папка» внутри базы. Правило владения: в схему <code>order_svc</code>
      пишет только order-service. Нужен статус заказа — спрашивают по API, а не лезут в чужую таблицу.</p>
      <div class="schema-grid">
        ${DB_SCHEMA.schemas.map((s) => {
          const count = DB_SCHEMA.tables.filter((t) => t.schema === s.name).length;
          return `
            <div class="schema-card">
              <div class="schema-name">${esc(s.name)}</div>
              <div class="schema-owner">владелец: <b>${esc(s.owner)}</b></div>
              <div class="hint">${esc(s.description)}</div>
              <div class="chip" style="margin-top:8px">${count} объектов</div>
            </div>`;
        }).join('')}
      </div>
    </div>

    <div class="db-tabs">
      ${[['tables', `Таблицы (${tables.length})`], ['views', `Представления (${views.length})`],
         ['functions', `Функции (${functions.length})`], ['procedures', `Процедуры (${procedures.length})`],
         ['triggers', `Триггеры (${triggers.length})`], ['fk', `Связи (${DB_SCHEMA.foreign_keys.length})`]]
        .map(([id, label]) => `<button class="db-tab ${dbView === id ? 'active' : ''}" data-dbview="${id}">${label}</button>`).join('')}
    </div>

    <div id="db-content">${renderDbView()}</div>`;
}

function renderDbView() {
  if (dbView === 'functions' || dbView === 'procedures') {
    const kind = dbView === 'functions' ? 'function' : 'procedure';
    const items = DB_SCHEMA.routines.filter((r) => r.kind === kind);
    const selected = items.find((r) => `${r.schema}.${r.name}` === dbSelected) || items[0];
    return `
      <div class="explorer">
        <div class="explorer-nav">
          ${items.map((r) => `
            <button class="tree-item ${r === selected ? 'active' : ''}" data-dbitem="${esc(r.schema)}.${esc(r.name)}">
              <span class="tree-icon">${kind === 'function' ? 'ƒ' : '⚙'}</span>
              <span class="tree-path">${esc(r.schema)}.${esc(r.name)}</span>
            </button>`).join('')}
        </div>
        <div class="explorer-body">
          <h3>${esc(selected.schema)}.${esc(selected.name)}</h3>
          <p>${esc(selected.comment || 'Комментарий не задан')}</p>
          <div class="kv"><span>Аргументы</span><code>${esc(selected.arguments || '—')}</code></div>
          <div class="kv"><span>Возвращает</span><code>${esc(selected.returns)}</code></div>
          <div class="kv"><span>Как вызвать</span><code>${kind === 'function'
            ? `SELECT ${selected.schema}.${selected.name}(...)`
            : `CALL ${selected.schema}.${selected.name}(...)`}</code></div>
          <div class="qa-box">
            ${kind === 'function'
              ? '<b>Функция</b> возвращает значение и вызывается через SELECT — её можно подставить прямо внутрь запроса.'
              : '<b>Процедура</b> ничего не возвращает, вызывается через CALL и меняет данные. Внутрь SELECT её вставить нельзя.'}
          </div>
          <div class="code-card">
            <div class="code-head"><span class="code-file">тело на языке ${esc(selected.language)}</span></div>
            <pre class="code"><code>${esc((selected.source || '').trim())}</code></pre>
          </div>
        </div>
      </div>`;
  }

  if (dbView === 'triggers') {
    const triggers = DB_SCHEMA.tables.flatMap((t) =>
      t.triggers.map((g) => ({ ...g, table: `${t.schema}.${t.name}` })));
    return `
      <div class="card">
        <p class="hint">Триггер — правило «когда с таблицей происходит X, автоматически сделай Y».
        <b>Главное для аналитика:</b> эта логика не видна в коде сервисов. Поиск по коду её не находит.</p>
        ${triggers.map((t) => `
          <div class="trigger-card">
            <div class="trigger-name">⚡ ${esc(t.name)}</div>
            <div class="code-file">на таблице ${esc(t.table)}</div>
            <p class="hint">${esc(t.function_comment || 'Описание не задано')}</p>
            <pre class="code small"><code>${esc(t.definition)}</code></pre>
          </div>`).join('')}
      </div>`;
  }

  if (dbView === 'fk') {
    return `
      <div class="card">
        <p class="hint">Внешний ключ связывает таблицы и не даёт создать «висячие» ссылки.
        Обратите внимание: связей между схемами разных сервисов здесь <b>нет</b> — и это осознанно.
        <code>order_svc.orders.user_id</code> ссылается на пользователя из другого сервиса,
        но внешнего ключа не имеет: это чужие данные, их целостность обеспечивается по API.</p>
        <div class="table-wrap">
          <table>
            <tr><th>Из таблицы</th><th>В таблицу</th><th>Определение</th></tr>
            ${DB_SCHEMA.foreign_keys.map((fk) => `
              <tr>
                <td><code>${esc(fk.from_schema)}.${esc(fk.from_table)}</code></td>
                <td><code>${esc(fk.to_schema)}.${esc(fk.to_table)}</code></td>
                <td class="muted" style="font-size:12px">${esc(fk.definition)}</td>
              </tr>`).join('')}
          </table>
        </div>
      </div>`;
  }

  // Таблицы и представления
  const kind = dbView === 'views' ? 'view' : 'table';
  const items = DB_SCHEMA.tables.filter((t) => t.kind === kind);
  const selected = items.find((t) => `${t.schema}.${t.name}` === dbSelected) || items[0];

  const constraintLabel = { p: 'Первичный ключ', f: 'Внешний ключ', c: 'Проверка (CHECK)', u: 'Уникальность' };

  return `
    <div class="explorer">
      <div class="explorer-nav">
        ${DB_SCHEMA.schemas.map((schema) => {
          const inSchema = items.filter((t) => t.schema === schema.name);
          if (!inSchema.length) return '';
          return `
            <div class="nav-group">${esc(schema.name)}</div>
            ${inSchema.map((t) => `
              <button class="tree-item ${t === selected ? 'active' : ''}" data-dbitem="${esc(t.schema)}.${esc(t.name)}">
                <span class="tree-icon">${kind === 'view' ? '👁' : '▦'}</span>
                <span class="tree-path">${esc(t.name)}</span>
                <span class="muted" style="margin-left:auto;font-size:11px">${t.row_count ?? ''}</span>
              </button>`).join('')}`;
        }).join('')}
      </div>

      <div class="explorer-body">
        <h3>${esc(selected.schema)}.${esc(selected.name)}</h3>
        <p>${esc(selected.comment || 'Комментарий не задан')}</p>
        ${selected.row_count !== null ? `<div class="chip">строк сейчас: ${selected.row_count}</div>` : ''}

        <h4 class="sub">Колонки</h4>
        <div class="table-wrap">
          <table>
            <tr><th>Поле</th><th>Тип</th><th>Обяз.</th><th>По умолчанию</th><th>Комментарий</th></tr>
            ${selected.columns.map((c) => `
              <tr>
                <td><code>${esc(c.name)}</code>${c.is_generated ? ' <span class="chip">вычисляемое</span>' : ''}</td>
                <td class="muted">${esc(c.type)}</td>
                <td>${c.not_null ? '<b>да</b>' : '<span class="muted">нет</span>'}</td>
                <td class="muted" style="font-size:12px">${esc(c.default_value || '')}</td>
                <td class="muted" style="font-size:12px">${esc(c.comment || '')}</td>
              </tr>`).join('')}
          </table>
        </div>

        ${selected.constraints && selected.constraints.length ? `
          <h4 class="sub">Ограничения</h4>
          <div class="table-wrap">
            <table>
              <tr><th>Вид</th><th>Имя</th><th>Правило</th></tr>
              ${selected.constraints.map((c) => `
                <tr>
                  <td>${constraintLabel[c.kind] || c.kind}</td>
                  <td><code style="font-size:11.5px">${esc(c.name)}</code></td>
                  <td class="muted" style="font-size:12px">${esc(c.definition)}</td>
                </tr>`).join('')}
            </table>
          </div>` : ''}

        ${selected.indexes && selected.indexes.length ? `
          <h4 class="sub">Индексы</h4>
          <p class="hint">Индекс — «оглавление» таблицы. Без него поиск заставляет базу читать её целиком.</p>
          ${selected.indexes.map((i) => `<pre class="code small"><code>${esc(i.definition)}</code></pre>`).join('')}` : ''}

        ${selected.triggers && selected.triggers.length ? `
          <h4 class="sub">Триггеры на этой таблице</h4>
          <p class="hint">Это логика, которой НЕТ в коде сервисов.</p>
          ${selected.triggers.map((t) => `
            <div class="trigger-card">
              <div class="trigger-name">⚡ ${esc(t.name)}</div>
              <p class="hint">${esc(t.function_comment || '')}</p>
              <pre class="code small"><code>${esc(t.definition)}</code></pre>
            </div>`).join('')}` : ''}

        ${selected.definition ? `
          <h4 class="sub">Запрос представления</h4>
          <p class="hint">Представление не хранит данные — оно каждый раз выполняет этот запрос заново.</p>
          <pre class="code small"><code>${esc(selected.definition)}</code></pre>` : ''}
      </div>
    </div>`;
}

/* ==========================================================================
 * УРОК 7. API И SWAGGER — коды ошибок с воспроизведением
 * ========================================================================== */
const ERROR_CASES = [
  { code: 'REQUEST_SCHEMA_INVALID', http: 400, when: 'Тело запроса не соответствует схеме: нет обязательного поля, неверный тип',
    repro: { service: 'order', path: '/api/orders', method: 'POST', body: { user_id: 1, items: [{ product_id: 1, qty: 1 }], delivery_address: 'кв' } } },
  { code: 'VALIDATION_ERROR', http: 400, when: 'Данные пришли правильной структуры, но нарушают правило формата или лимит',
    repro: { service: 'order', path: '/api/orders', method: 'POST', body: { user_id: 1, items: [{ product_id: 1, qty: 50 }], delivery_address: 'Москва, Ленина 1' } } },
  { code: 'NOT_FOUND', http: 404, when: 'Объекта не существует',
    repro: { service: 'order', path: '/api/orders/999999', method: 'GET' } },
  { code: 'CONFLICT', http: 409, when: 'Действие противоречит текущему состоянию: email занят, пользователь уже подтверждён',
    repro: { service: 'user', path: '/api/users/register', method: 'POST', body: { email: 'demo@example.com', phone: '+79990000009', full_name: 'Повтор Почты', password: 'demo12345' } } },
  { code: 'BUSINESS_RULE_VIOLATED', http: 422, when: 'Запрос корректен, но выполнить его нельзя по бизнес-причине',
    repro: { service: 'order', path: '/api/orders', method: 'POST', body: { user_id: 1, items: [{ product_id: 6, qty: 5 }], delivery_address: 'Москва, Ленина 1' } } },
  { code: 'UPSTREAM_SERVICE_ERROR', http: 502, when: 'Соседний сервис недоступен — это авария, а не отказ',
    repro: null },
];

function renderApiLesson(lesson) {
  return `
    ${lessonHeader(lesson, 'Контракт сервиса: адреса, методы, поля, коды ответов. Ошибки можно вызвать прямо отсюда и посмотреть, что вернётся.')}

    <div class="card">
      <h3>Коды ответов, которые использует система</h3>
      <p class="hint">Нажмите «Вызвать», чтобы получить эту ошибку по-настоящему и увидеть тело ответа.</p>
      <div class="table-wrap">
        <table>
          <tr><th>Код ошибки</th><th>HTTP</th><th>Когда возникает</th><th></th></tr>
          ${ERROR_CASES.map((e, i) => `
            <tr>
              <td><code>${e.code}</code></td>
              <td><b>${e.http}</b></td>
              <td class="muted" style="font-size:12.5px">${esc(e.when)}</td>
              <td>${e.repro ? `<button class="btn small" data-repro="${i}">Вызвать</button>`
                             : '<span class="muted" style="font-size:12px">урок про интеграции</span>'}</td>
            </tr>`).join('')}
        </table>
      </div>
      <div id="repro-result"></div>
    </div>

    <div class="card">
      <h3>Разница между 400 и 422 — из-за неё чаще всего спорят</h3>
      <div class="two-cols">
        <div class="qa-box"><b>400 Bad Request</b><br>
          Запрос сформирован неправильно: нет обязательного поля, строка вместо числа.
          Такой запрос нельзя даже начать обрабатывать.<br><br>
          <i>Исправляет разработчик фронтенда.</i></div>
        <div class="qa-box"><b>422 Unprocessable Entity</b><br>
          Запрос правильный, но выполнить его нельзя: товара не хватает, заказ уже отменён.<br><br>
          <i>Объясняют пользователю.</i></div>
      </div>
    </div>

    <div class="card">
      <h3>Откуда Swagger берёт тексты</h3>
      <p class="hint">Документация строится из кода автоматически, поэтому не бывает ситуации
      «в документации одно, в системе другое».</p>
      ${codeBlock('routes')}
      ${codeBlock('models')}
      <div class="qa-box">
        <b>Практический вывод:</b> текст, который вы напишете в требованиях, может попасть в эти
        два места дословно. Договоритесь с командой, что описания ручек пишете вы — тогда
        документация всегда будет актуальной.
      </div>
    </div>

    <div class="card">
      <h3>Соглашения об именовании</h3>
      <div class="table-wrap">
        <table>
          <tr><th>Правило</th><th>Хорошо</th><th>Плохо</th></tr>
          <tr><td>Существительные во множественном числе</td><td><code>/api/orders</code></td><td><code>/api/getOrder</code></td></tr>
          <tr><td>Действие выражает метод</td><td><code>POST /api/orders</code></td><td><code>POST /api/createOrder</code></td></tr>
          <tr><td>Идентификатор — часть пути</td><td><code>/api/orders/42</code></td><td><code>/api/orders?id=42</code></td></tr>
          <tr><td>Фильтры — параметры запроса</td><td><code>/api/products?category=home</code></td><td><code>/api/productsByCategory/home</code></td></tr>
          <tr><td>Служебные ручки отдельно</td><td><code>/internal/inventory/reserve</code></td><td>всё вперемешку</td></tr>
        </table>
      </div>
    </div>

    <div class="card">
      <h3>Публичное и служебное API</h3>
      <div class="two-cols">
        <div class="qa-box"><b><code>/api/*</code> — публичное</b><br>
          Вызывает браузер и мобильное приложение. Контракт ломать нельзя.<br>
          Отдаёт всё, что нужно интерфейсу.</div>
        <div class="qa-box"><b><code>/internal/*</code> — служебное</b><br>
          Вызывают только соседние сервисы. Менять можно по договорённости двух команд.<br>
          Отдаёт ровно то, что нужно вызывающему.</div>
      </div>
      <p class="hint" style="margin-top:12px">Пример: <code>GET /api/products/1</code> отдаёт полную
      карточку товара, а <code>GET /internal/products/1/price</code> — только название и цену,
      потому что order-service больше ничего не нужно.</p>
    </div>`;
}

async function reproduceError(index) {
  const box = el('repro-result');
  const example = ERROR_CASES[index];
  box.innerHTML = '<p class="muted">Выполняем запрос…</p>';

  const options = { method: example.repro.method };
  if (example.repro.body) options.body = JSON.stringify(example.repro.body);

  try {
    const data = await api(example.repro.service, example.repro.path, options);
    box.innerHTML = `<div class="success-box">Запрос неожиданно прошёл успешно:
      <pre class="code small"><code>${esc(JSON.stringify(data, null, 2).slice(0, 600))}</code></pre></div>`;
  } catch (error) {
    box.innerHTML = `
      <div class="muted" style="font-size:12.5px;margin-top:12px">
        Отправлено: <code>${example.repro.method} ${esc(example.repro.path)}</code>
        ${example.repro.body ? `<pre class="code small"><code>${esc(JSON.stringify(example.repro.body, null, 2))}</code></pre>` : ''}
      </div>`;
    showError(box, error);
  }
}

/* ==========================================================================
 * УРОК 8. DEVTOOLS
 * ========================================================================== */
function renderDevtoolsLesson(lesson) {
  return `
    ${lessonHeader(lesson, 'Смотрим на систему глазами браузера. Всё, что нужно, встроено в Chrome и Edge — ставить ничего не надо.')}

    <div class="card">
      <h3>Попробуйте прямо сейчас</h3>
      <ol class="numbered">
        <li>Нажмите <kbd>F12</kbd> — откроются инструменты разработчика</li>
        <li>Перейдите на вкладку <b>Network</b></li>
        <li>Включите <b>Preserve log</b> и <b>Disable cache</b></li>
        <li>Выберите фильтр <b>Fetch/XHR</b> — останутся только запросы к API</li>
        <li>Нажмите кнопку ниже и смотрите, что появится в списке</li>
      </ol>
      <div class="controls">
        <button class="btn primary" id="dev-make-request">Сделать запрос к каталогу</button>
        <button class="btn" id="dev-make-order">Оформить заказ (4 сервиса)</button>
      </div>
      <div id="dev-result"></div>
    </div>

    <div class="card">
      <h3>Что искать в разобранном запросе</h3>
      <div class="table-wrap">
        <table>
          <tr><th>Вкладка</th><th>Что там</th><th>Зачем аналитику</th></tr>
          <tr><td><b>Headers</b></td><td>адрес, метод, код ответа, заголовки</td><td>найти <code>x-request-id</code> и пройти по нему в трассировку</td></tr>
          <tr><td><b>Payload</b></td><td>что отправил браузер</td><td>увидеть, что цену клиент НЕ присылает</td></tr>
          <tr><td><b>Preview</b></td><td>ответ в виде дерева</td><td>проверить состав полей ответа</td></tr>
          <tr><td><b>Timing</b></td><td>из чего сложилось время</td><td>понять, где теряется время: на сервере или в сети</td></tr>
        </table>
      </div>
      <div class="qa-box" style="margin-top:12px">
        <b>TTFB (Waiting)</b> — это время работы бэкенда. Когда пользователь говорит
        «долго грузится», именно TTFB показывает, где именно долго.
      </div>
    </div>

    <div class="card warn-card">
      <h3>Ошибка CORS — самая частая непонятная ошибка</h3>
      <pre class="code small"><code>Access to fetch at 'http://localhost:8002/api/products' from origin
'http://localhost:8080' has been blocked by CORS policy</code></pre>
      <p><b>Что произошло:</b> страница загружена с адреса <code>:8080</code>, а запрос идёт
      на <code>:8002</code>. Браузер считает это «другим источником» и блокирует — это защита
      от того, чтобы чужой сайт не дёргал ваш банк от вашего имени.</p>
      <p style="margin-top:8px"><b>Как решается:</b> сервер явно разрешает такие обращения
      заголовком <code>Access-Control-Allow-Origin</code>.</p>
      <p style="margin-top:8px"><b>Для требований:</b> на проде перечисляют конкретные домены.
      Разрешать всё подряд нельзя.</p>
    </div>

    <div class="card">
      <h3>Полезный приём: скопировать запрос</h3>
      <p class="hint">Правой кнопкой на запросе → <b>Copy</b> → <b>Copy as cURL</b>.
      Получите готовую команду, которую можно приложить к задаче со словами
      «вот запрос, который падает». Это экономит разработчику полчаса.</p>
    </div>`;
}

/* ==========================================================================
 * УРОК 9. GIT
 * ========================================================================== */
const GIT_STAGES = [
  { icon: '📝', title: 'Задача (Issue)', who: 'аналитик',
    text: 'Описано требование: что проверять, какой код ошибки, какой текст увидит пользователь.' },
  { icon: '🌿', title: 'Ветка', who: 'разработчик',
    text: 'Отдельная линия разработки: feature/ORD-142-order-limit. Пока идёт работа, основная версия не меняется.' },
  { icon: '💾', title: 'Коммиты', who: 'разработчик',
    text: 'Сохранённые изменения с описанием «зачем», а не «что». Плохо: «исправил файл». Хорошо: «добавлена проверка лимита суммы заказа».' },
  { icon: '🔀', title: 'Merge Request / Pull Request', who: 'разработчик',
    text: 'Предложение влить ветку в основную. Заполняется по шаблону, ревьюеры назначаются автоматически по CODEOWNERS.' },
  { icon: '🤖', title: 'Пайплайн (CI)', who: 'автоматика',
    text: 'Линтер, проверка миграций базы на чистом Postgres, дымовой тест. Красный пайплайн = задача не готова к приёмке.' },
  { icon: '👀', title: 'Ревью', who: 'аналитик и коллеги',
    text: 'Аналитик проверяет: код ошибки и текст совпадают с требованием, контракт API не сломан.' },
  { icon: '✅', title: 'Merge', who: 'ревьюер',
    text: 'Изменения вливаются в основную ветку.' },
  { icon: '🚀', title: 'Выкладка', who: 'автоматика и человек',
    text: 'На тестовый стенд автоматически, в прод — кнопкой. Это место, где обычно требуется согласование.' },
];

function renderGitLesson(lesson) {
  return `
    ${lessonHeader(lesson, 'Аналитик не пишет код, но живёт в репозитории: читает изменения, согласовывает контракты, ведёт документацию рядом с кодом.')}

    <div class="card">
      <h3>Три разные вещи, которые часто путают</h3>
      <div class="schema-grid">
        <div class="schema-card"><div class="schema-name">Git</div>
          <div class="hint">Программа для хранения истории изменений файлов. Работает у вас на компьютере.</div></div>
        <div class="schema-card"><div class="schema-name">GitHub</div>
          <div class="hint">Сайт, где репозитории хранятся в интернете, плюс задачи, обсуждения, CI.</div></div>
        <div class="schema-card"><div class="schema-name">GitLab</div>
          <div class="hint">То же самое, но другая компания. Чаще ставят внутри организации, на своих серверах.</div></div>
      </div>
      <div class="qa-box" style="margin-top:14px">
        <b>Главное отличие в терминах:</b> GitHub — <b>Pull Request</b>, GitLab — <b>Merge Request</b>.
        Смысл одинаковый: «я сделал изменения, посмотрите и влейте их».
      </div>
    </div>

    <div class="card">
      <h3>Жизнь одной задачи</h3>
      <div class="git-flow">
        ${GIT_STAGES.map((stage, i) => `
          <div class="git-stage">
            <div class="git-icon">${stage.icon}</div>
            <div>
              <div class="git-title">${esc(stage.title)} <span class="chip">${esc(stage.who)}</span></div>
              <p class="hint">${esc(stage.text)}</p>
            </div>
          </div>
          ${i < GIT_STAGES.length - 1 ? '<div class="layer-arrow">↓</div>' : ''}`).join('')}
      </div>
    </div>

    <div class="card">
      <h3>Файлы, которые аналитик должен уметь читать</h3>
      <div class="table-wrap">
        <table>
          <tr><th>Файл</th><th>Что из него узнаёте</th></tr>
          <tr><td><code>.gitlab-ci.yml</code> / <code>.github/workflows/</code></td>
              <td>какие проверки в команде обязательны. Если ваше требование нельзя проверить автотестом — оно рано или поздно сломается незаметно</td></tr>
          <tr><td><code>CODEOWNERS</code></td>
              <td>карта ответственности: кто владеет какой папкой. Закрепите за собой <code>docs/</code> — и изменения в требованиях не пройдут мимо вас</td></tr>
          <tr><td>шаблон MR/PR</td>
              <td>какие вопросы задаются автору. Самый важный пункт — «Изменения в контракте API»</td></tr>
          <tr><td><code>.gitignore</code></td>
              <td>что НЕ хранится в репозитории. Пароли — никогда</td></tr>
        </table>
      </div>
    </div>

    <div class="card">
      <h3>Команды для чтения, полезные всем</h3>
      <pre class="code"><code>git log --oneline -20                       # последние 20 изменений
git log --oneline -- services/order-service # история конкретной папки
git blame database/schema/06_procedures.sql # кто и когда написал каждую строку
git show &lt;хеш коммита&gt;                      # что именно изменил этот коммит</code></pre>
      <div class="qa-box">
        <code>git blame</code> — недооценённый инструмент аналитика. Нашли странное правило
        в коде — посмотрите, кто и когда его добавил, и найдите задачу.
      </div>
    </div>`;
}

/* ==========================================================================
 * СБОРКА И СОБЫТИЯ
 * ========================================================================== */
const RENDERERS = {
  why: renderWhyLesson,
  start: renderStartLesson,
  structure: renderStructureLesson,
  search: renderSearchLesson,
  request: renderRequestLesson,
  integration: renderIntegrationLesson,
  database: renderDatabaseLesson,
  api: renderApiLesson,
  devtools: renderDevtoolsLesson,
  git: renderGitLesson,
};

function renderLessonNav() {
  el('lesson-nav').innerHTML = LESSONS.map((lesson, i) => `
    <button class="lesson-link ${lesson.id === currentLesson ? 'active' : ''}" data-lesson="${lesson.id}">
      <span class="lesson-num">${i + 1}</span>
      <span class="lesson-icon">${lesson.icon}</span>
      <span>${esc(lesson.title)}</span>
    </button>`).join('');
}

function renderLesson() {
  const lesson = LESSONS.find((l) => l.id === currentLesson);
  const body = el('lesson-body');
  body.innerHTML = RENDERERS[lesson.id](lesson);
  renderLessonNav();
  if (typeof body.scrollIntoView === 'function') {
    body.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function openLesson(id) {
  currentLesson = id;
  const tab = document.querySelector('.tab[data-tab="lessons"]');
  if (!tab.classList.contains('active')) tab.click();
  renderLesson();
}

/* --- Единый обработчик кликов внутри учебника --------------------------- */
el('tab-lessons').addEventListener('click', async (event) => {
  const target = event.target;

  const link = target.closest('[data-lesson]');
  if (link) { currentLesson = link.dataset.lesson; renderLesson(); return; }

  const jump = target.closest('[data-jump]');
  if (jump) {
    const action = JSON.parse(jump.dataset.jump);
    if (action.lesson) openLesson(action.lesson);
    else if (action.tab) openTab(action.tab);
    return;
  }

  const check = target.closest('[data-check]');
  if (check) {
    const n = Number(check.dataset.check);
    const done = JSON.parse(localStorage.getItem('lesson-start-progress') || '[]');
    const next = done.includes(n) ? done.filter((x) => x !== n) : [...done, n];
    localStorage.setItem('lesson-start-progress', JSON.stringify(next));
    renderLesson();
    return;
  }

  const node = target.closest('[data-node]');
  if (node) { selectedNode = node.dataset.node; renderLesson(); return; }

  const whyGroupBtn = target.closest('[data-whygroup]');
  if (whyGroupBtn) { whyGroup = whyGroupBtn.dataset.whygroup; whyOpen = null; renderLesson(); return; }

  const whyHead = target.closest('[data-why]');
  if (whyHead) {
    const index = Number(whyHead.dataset.why);
    whyOpen = whyOpen === index ? null : index;
    renderLesson();
    return;
  }

  const demoBtn = target.closest('[data-demo]');
  if (demoBtn) {
    demoBtn.classList.add('is-loading');
    await runDemo(Number(demoBtn.dataset.demo), demoBtn.dataset.part);
    demoBtn.classList.remove('is-loading');
    return;
  }

  const flow = target.closest('.flow-head');
  if (flow) {
    const step = Number(flow.parentElement.dataset.flow);
    openRequestStep = openRequestStep === step ? -1 : step;
    renderLesson();
    return;
  }

  const dbTab = target.closest('[data-dbview]');
  if (dbTab) { dbView = dbTab.dataset.dbview; dbSelected = null; el('db-content').innerHTML = renderDbView(); renderDbTabs(); return; }

  const dbItem = target.closest('[data-dbitem]');
  if (dbItem) { dbSelected = dbItem.dataset.dbitem; el('db-content').innerHTML = renderDbView(); return; }

  const searchChip = target.closest('[data-search]');
  if (searchChip) { el('search-input').value = searchChip.dataset.search; runSearch(searchChip.dataset.search); return; }

  if (target.closest('#search-run')) { runSearch(el('search-input').value); return; }

  const repro = target.closest('[data-repro]');
  if (repro) { reproduceError(Number(repro.dataset.repro)); return; }

  const kill = target.closest('[data-kill]');
  if (kill) {
    MockBackend.setServiceDown(kill.dataset.kill, kill.checked);
    toast(kill.checked ? 'Сервис выключен' : 'Сервис включён', kill.dataset.kill,
          kill.checked ? 'err' : 'ok');
    checkHealth();
    return;
  }

  if (target.closest('#sim-order')) { runFailureSimulation(); return; }

  if (target.closest('#sim-reset')) {
    ['user-service', 'product-service', 'inventory-service'].forEach((s) => MockBackend.setServiceDown(s, false));
    renderLesson();
    checkHealth();
    toast('Все сервисы включены', '', 'ok');
    return;
  }

  if (target.closest('#lesson-run-walkthrough')) {
    const box = el('lesson-walkthrough');
    box.innerHTML = '<p class="muted">Выполняем…</p>';
    await runWalkthroughInto(box, false);
    return;
  }

  if (target.closest('#dev-make-request')) {
    await api('product', '/api/products');
    el('dev-result').innerHTML = `<div class="success-box">Запрос отправлен.
      В DevTools → Network появилась строка <code>products</code> с адресом
      <code>localhost:8002</code>. Обратите внимание на порт — это сервис товаров.</div>`;
    return;
  }

  if (target.closest('#dev-make-order')) {
    const box = el('dev-result');
    try {
      const order = await api('order', '/api/orders', {
        method: 'POST',
        body: JSON.stringify({ user_id: 1, items: [{ product_id: 3, qty: 1 }],
                               delivery_address: 'Проверка DevTools, д. 1' }),
      });
      box.innerHTML = `<div class="success-box">
        Создан заказ №${order.id}. В DevTools найдите запрос <code>orders</code>,
        откройте <b>Headers</b> и найдите заголовок ответа <code>x-request-id</code>.<br>
        Его значение: <code>${esc(lastRequestId)}</code> — вставьте во вкладку «Трассировка».</div>`;
    } catch (error) { showError(box, error); }
    return;
  }
});

function renderDbTabs() {
  document.querySelectorAll('[data-dbview]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.dbview === dbView);
  });
}

el('lesson-nav').addEventListener('click', (event) => {
  const link = event.target.closest('[data-lesson]');
  if (link) { currentLesson = link.dataset.lesson; renderLesson(); }
});

document.addEventListener('keydown', (event) => {
  const active = document.activeElement;
  if (event.key !== 'Enter' || !active) return;
  if (active.id === 'search-input') runSearch(el('search-input').value);
});

// Поиск по справочнику — по мере ввода, без нажатия кнопки
el('tab-lessons').addEventListener('input', (event) => {
  if (event.target.id !== 'why-search') return;
  whyQuery = event.target.value;
  whyOpen = null;
  const items = WHY_CATALOG.items.filter(whyMatches);
  // Перерисовываем только список, чтобы не терять фокус в поле поиска
  const cards = items.length
    ? items.map((item) => renderWhyCard(item)).join('')
    : emptyState('🔍', 'Ничего не нашлось', 'Попробуйте другое слово или снимите фильтр по разделу.');
  const first = el('why-search').closest('.card');
  let node = first.nextElementSibling;
  while (node) { const next = node.nextElementSibling; node.remove(); node = next; }
  first.insertAdjacentHTML('afterend', cards);
});

renderLessonNav();
renderLesson();
