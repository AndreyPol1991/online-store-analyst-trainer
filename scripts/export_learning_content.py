"""
СБОРКА УЧЕБНОГО КОНТЕНТА ДЛЯ ВИТРИНЫ.

    python scripts/export_learning_content.py

Вытаскивает из НАСТОЯЩИХ файлов проекта то, что показывает вкладка «Учебник»:

  1. дерево проекта с пояснением, зачем нужна каждая папка;
  2. фрагменты кода по слоям — вырезаются из реальных файлов по номерам строк,
     поэтому они не могут разойтись с кодом;
  3. индекс файлов для тренажёра поиска.

Результат — frontend/learning-content.js. Файл статический, поэтому «Учебник»
работает и без запущенных сервисов (например, на GitHub Pages).

Пересобирать после заметных изменений в коде.
"""

import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]

# ---------------------------------------------------------------------------
# 1. ДЕРЕВО ПРОЕКТА
# ---------------------------------------------------------------------------
# Для каждой папки — зачем она, что там искать и типичный вопрос аналитика.
TREE = [
    {"path": "services/", "icon": "🧩", "title": "Сервисы",
     "what": "Четыре самостоятельные программы. Каждую можно запустить, перезапустить и обновить отдельно от остальных.",
     "question": "Из скольких частей состоит система?"},

    {"path": "services/order-service/main.py", "icon": "▶️", "title": "Точка входа сервиса", "layer": "main",
     "what": "С этого файла начинают читать любой сервис: имя, порт, какие адреса обслуживает, какие фоновые задачи запускает.",
     "question": "Что вообще делает этот сервис?"},

    {"path": "services/order-service/config/", "icon": "⚙️", "title": "Конфигурация", "layer": "config",
     "what": "Адреса соседей, таймауты, лимиты. Всё, что различается между стендами и меняется без правки кода.",
     "question": "Какой таймаут до соседнего сервиса? Где лимит суммы заказа?"},

    {"path": "services/order-service/routes/", "icon": "🗺️", "title": "Роуты — карта адресов", "layer": "routes",
     "what": "Какие URL есть у сервиса, каким методом вызываются и какой контроллер их обрабатывает.",
     "question": "Какие ручки есть у сервиса?"},

    {"path": "services/order-service/controllers/", "icon": "📥", "title": "Контроллеры — приёмная", "layer": "controllers",
     "what": "Принять HTTP-запрос, достать данные, позвать бизнес-логику, вернуть ответ. Больше ничего.",
     "question": "Что происходит сразу после получения запроса?"},

    {"path": "services/order-service/core/", "icon": "🧠", "title": "Бизнес-логика", "layer": "core",
     "what": "САМЫЙ ВАЖНЫЙ СЛОЙ ДЛЯ АНАЛИТИКА. Здесь сценарий по шагам — ровно как в требованиях.",
     "question": "Что должно произойти при создании заказа?"},

    {"path": "services/order-service/repositories/", "icon": "🗄️", "title": "Репозитории — доступ к данным", "layer": "repositories",
     "what": "Единственное место, где есть SQL и вызовы функций и процедур базы данных.",
     "question": "Откуда взялось это поле в ответе API?"},

    {"path": "services/order-service/models/", "icon": "📋", "title": "Модели и схемы", "layer": "models",
     "what": "Схемы API — контракт сервиса, из них строится Swagger. Доменные модели — как с данными работает код.",
     "question": "Какие поля обязательны в запросе?"},

    {"path": "services/order-service/validators/", "icon": "✅", "title": "Валидаторы", "layer": "validators",
     "what": "Все правила проверки данных в одном месте. Каждый метод — строчка из раздела «Проверки» ваших требований.",
     "question": "Какие проверки есть при создании заказа?"},

    {"path": "services/order-service/jobs/", "icon": "⏰", "title": "Фоновые задачи (джобы)", "layer": "jobs",
     "what": "Работа, которую никто не запрашивает: она выполняется сама, по расписанию.",
     "question": "Что в системе происходит само собой?"},

    {"path": "services/order-service/utils/", "icon": "🔧", "title": "Утилиты", "layer": "utils",
     "what": "Мелкие вспомогательные функции: хеш пароля, формат суммы, нормализация артикула.",
     "question": "Где формат отображения суммы?"},

    {"path": "libs/common/", "icon": "📚", "title": "Общая библиотека", "layer": "libs",
     "what": "Каркас, одинаковый для всех сервисов: конфиг, подключение к БД, HTTP-клиент, логирование, обработка ошибок, планировщик джоб.",
     "question": "Почему все сервисы устроены одинаково?"},

    {"path": "database/schema/", "icon": "🐘", "title": "База данных", "layer": "database",
     "what": "Таблицы, функции, процедуры, триггеры, представления и тестовые данные. ЗДЕСЬ ЖИВЁТ ЧАСТЬ ЛОГИКИ СИСТЕМЫ.",
     "question": "По какой формуле считается доступный остаток?"},

    {"path": "frontend/", "icon": "🖥️", "title": "Витрина", "layer": "frontend",
     "what": "Интерфейс покупателя. Обычный HTML и JavaScript, обращается к сервисам по HTTP из браузера.",
     "question": "Какие запросы уходят при открытии страницы?"},

    {"path": "docs/", "icon": "📖", "title": "Документация",
     "what": "Учебные материалы. Лежат в том же репозитории, что и код, — значит, меняются вместе с ним в одном Merge Request.",
     "question": "Где описан сценарий отмены заказа?"},

    {"path": "docker-compose.yml", "icon": "🐳", "title": "Состав системы",
     "what": "Из чего состоит система: сервисы, порты, зависимости, настройки. Самый полезный файл при первом знакомстве с проектом.",
     "question": "Какие компоненты нужно поднять, чтобы система заработала?"},

    {"path": ".gitlab-ci.yml", "icon": "🔁", "title": "Автоматические проверки",
     "what": "Что происходит с кодом после отправки: линтер, проверка миграций, дымовой тест, сборка образа, выкладка.",
     "question": "Какие проверки в команде обязательны?"},
]

