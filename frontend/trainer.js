/* =============================================================================
 * ТРЕНАЖЁР СИСТЕМНОГО АНАЛИТИКА
 * =============================================================================
 * Три режима:
 *   1. Пошаговый разбор — система выполняет настоящий сценарий и объясняет
 *      каждый свой шаг;
 *   2. Задания — вопросы с автоматической проверкой; часть ответов нужно
 *      добывать в коде, в Swagger и в трассировке;
 *   3. Песочница — собрать HTTP-запрос руками и посмотреть ответ.
 *
 * Файл использует функции из app.js: api(), el(), SERVICES.
 * ========================================================================== */

const STORAGE_KEY = 'trainer-progress-v1';

/* --------------------------------------------------------------------------
 * ЗАДАНИЯ
 *
 * Типы проверки:
 *   text   — сравнение с эталонами (регистр и слэши не важны)
 *   choice — выбор варианта
 *   live   — ответ сверяется с настоящими данными системы (функция truth())
 *   trace  — ученик вводит request_id, проверяется реальная трассировка
 * ------------------------------------------------------------------------ */
const TASKS = [

  // ---------- Тема 1: структура проекта ----------
  {
    id: 'struct-1', topic: 'Структура проекта', type: 'text',
    question: 'В каком файле описан сценарий создания заказа — то есть последовательность шагов, а не приём HTTP-запроса и не SQL?',
    placeholder: 'например services/…/….py',
    accept: ['services/order-service/core/order_service.py', 'order-service/core/order_service.py', 'core/order_service.py'],
    hint: 'Бизнес-логика во всех сервисах лежит в папке core/. Ищите сервис, который отвечает за заказы.',
    explain: 'services/order-service/core/order_service.py — здесь метод create_order() расписан по шагам 1..5. Контроллер только принимает запрос, репозиторий только ходит в базу, а «что должно произойти» описано именно в core/.',
  },
  {
    id: 'struct-2', topic: 'Структура проекта', type: 'text',
    question: 'В каком файле сервиса склада написан весь SQL и вызовы процедур базы данных?',
    placeholder: 'путь к файлу',
    accept: ['services/inventory-service/repositories/inventory_repository.py', 'inventory-service/repositories/inventory_repository.py', 'repositories/inventory_repository.py'],
    hint: 'Слой доступа к данным называется репозиторий.',
    explain: 'repositories/inventory_repository.py. Правило проекта: SQL живёт только в repositories/. Если вы ищете, откуда взялось поле в ответе API, — идти нужно туда.',
  },
  {
    id: 'struct-3', topic: 'Структура проекта', type: 'choice',
    question: 'Разработчик говорит: «правило перенесли в валидатор». Что это значит?',
    options: [
      'Правило проверки данных вынесли в отдельный файл validators/, где собраны все такие правила',
      'Правило перенесли в базу данных',
      'Правило теперь проверяется на фронтенде',
      'Правило удалили',
    ],
    answer: 0,
    hint: 'Посмотрите services/user-service/validators/user_validator.py',
    explain: 'Валидатор — место, где собраны правила проверки входящих данных. Каждый метод там обычно соответствует строчке из раздела «Проверки» ваших требований.',
  },
  {
    id: 'struct-4', topic: 'Структура проекта', type: 'choice',
    question: 'Вам нужно быстро понять, какие вообще ручки есть у незнакомого сервиса. Куда смотреть в первую очередь?',
    options: [
      'В папку routes/ или в Swagger на /docs',
      'В папку models/',
      'В файл requirements.txt',
      'В логи сервиса',
    ],
    answer: 0,
    hint: 'Нужен список адресов, а не структура данных.',
    explain: 'routes/ — карта адресов сервиса: метод, путь, какой контроллер обрабатывает. Тот же список в готовом виде — Swagger UI по адресу /docs.',
  },

  // ---------- Тема 2: поиск по проекту ----------
  {
    id: 'search-1', topic: 'Поиск по проекту', type: 'text',
    question: 'Какое слово искать по всему проекту (Ctrl+Shift+F), чтобы найти ВСЕ места, где код вызывает процедуры базы данных?',
    placeholder: 'одно слово',
    accept: ['call_procedure', 'call procedure'],
    hint: 'Загляните в libs/common/db.py — там есть метод для вызова процедур.',
    explain: 'call_procedure. Поиск по нему сразу покажет резервирование, списание, снятие резерва и смену статуса заказа. Аналогично call_function найдёт все вызовы функций БД.',
  },
  {
    id: 'search-2', topic: 'Поиск по проекту', type: 'text',
    question: 'Бизнес просит поднять лимит «не более 10 штук одного товара в заказе». В каком файле лежит этот параметр?',
    placeholder: 'путь к файлу',
    accept: ['services/order-service/config/settings.py', 'order-service/config/settings.py', 'config/settings.py'],
    hint: 'Ищите по проекту MAX_QTY_PER_ITEM.',
    explain: 'services/order-service/config/settings.py, константа MAX_QTY_PER_ITEM. Она читается из переменной окружения, поэтому менять её можно без правки кода — и это важный аргумент в разговоре с бизнесом.',
  },
  {
    id: 'search-3', topic: 'Поиск по проекту', type: 'choice',
    question: 'Вы знаете только текст ошибки, который увидел пользователь: «Пользователь заблокирован и не может оформлять заказы». Как быстрее всего найти, где она возникает?',
    options: [
      'Поиск по проекту (Ctrl+Shift+F) по куску текста ошибки',
      'Открывать файлы по одному и читать',
      'Спросить у разработчика',
      'Посмотреть в базе данных',
    ],
    answer: 0,
    hint: 'Тексты ошибок написаны прямо в коде.',
    explain: 'Поиск по фрагменту текста — самый быстрый способ. Приведёт в services/order-service/validators/order_validator.py, метод validate_user_can_order(). Оттуда видно и условие, и код ошибки, и HTTP-статус.',
  },

  // ---------- Тема 3: API ----------
  {
    id: 'api-1', topic: 'API и Swagger', type: 'live',
    question: 'Сколько товаров сейчас доступно к продаже (есть в наличии)? Проверьте через Swagger product-service или вкладку «Каталог».',
    placeholder: 'число',
    truth: async () => (await api('product', '/api/products?only_available=true')).length,
    hint: 'GET /api/products с параметром only_available=true',
    explain: 'Параметр only_available включает фильтр по остатку. Обратите внимание: остаток приходит не из таблицы товаров, а вычисляется функцией БД fn_available_qty = остаток минус резерв. Поэтому число меняется, как только кто-то оформит заказ.',
  },
  {
    id: 'api-2', topic: 'API и Swagger', type: 'text',
    question: 'В каком статусе оказывается заказ сразу после успешного создания?',
    placeholder: 'статус одним словом',
    accept: ['reserved'],
    hint: 'Создайте заказ на витрине и посмотрите на карточку заказа.',
    explain: 'RESERVED. Заказ создаётся в статусе NEW, но после успешного резерва товара процедура sp_change_order_status переводит его в RESERVED. NEW живёт доли секунды — увидеть его можно только в истории статусов.',
  },
  {
    id: 'api-3', topic: 'API и Swagger', type: 'live',
    question: 'Закажите товар №6 в количестве 5 штук (его на складе меньше). Какой машинный код ошибки вернёт система?',
    placeholder: 'код ошибки заглавными буквами',
    truth: async () => {
      try {
        await api('order', '/api/orders', {
          method: 'POST',
          body: JSON.stringify({ user_id: 1, items: [{ product_id: 6, qty: 5 }], delivery_address: 'Проверка тренажёра' }),
        });
        return 'ОШИБКИ НЕ БЫЛО';
      } catch (error) { return error.code; }
    },
    hint: 'Попробуйте оформить такой заказ на витрине и прочитайте красную плашку с ошибкой.',
    explain: 'BUSINESS_RULE_VIOLATED со статусом 422. Важная деталь: ошибку породил inventory-service, но order-service пробросил её клиенту без искажения — потому что это осознанный отказ, а не авария. Если бы склад просто не ответил, код был бы другой: UPSTREAM_SERVICE_ERROR (502).',
  },

  // ---------- Тема 4: база данных ----------
  {
    id: 'db-1', topic: 'База данных', type: 'choice',
    question: 'Чем функция базы данных отличается от процедуры?',
    options: [
      'Функция возвращает значение и вызывается через SELECT; процедура ничего не возвращает, вызывается через CALL и меняет данные',
      'Функция быстрее, процедура медленнее',
      'Разницы нет, это синонимы',
      'Функция пишется на SQL, процедура — на Python',
    ],
    answer: 0,
    hint: 'Посмотрите database/schema/05_functions.sql и 06_procedures.sql',
    explain: 'Функцию можно подставить внутрь запроса: SELECT * FROM products WHERE fn_available_qty(id) > 0. С процедурой так нельзя — её только вызывают: CALL sp_reserve_stock(...). В проекте функции считают (цена, доступный остаток), процедуры меняют (резерв, статус).',
  },
  {
    id: 'db-2', topic: 'База данных', type: 'text',
    question: 'Как называется процедура, которая меняет статус заказа, проверяя допустимость перехода?',
    placeholder: 'имя процедуры',
    accept: ['sp_change_order_status', 'order_svc.sp_change_order_status'],
    hint: 'database/schema/06_procedures.sql',
    explain: 'order_svc.sp_change_order_status. Она делает четыре вещи разом: сверяется со справочником переходов, меняет статус, пишет строку в историю и кладёт событие в outbox. Всё в одной транзакции — поэтому невозможно поменять статус и «забыть» историю.',
  },
  {
    id: 'db-3', topic: 'База данных', type: 'live',
    question: 'Сколько разрешённых переходов статуса описано в статусной модели заказа?',
    placeholder: 'число',
    truth: async () => (await api('order', '/api/orders/meta/status-model')).length,
    hint: 'Вкладка «Заказы» → кнопка «Статусная модель».',
    explain: 'Переходы лежат в таблице order_svc.order_status_transitions — то есть статусная модель это не картинка в документе, а работающие данные. Добавить переход = добавить строку, без изменения кода.',
  },
  {
    id: 'db-4', topic: 'База данных', type: 'choice',
    question: 'Кто заполняет таблицу product_svc.price_history при изменении цены товара?',
    options: [
      'Триггер базы данных — код сервиса про эту таблицу вообще не знает',
      'Контроллер product-service',
      'Фоновая джоба',
      'Фронтенд',
    ],
    answer: 0,
    hint: 'Найдите в database/schema/02_product_svc_tables.sql слово TRIGGER.',
    explain: 'Триггер trg_products_price_history. Это классическая ловушка при анализе: часть логики системы живёт не в коде, а в базе. Поэтому аналитику важно уметь смотреть объекты БД, а не только читать сервисы.',
  },

  // ---------- Тема 5: межсервисное взаимодействие ----------
  {
    id: 'net-1', topic: 'Межсервисное взаимодействие', type: 'trace',
    question: 'Оформите любой заказ на витрине, скопируйте request_id из сообщения об успехе и вставьте сюда. Тренажёр проверит трассировку.',
    placeholder: 'например 5a381b38',
    check: (steps) => {
      const services = new Set(steps.map((s) => s.target_service));
      const ok = ['user-service', 'product-service', 'inventory-service', 'order-service'].every((s) => services.has(s));
      return {
        ok,
        message: ok
          ? `Верно: в трассировке участвуют все четыре сервиса, шагов — ${steps.length}.`
          : `Пока участвуют не все сервисы: ${[...services].join(', ')}. Похоже, это был не запрос создания заказа.`,
      };
    },
    hint: 'request_id также виден в DevTools → Network → заголовок ответа X-Request-Id.',
    explain: 'Один заказ порождает вызовы к трём соседям. Все они связаны одним request_id, который передаётся в заголовке X-Request-Id. Именно так в реальных системах ищут причину проблемы: по одному идентификатору собирают логи всех сервисов.',
  },
  {
    id: 'net-2', topic: 'Межсервисное взаимодействие', type: 'choice',
    question: 'inventory-service выключили. Пользователь оформляет заказ. Что произойдёт?',
    options: [
      'Заказ будет создан, но тут же отменён, а пользователь получит ошибку 502 UPSTREAM_SERVICE_ERROR',
      'Заказ будет создан и останется висеть в статусе NEW',
      'Заказ создастся нормально, товар зарезервируется позже',
      'Упадёт order-service',
    ],
    answer: 0,
    hint: 'Смотрите блок try/except вокруг вызова резерва в core/order_service.py.',
    explain: 'Сработает компенсирующее действие: заказ переводится в CANCELLED, чтобы не остался «висяк», и клиенту возвращается 502. Такое поведение обязательно описывают в требованиях к интеграции — иначе каждый разработчик придумает своё.',
  },
  {
    id: 'net-3', topic: 'Межсервисное взаимодействие', type: 'choice',
    question: 'Зачем order-service кладёт события в таблицу outbox, а не отправляет уведомление сразу?',
    options: [
      'Чтобы оплата не зависела от доступности сервиса уведомлений: событие сохранится в той же транзакции, а доставит его джоба, повторяя попытки',
      'Чтобы сэкономить место в базе',
      'Чтобы уведомления приходили красивее',
      'Это требование Postgres',
    ],
    answer: 0,
    hint: 'Посмотрите jobs/outbox_dispatch_job.py и комментарий к таблице outbox_messages.',
    explain: 'Шаблон Transactional Outbox. Заказ оплачивается всегда, а письмо доставляется, как только сосед поднимется. В крупных системах вместо таблицы стоит Kafka или RabbitMQ, но идея та же.',
  },

  // ---------- Тема 6: джобы и статусы ----------
  {
    id: 'job-1', topic: 'Фоновые задачи и статусы', type: 'text',
    question: 'Как называется джоба, которая возвращает товар в продажу, если заказ не оплатили вовремя?',
    placeholder: 'имя джобы',
    accept: ['reservation_expiry_job'],
    hint: 'services/inventory-service/jobs/',
    explain: 'reservation_expiry_job — запускается раз в 30 секунд и вызывает процедуру sp_release_expired_reservations. Обратите внимание: в order-service есть парная джоба order_cleanup_job, которая отменяет сам заказ. Каждый сервис чинит только СВОИ данные.',
  },
  {
    id: 'job-2', topic: 'Фоновые задачи и статусы', type: 'live',
    question: 'Возьмите самый свежий заказ и попробуйте перевести его сразу в статус DELIVERED (вкладка «Заказы» или Swagger, PATCH /api/orders/{id}/status). Какой код ошибки вернётся?',
    placeholder: 'код ошибки',
    truth: async () => {
      const orders = await api('order', '/api/orders?limit=1');
      if (!orders.length) return 'СНАЧАЛА ОФОРМИТЕ ЗАКАЗ';
      try {
        await api('order', `/api/orders/${orders[0].id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ new_status: 'DELIVERED', reason: 'проверка тренажёра' }),
        });
        return 'ПЕРЕХОД РАЗРЕШЁН';
      } catch (error) { return error.code; }
    },
    hint: 'Сначала посмотрите статусную модель: из каких статусов можно попасть в DELIVERED?',
    explain: 'BUSINESS_RULE_VIOLATED. Проверку выполняет не код сервиса, а функция БД fn_is_transition_allowed внутри процедуры смены статуса. Поэтому обойти статусную модель нельзя даже прямым запросом к базе через процедуру.',
  },
  {
    id: 'job-3', topic: 'Фоновые задачи и статусы', type: 'choice',
    question: 'Что означает требование «джоба должна быть идемпотентной»?',
    options: [
      'Повторный запуск не должен ломать данные и не должен делать работу дважды',
      'Джоба должна работать быстро',
      'Джоба должна запускаться строго раз в сутки',
      'Джоба не должна писать в базу',
    ],
    answer: 0,
    hint: 'Посмотрите комментарий в начале файла jobs/verification_cleanup_job.py',
    explain: 'Джоба может упасть на середине, может запуститься в двух копиях сервиса, может выполниться дважды подряд. Поэтому запросы пишут так, чтобы повтор был безопасен: например, выбирать только строки со статусом ACTIVE и сроком в прошлом.',
  },
];

/* --------------------------------------------------------------------------
 * Прогресс
 * ------------------------------------------------------------------------ */
function loadProgress() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}; }
  catch { return {}; }
}

function saveProgress(progress) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
}

function updateProgressBar() {
  const progress = loadProgress();
  const done = TASKS.filter((t) => progress[t.id] === 'ok').length;
  const percent = Math.round((done / TASKS.length) * 100);
  el('progress-fill').style.width = percent + '%';
  el('progress-text').textContent = `Решено ${done} из ${TASKS.length}`;
}

/* --------------------------------------------------------------------------
 * Отрисовка заданий
 * ------------------------------------------------------------------------ */
function renderTasks() {
  const progress = loadProgress();
  const topics = [...new Set(TASKS.map((t) => t.topic))];

  el('trainer-tasks').innerHTML = topics.map((topic) => {
    const tasks = TASKS.filter((t) => t.topic === topic);
    return `
      <div class="card">
        <h3>${topic}</h3>
        ${tasks.map((task, index) => {
          const state = progress[task.id] || '';
          const input = task.type === 'choice'
            ? `<div class="options">${task.options.map((option, i) =>
                `<label class="option"><input type="radio" name="opt-${task.id}" value="${i}"> ${option}</label>`).join('')}</div>`
            : `<input type="text" id="answer-${task.id}" placeholder="${task.placeholder || 'ответ'}">`;

          return `
            <div class="task ${state}" id="task-${task.id}">
              <div class="task-q"><b>${index + 1}.</b> ${task.question}</div>
              ${input}
              <div class="controls" style="margin-top:8px">
                <button class="btn small primary" onclick="checkTask('${task.id}')">Проверить</button>
                <button class="btn small" onclick="showHint('${task.id}')">Подсказка</button>
                ${state === 'ok' ? '<span class="badge-ok">решено</span>' : ''}
              </div>
              <div class="task-feedback" id="feedback-${task.id}"></div>
            </div>`;
        }).join('')}
      </div>`;
  }).join('');

  updateProgressBar();
}

function showHint(taskId) {
  const task = TASKS.find((t) => t.id === taskId);
  el('feedback-' + taskId).innerHTML = `<div class="hint-box">💡 ${task.hint}</div>`;
}

function normalize(value) {
  return String(value).trim().toLowerCase()
    .replace(/\\/g, '/')          // обратные слэши Windows -> обычные
    .replace(/^\.?\//, '')        // ведущие ./ или /
    .replace(/\s+/g, ' ');
}

async function checkTask(taskId) {
  const task = TASKS.find((t) => t.id === taskId);
  const feedback = el('feedback-' + taskId);
  const card = el('task-' + taskId);
  feedback.innerHTML = '<span class="muted">Проверяем…</span>';

  let correct = false;
  let message = '';

  try {
    if (task.type === 'choice') {
      const chosen = document.querySelector(`input[name="opt-${taskId}"]:checked`);
      if (!chosen) { feedback.innerHTML = '<div class="hint-box">Выберите вариант ответа.</div>'; return; }
      correct = Number(chosen.value) === task.answer;

    } else if (task.type === 'text') {
      const answer = normalize(el('answer-' + taskId).value);
      if (!answer) { feedback.innerHTML = '<div class="hint-box">Введите ответ.</div>'; return; }
      correct = task.accept.some((variant) => {
        const expected = normalize(variant);
        return answer === expected || answer.endsWith(expected) || expected.endsWith(answer);
      });

    } else if (task.type === 'live') {
      const answer = normalize(el('answer-' + taskId).value);
      if (!answer) { feedback.innerHTML = '<div class="hint-box">Введите ответ.</div>'; return; }
      const truth = normalize(await task.truth());
      correct = answer === truth;
      if (!correct) message = `Система прямо сейчас отвечает: <code>${truth}</code>`;

    } else if (task.type === 'trace') {
      const requestId = el('answer-' + taskId).value.trim();
      if (!requestId) { feedback.innerHTML = '<div class="hint-box">Вставьте request_id.</div>'; return; }
      const data = await api('order', `/debug/trace/${requestId}`);
      if (!data.steps.length) {
        feedback.innerHTML = '<div class="task-bad">Такого request_id в трассировке нет. Проверьте, что скопировали целиком.</div>';
        return;
      }
      const result = task.check(data.steps);
      correct = result.ok;
      message = result.message;
    }
  } catch (error) {
    feedback.innerHTML = `<div class="task-bad">Не удалось проверить: ${error.message || error}</div>`;
    return;
  }

  const progress = loadProgress();
  progress[taskId] = correct ? 'ok' : 'bad';
  saveProgress(progress);

  card.classList.remove('ok', 'bad');
  card.classList.add(correct ? 'ok' : 'bad');

  feedback.innerHTML = correct
    ? `<div class="task-good">✅ Верно. ${message}<div class="explain">${task.explain}</div></div>`
    : `<div class="task-bad">❌ Пока не то. ${message}<br><span class="muted">Нажмите «Подсказка» или загляните в проект.</span></div>`;

  updateProgressBar();
}

el('trainer-reset').addEventListener('click', () => {
  localStorage.removeItem(STORAGE_KEY);
  renderTasks();
});

/* --------------------------------------------------------------------------
 * ПОШАГОВЫЙ РАЗБОР
 *
 * Выполняет настоящий сценарий и объясняет каждый шаг трассировки.
 * ------------------------------------------------------------------------ */
const STEP_EXPLANATIONS = [
  { match: /^POST \/api\/orders$/, text: 'Витрина отправила заказ в order-service. Дальше сервис работает как ОРКЕСТРАТОР: сам почти ничего не считает, но знает, кого и в каком порядке спросить.' },
  { match: /^GET \/api\/users\//, text: 'Шаг 1. Спрашиваем у user-service, кто заказывает. Проверяем, что пользователь существует и активен: заблокированному заказ оформлять нельзя. Данных о пользователе в базе заказов НЕТ — их приходится получать по сети.' },
  { match: /^GET \/internal\/products\//, text: 'Шаг 2. Спрашиваем цену у product-service — по одному запросу на позицию. Цену НЕЛЬЗЯ брать из запроса клиента: иначе покупатель пришлёт свою. Внутри product-service цену считает функция БД fn_product_price.' },
  { match: /^POST \/internal\/inventory\/reserve$/, text: 'Шаг 4. Просим склад придержать товар. inventory-service вызывает процедуру sp_reserve_stock: она блокирует строку остатка, проверяет доступное количество и создаёт резерв на 15 минут. Если товара не хватит — ошибка, и заказ будет отменён.' },
  { match: /^POST \/internal\/notifications$/, text: 'Асинхронный шаг. Это уже НЕ часть запроса покупателя: джоба outbox_dispatch_job забрала событие из таблицы outbox и отправила уведомление. Покупатель к этому моменту давно получил ответ.' },
];

function explainStep(step) {
  const key = `${step.http_method} ${step.path}`;
  const found = STEP_EXPLANATIONS.find((e) => e.match.test(key));
  return found ? found.text : '';
}

async function runWalkthrough(failMode) {
  const box = el('walkthrough');
  box.innerHTML = '<p class="muted">Выполняем сценарий…</p>';

  const body = failMode
    ? { user_id: 1, items: [{ product_id: 6, qty: 5 }], delivery_address: 'Разбор с ошибкой' }
    : { user_id: 1, items: [{ product_id: 1, qty: 1 }, { product_id: 3, qty: 2 }], delivery_address: 'Пошаговый разбор' };

  let outcome;
  let requestId;
  try {
    const order = await api('order', '/api/orders', { method: 'POST', body: JSON.stringify(body) });
    requestId = lastRequestId;
    outcome = `<div class="task-good">Заказ №${order.id} создан, статус <b>${order.status}</b>, сумма ${money(order.total_amount)}.</div>`;
  } catch (error) {
    requestId = error.requestId || lastRequestId;
    outcome = `<div class="task-bad">Заказ отклонён: <b>${error.code}</b> (HTTP ${error.status}) — ${error.message}
      <div class="explain">Обратите внимание: заказ был создан в базе, но тут же отменён компенсирующим действием.
      Это видно в списке заказов — там появится запись со статусом CANCELLED и причиной
      «Не удалось зарезервировать товар». Так система не оставляет «висяков».</div></div>`;
  }

  const trace = await api('order', `/debug/trace/${requestId}`);

  box.innerHTML = `
    <div class="walkthrough">
      <div class="muted" style="font-size:12.5px;margin-bottom:10px">request_id: <code>${requestId}</code></div>
      ${trace.steps.map((step, index) => {
        const explanation = explainStep(step);
        const arrow = step.direction === 'in' ? 'принял' : 'позвал';
        const codeClass = step.status_code && step.status_code < 400 ? 'code-ok' : 'code-err';
        return `
          <div class="wstep" style="animation-delay:${index * 0.12}s">
            <div class="wstep-head">
              <span class="wstep-num">${index + 1}</span>
              <b>${step.target_service}</b>
              <span class="muted">${arrow}</span>
              <code>${step.http_method} ${step.path}</code>
              <span class="${codeClass}">${step.status_code ?? '—'}</span>
              <span class="muted">${step.duration_ms} мс</span>
            </div>
            ${explanation ? `<div class="wstep-text">${explanation}</div>` : ''}
          </div>`;
      }).join('')}
      ${outcome}
      <div class="explain" style="margin-top:10px">
        Шаги «принял» и «позвал» для одного и того же вызова показывают разное время:
        «позвал» включает сеть и разбор ответа, «принял» — только работу самого сервиса.
        Разница между ними и есть накладные расходы на межсервисный вызов.
      </div>
    </div>`;

  // Уведомление приходит асинхронно — подгрузим трассировку ещё раз через 6 секунд,
  // чтобы показать шаг с outbox. Это отличная иллюстрация асинхронного взаимодействия.
  setTimeout(async () => {
    try {
      const later = await api('order', `/debug/trace/${requestId}`);
      if (later.steps.length > trace.steps.length) {
        box.insertAdjacentHTML('beforeend',
          `<div class="hint-box" style="margin-top:10px">В трассировке появились новые шаги —
           это отработала фоновая джоба. Нажмите «Запустить разбор» ещё раз или откройте
           вкладку «Трассировка», чтобы увидеть их.</div>`);
      }
    } catch { /* не критично */ }
  }, 6000);
}

el('run-walkthrough').addEventListener('click', () => runWalkthrough(false));
el('run-walkthrough-fail').addEventListener('click', () => runWalkthrough(true));

/* --------------------------------------------------------------------------
 * ПЕСОЧНИЦА
 * ------------------------------------------------------------------------ */
const SANDBOX_EXAMPLES = {
  catalog:   { service: 'product',   method: 'GET',  path: '/api/products?only_available=true', body: '' },
  stock:     { service: 'inventory', method: 'GET',  path: '/api/inventory/6', body: '' },
  order:     { service: 'order',     method: 'POST', path: '/api/orders',
               body: '{\n  "user_id": 1,\n  "items": [{"product_id": 1, "qty": 1}],\n  "delivery_address": "Москва, ул. Ленина, д. 1"\n}' },
  badorder:  { service: 'order',     method: 'POST', path: '/api/orders',
               body: '{\n  "user_id": 1,\n  "items": [{"product_id": 8, "qty": 1}],\n  "delivery_address": "Товара нет на складе"\n}' },
  register:  { service: 'user',      method: 'POST', path: '/api/users/register',
               body: '{\n  "email": "test@example.com",\n  "phone": "+79161234567",\n  "full_name": "Тестов Тест",\n  "password": "demo12345"\n}' },
};

document.querySelectorAll('[data-example]').forEach((button) => {
  button.addEventListener('click', () => {
    const example = SANDBOX_EXAMPLES[button.dataset.example];
    el('sandbox-service').value = example.service;
    el('sandbox-method').value = example.method;
    el('sandbox-path').value = example.path;
    el('sandbox-body').value = example.body;
  });
});

el('sandbox-send').addEventListener('click', async () => {
  const box = el('sandbox-result');
  const method = el('sandbox-method').value;
  const bodyText = el('sandbox-body').value.trim();
  box.innerHTML = '<p class="muted">Отправляем…</p>';

  const options = { method };
  if (method !== 'GET' && bodyText) {
    try { JSON.parse(bodyText); }
    catch (e) { box.innerHTML = `<div class="task-bad">Тело запроса — не корректный JSON: ${e.message}</div>`; return; }
    options.body = bodyText;
  }

  const started = performance.now();
  try {
    const data = await api(el('sandbox-service').value, el('sandbox-path').value, options);
    const duration = Math.round(performance.now() - started);
    box.innerHTML = `
      <div class="sandbox-status ok">HTTP 2xx · ${duration} мс · request_id <code>${lastRequestId}</code></div>
      <pre class="json">${JSON.stringify(data, null, 2)}</pre>
      <button class="btn small" onclick="showSandboxTrace('${lastRequestId}')">Показать трассировку этого запроса</button>
      <div id="sandbox-trace"></div>`;
  } catch (error) {
    const duration = Math.round(performance.now() - started);
    box.innerHTML = `
      <div class="sandbox-status err">HTTP ${error.status} · ${duration} мс · request_id <code>${error.requestId}</code></div>
      <pre class="json">${JSON.stringify({ error: { code: error.code, message: error.message, details: error.details } }, null, 2)}</pre>
      <button class="btn small" onclick="showSandboxTrace('${error.requestId}')">Показать трассировку этого запроса</button>
      <div id="sandbox-trace"></div>`;
  }
});

async function showSandboxTrace(requestId) {
  const box = el('sandbox-trace');
  const data = await api('order', `/debug/trace/${requestId}`);
  box.innerHTML = data.steps.length
    ? `<div class="trace-steps" style="display:block">${data.steps.map((s) => `
        <div class="step">
          <span class="dir">${s.direction === 'in' ? '►' : '  └►'}</span>
          <span class="svc">${s.source_service} → <b>${s.target_service}</b></span>
          <span style="min-width:320px">${s.http_method} ${s.path}</span>
          <span class="${s.status_code && s.status_code < 400 ? 'code-ok' : 'code-err'}">${s.status_code ?? '—'}</span>
          <span class="muted">${s.duration_ms} мс</span>
        </div>`).join('')}</div>`
    : '<p class="muted">Шагов не найдено.</p>';
}

renderTasks();
