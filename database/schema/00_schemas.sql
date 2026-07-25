-- =============================================================================
-- 00. СХЕМЫ БАЗЫ ДАННЫХ
-- =============================================================================
-- СХЕМА (schema) — это «папка» внутри базы данных. Таблицы разных сервисов
-- лежат в разных схемах, чтобы было видно, КТО чем владеет.
--
-- ПРАВИЛО ВЛАДЕНИЯ ДАННЫМИ (важно для аналитика):
--   в схему order_svc пишет ТОЛЬКО order-service.
--   Если product-service захочет узнать статус заказа — он спросит по API,
--   а не полезет в чужую таблицу.
--
-- В настоящем проде у каждого сервиса обычно СВОЯ база данных. Здесь одна база
-- со схемами — чтобы учебный стенд поднимался одной командой и чтобы можно было
-- показать связи в одном окне DBeaver.
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS user_svc;       -- данные сервиса пользователей
CREATE SCHEMA IF NOT EXISTS product_svc;    -- данные сервиса товаров
CREATE SCHEMA IF NOT EXISTS inventory_svc;  -- данные сервиса склада
CREATE SCHEMA IF NOT EXISTS order_svc;      -- данные сервиса заказов
CREATE SCHEMA IF NOT EXISTS trace;          -- учебная трассировка запросов

COMMENT ON SCHEMA user_svc      IS 'Пользователи, коды подтверждения, уведомления. Владелец: user-service';
COMMENT ON SCHEMA product_svc   IS 'Каталог: категории, товары, история цен. Владелец: product-service';
COMMENT ON SCHEMA inventory_svc IS 'Склад: остатки, резервы, движения. Владелец: inventory-service';
COMMENT ON SCHEMA order_svc     IS 'Заказы, позиции, статусы, исходящие события. Владелец: order-service';
COMMENT ON SCHEMA trace         IS 'Учебная таблица трассировки межсервисных вызовов';


-- -----------------------------------------------------------------------------
-- ОБЩАЯ ТРИГГЕРНАЯ ФУНКЦИЯ
-- -----------------------------------------------------------------------------
-- Почти в каждой таблице есть колонка updated_at — «когда строку меняли в последний раз».
-- Заполнять её из кода — значит рано или поздно забыть. Поэтому это делает
-- ТРИГГЕР: база сама проставляет время при каждом UPDATE.
--
-- ТРИГГЕР = «когда с таблицей происходит X — автоматически выполни Y».
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.fn_set_updated_at() IS
    'Триггерная функция: проставляет updated_at = now() при обновлении строки';


-- -----------------------------------------------------------------------------
-- ТАБЛИЦА УЧЕБНОЙ ТРАССИРОВКИ
-- -----------------------------------------------------------------------------
-- Сюда пишется каждый входящий и исходящий HTTP-вызов каждого сервиса.
-- Именно по ней строится панель «Трассировка» во фронтенде.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS trace.calls (
    id             bigserial   PRIMARY KEY,
    request_id     text        NOT NULL,
    direction      text        NOT NULL CHECK (direction IN ('in', 'out')),
    source_service text        NOT NULL,
    target_service text        NOT NULL,
    http_method    text        NOT NULL,
    path           text        NOT NULL,
    status_code    integer,
    duration_ms    integer     NOT NULL,
    note           text,
    created_at     timestamptz NOT NULL DEFAULT now()
);

-- ИНДЕКС — «оглавление» таблицы. Без него поиск по request_id заставлял бы базу
-- читать всю таблицу целиком. С ним — сразу переход к нужным строкам.
CREATE INDEX IF NOT EXISTS ix_trace_calls_request_id ON trace.calls (request_id);
CREATE INDEX IF NOT EXISTS ix_trace_calls_created_at ON trace.calls (created_at DESC);

COMMENT ON TABLE  trace.calls                IS 'Учебная трассировка: каждый шаг каждого запроса';
COMMENT ON COLUMN trace.calls.request_id     IS 'Сквозной идентификатор запроса, заголовок X-Request-Id';
COMMENT ON COLUMN trace.calls.direction      IS 'in — сервис принял запрос; out — сервис позвал соседа';
COMMENT ON COLUMN trace.calls.duration_ms    IS 'Длительность шага в миллисекундах';