# ---------------------------------------------------------------------------
# 2. ФРАГМЕНТЫ КОДА
# ---------------------------------------------------------------------------
# Ищем нужный кусок по «якорю» — строке, которая точно есть в файле.
# Так фрагмент остаётся правильным, даже если файл сдвинулся.
SNIPPETS = [
    {"id": "routes", "title": "Роут: объявление ручки",
     "file": "services/order-service/routes/order_routes.py",
     "anchor": '@router.post(\n    "/api/orders"', "lines": 14,
     "note": "Здесь видно адрес, метод, код успешного ответа и описание, которое попадёт в Swagger."},

    {"id": "controllers", "title": "Контроллер: приём запроса",
     "file": "services/order-service/controllers/order_controller.py",
     "anchor": "def create_order(self, request: CreateOrderRequest)", "lines": 9,
     "note": "Четыре строчки: распаковал запрос, позвал бизнес-логику. Контроллер ничего не решает."},

    {"id": "core", "title": "Бизнес-логика: сценарий по шагам",
     "file": "services/order-service/core/order_service.py",
     "anchor": "# --- Шаг 1. Проверки, которые можно сделать без сети", "lines": 26,
     "note": "Читается как требования. Сначала дешёвые проверки, потом обращения к соседям."},

    {"id": "core-compensation", "title": "Бизнес-логика: компенсирующее действие",
     "file": "services/order-service/core/order_service.py",
     "anchor": "        except Exception as exc:\n            # КОМПЕНСАЦИЯ", "lines": 9,
     "note": "Резерв не удался — заказ отменяется, чтобы не остался «висяк». Это обязательно описывают в требованиях."},

    {"id": "repositories", "title": "Репозиторий: вызов процедуры базы данных",
     "file": "services/order-service/repositories/order_repository.py",
     "anchor": "    def change_status(self, order_id: int, new_status: str,", "lines": 26,
     "note": "Единственное место, где код общается с базой. Ошибка процедуры превращается в понятную ошибку API."},

    {"id": "validators", "title": "Валидатор: бизнес-правила",
     "file": "services/order-service/validators/order_validator.py",
     "anchor": "    def validate_items(self, items: list[dict]) -> None:", "lines": 24,
     "note": "Каждое условие здесь — строчка из раздела «Проверки» ваших требований."},

    {"id": "models", "title": "Схема API: контракт запроса",
     "file": "services/order-service/models/order_schemas.py",
     "anchor": "class CreateOrderRequest(BaseModel):", "lines": 20,
     "note": "Из этого класса FastAPI строит Swagger: поля, типы, обязательность, примеры."},

    {"id": "jobs", "title": "Джоба: работа по расписанию",
     "file": "services/order-service/jobs/order_cleanup_job.py",
     "anchor": "    def run(self) -> None:", "lines": 26,
     "note": "Никто её не вызывает — она сама просыпается раз в 30 секунд."},

    {"id": "config", "title": "Конфигурация: бизнес-параметры",
     "file": "services/order-service/config/settings.py",
     "anchor": "RESERVATION_TTL_MINUTES", "lines": 10,
     "note": "Лимиты вынесены в настройки: бизнес меняет их без участия разработчика."},

    {"id": "http-client", "title": "Межсервисный вызов: таймауты и повторы",
     "file": "libs/common/http_client.py",
     "anchor": "        # Цикл ретраев: попытка №1 — обычная, дальше повторы.", "lines": 22,
     "note": "Таймаут, повторы и проброс X-Request-Id — три вещи, которые аналитик обязан описать для любой интеграции."},

    {"id": "http-errors", "title": "Межсервисный вызов: чужая ошибка",
     "file": "libs/common/http_client.py",
     "anchor": "        if 400 <= response.status_code < 500:", "lines": 12,
     "note": "Осознанный отказ соседа (4xx) пробрасывается как есть. Авария (5xx) превращается в 502."},

    {"id": "middleware", "title": "Middleware: сквозной request_id",
     "file": "libs/common/middleware.py",
     "anchor": "        request_id = request.headers.get(\"X-Request-Id\")", "lines": 8,
     "note": "Идентификатор берётся из заголовка или создаётся. Дальше он путешествует по всей цепочке сервисов."},

    {"id": "db-function", "title": "Функция БД: формула доступного остатка",
     "file": "database/schema/05_functions.sql",
     "anchor": "CREATE OR REPLACE FUNCTION inventory_svc.fn_available_qty", "lines": 12,
     "note": "«Доступно = остаток минус резерв» записано один раз и используется везде: и сервисом, и представлением, и отчётами."},

    {"id": "db-procedure", "title": "Процедура БД: резервирование с блокировкой",
     "file": "database/schema/06_procedures.sql",
     "anchor": "    -- FOR UPDATE блокирует строку остатка до конца транзакции.", "lines": 22,
     "note": "Ответ на вопрос «а если два покупателя одновременно берут последний товар?». Такое можно сделать только в базе."},

    {"id": "db-trigger", "title": "Триггер: логика, которой нет в коде",
     "file": "database/schema/02_product_svc_tables.sql",
     "anchor": "CREATE OR REPLACE FUNCTION product_svc.fn_log_price_change()", "lines": 22,
     "note": "Историю цен пишет база, а не сервис. Поиск по коду это НЕ находит — типичная ловушка при анализе."},

    {"id": "db-status-model", "title": "Статусная модель как данные",
     "file": "database/schema/04_order_svc_tables.sql",
     "anchor": "INSERT INTO order_svc.order_status_transitions", "lines": 10,
     "note": "Разрешённые переходы лежат в таблице. Добавить переход — значит добавить строку, без изменения кода."},

    {"id": "outbox", "title": "Outbox: событие в одной транзакции со статусом",
     "file": "database/schema/06_procedures.sql",
     "anchor": "    -- Событие в outbox — в ТОЙ ЖЕ транзакции, что и смена статуса.", "lines": 18,
     "note": "Либо есть и новый статус, и событие, либо нет ничего. Событие невозможно потерять."},
]


def extract(snippet: dict) -> dict | None:
    """Вырезать фрагмент из файла по якорю."""
    path = ROOT / snippet["file"]
    if not path.exists():
        print(f"  ! файл не найден: {snippet['file']}")
        return None

    text = path.read_text(encoding="utf-8")
    index = text.find(snippet["anchor"])
    if index == -1:
        print(f"  ! якорь не найден в {snippet['file']}: {snippet['anchor'][:50]}")
        return None

    start_line = text[:index].count("\n")
    lines = text.split("\n")
    chunk = lines[start_line:start_line + snippet["lines"]]

    # Убираем общий отступ, чтобы фрагмент читался сам по себе
    indents = [len(line) - len(line.lstrip()) for line in chunk if line.strip()]
    shift = min(indents) if indents else 0
    chunk = [line[shift:] if len(line) >= shift else line for line in chunk]

    return {
        "id": snippet["id"],
        "title": snippet["title"],
        "file": snippet["file"],
        "first_line": start_line + 1,
        "language": "sql" if snippet["file"].endswith(".sql") else "python",
        "note": snippet["note"],
        "code": "\n".join(chunk).rstrip(),
    }


# ---------------------------------------------------------------------------
# 3. ИНДЕКС ФАЙЛОВ ДЛЯ ТРЕНАЖЁРА ПОИСКА
# ---------------------------------------------------------------------------
SEARCH_DIRS = ["services", "libs", "database", "frontend", "scripts"]
SEARCH_EXT = {".py", ".sql", ".js", ".html", ".css", ".yml"}


def build_search_index() -> list[dict]:
    """
    Индекс: путь файла + строки, по которым его можно найти.

    Нужен для упражнения «найди файл по тексту ошибки» — оно работает
    прямо в браузере, без доступа к репозиторию.
    """
    index = []
    for folder in SEARCH_DIRS:
        for path in sorted((ROOT / folder).rglob("*")):
            if not path.is_file() or path.suffix not in SEARCH_EXT:
                continue
            if "__pycache__" in path.parts:
                continue

            relative = path.relative_to(ROOT).as_posix()
            text = path.read_text(encoding="utf-8", errors="replace")

            # Что делает файл «находимым» — ровно то, по чему аналитик обычно ищет:
            keywords = set()
            # тексты сообщений и ошибок на русском
            keywords.update(re.findall(r'"([А-Яа-яЁё][^"]{10,90})"', text))
            keywords.update(re.findall(r"'([А-Яа-яЁё][^']{10,90})'", text))
            # имена функций и классов
            keywords.update(re.findall(r"def\s+(\w+)", text))
            keywords.update(re.findall(r"class\s+(\w+)", text))
            # объекты БД: и в определениях, и в местах использования
            keywords.update(re.findall(
                r"CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|FUNCTION|PROCEDURE|TRIGGER|INDEX|UNIQUE\s+INDEX)\s+"
                r"(?:IF\s+NOT\s+EXISTS\s+)?([\w.]+)", text, re.I))
            keywords.update(re.findall(r"\b(\w+_svc\.\w+)\b", text))
            keywords.update(re.findall(r"\b(fn_\w+|sp_\w+|trg_\w+|ix_\w+|ux_\w+|ck_\w+)\b", text))
            # обращения к базе и к соседним сервисам
            keywords.update(re.findall(r"db\.(\w+)", text))
            keywords.update(re.findall(r"(ServiceClient|call_procedure|call_function)", text))
            # константы верхнего уровня — по ним ищут бизнес-параметры
            keywords.update(re.findall(r"^([A-Z][A-Z0-9_]{4,})\s*[:=]", text, re.M))

            # Имя объекта без схемы тоже должно находиться: order_status_history
            keywords.update({k.split(".")[-1] for k in list(keywords) if "." in k})

            index.append({
                "path": relative,
                "lines": text.count("\n") + 1,
                "keywords": sorted(k.strip() for k in keywords if len(k.strip()) > 2)[:90],
            })
    return index


def main() -> int:
    print("Собираем фрагменты кода...")
    snippets = [s for s in (extract(item) for item in SNIPPETS) if s]
    print(f"  готово: {len(snippets)} из {len(SNIPPETS)}")

    print("Строим индекс файлов...")
    index = build_search_index()
    print(f"  готово: {len(index)} файлов")

    payload = {"tree": TREE, "snippets": snippets, "search_index": index}

    target = ROOT / "frontend" / "learning-content.js"
    header = (
        "/* =============================================================================\n"
        " * УЧЕБНЫЙ КОНТЕНТ — собран из настоящих файлов проекта\n"
        " * =============================================================================\n"
        " * Файл СГЕНЕРИРОВАН. Не редактируйте его руками.\n"
        " * Пересобрать:  python scripts/export_learning_content.py\n"
        " *\n"
        " * Здесь: дерево проекта с пояснениями, фрагменты кода по слоям\n"
        " * (вырезаны из реальных файлов, поэтому не могут разойтись с кодом)\n"
        " * и индекс файлов для тренажёра поиска.\n"
        " * ========================================================================== */\n\n"
        "const LEARNING = "
    )
    target.write_text(header + json.dumps(payload, ensure_ascii=False, indent=2) + ";\n", encoding="utf-8")
    print(f"\nСохранено в {target}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
