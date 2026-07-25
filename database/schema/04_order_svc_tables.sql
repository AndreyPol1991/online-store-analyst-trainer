-- =============================================================================
-- 04. ТАБЛИЦЫ СЕРВИСА ЗАКАЗОВ (order-service)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Заказы
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_svc.orders (
    id               bigserial      PRIMARY KEY,
    user_id          bigint         NOT NULL,   -- чужие данные (user-service), FK нет
    status           text           NOT NULL DEFAULT 'NEW',
    total_amount     numeric(12, 2) NOT NULL DEFAULT 0,
    delivery_address text           NOT NULL,
    comment          text,
    created_at       timestamptz    NOT NULL DEFAULT now(),
    updated_at       timestamptz    NOT NULL DEFAULT now(),
    paid_at          timestamptz,
    cancelled_reason text
);

CREATE INDEX IF NOT EXISTS ix_orders_user   ON order_svc.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_orders_status ON order_svc.orders (status);

COMMENT ON TABLE  order_svc.orders              IS 'Заказы покупателей';
COMMENT ON COLUMN order_svc.orders.user_id      IS 'Идентификатор из user-service. Внешнего ключа нет: это данные другого сервиса';
COMMENT ON COLUMN order_svc.orders.total_amount IS 'Итоговая сумма. Пересчитывается триггером при изменении позиций';


-- -----------------------------------------------------------------------------
-- Позиции заказа
-- -----------------------------------------------------------------------------
-- Обратите внимание на product_name и unit_price: они СКОПИРОВАНЫ в момент заказа.
-- Это не дублирование по ошибке, а осознанное решение: если завтра товар
-- переименуют или подорожает, старый заказ должен остаться прежним.
-- Аналитику стоит проговаривать это в требованиях явно.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_svc.order_items (
    id           bigserial      PRIMARY KEY,
    order_id     bigint         NOT NULL REFERENCES order_svc.orders (id) ON DELETE CASCADE,
    product_id   bigint         NOT NULL,
    product_name text           NOT NULL,
    unit_price   numeric(12, 2) NOT NULL CHECK (unit_price > 0),
    qty          integer        NOT NULL CHECK (qty > 0),

    -- GENERATED-колонка: база сама считает её из других колонок.
    -- Её нельзя записать «руками», значит она никогда не разойдётся с исходными данными.
    line_total   numeric(12, 2) GENERATED ALWAYS AS (unit_price * qty) STORED
);

CREATE INDEX IF NOT EXISTS ix_order_items_order ON order_svc.order_items (order_id);

COMMENT ON TABLE  order_svc.order_items            IS 'Позиции (строки) заказа';
COMMENT ON COLUMN order_svc.order_items.unit_price IS 'Цена на момент оформления. Снимок, а не ссылка на текущую цену';
COMMENT ON COLUMN order_svc.order_items.line_total IS 'Вычисляемая колонка: unit_price * qty';


-- -----------------------------------------------------------------------------
-- СТАТУСНАЯ МОДЕЛЬ ЗАКАЗА — ХРАНИТСЯ ДАННЫМИ, А НЕ КОДОМ
-- -----------------------------------------------------------------------------
-- Это один из самых полезных приёмов для аналитика: допустимые переходы
-- статусов лежат в ТАБЛИЦЕ. Их видно запросом, их можно показать бизнесу,
-- их можно поменять без изменения кода.
--
--   NEW ──► RESERVED ──► PAID ──► SHIPPED ──► DELIVERED
--    │          │          │
--    └──────────┴──────────┴────► CANCELLED
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_svc.order_status_transitions (
    from_status text NOT NULL,
    to_status   text NOT NULL,
    description text NOT NULL,
    PRIMARY KEY (from_status, to_status)
);

COMMENT ON TABLE order_svc.order_status_transitions IS
    'Справочник разрешённых переходов статуса заказа. Проверяется процедурой sp_change_order_status';

INSERT INTO order_svc.order_status_transitions (from_status, to_status, description) VALUES
    ('NEW',      'RESERVED',  'Товар успешно зарезервирован на складе'),
    ('NEW',      'CANCELLED', 'Отмена сразу после создания'),
    ('RESERVED', 'PAID',      'Покупатель оплатил заказ'),
    ('RESERVED', 'CANCELLED', 'Не оплатили вовремя или отменил покупатель'),
    ('PAID',     'SHIPPED',   'Заказ передан в доставку'),
    ('PAID',     'CANCELLED', 'Отмена оплаченного заказа, требуется возврат денег'),
    ('SHIPPED',  'DELIVERED', 'Заказ вручён покупателю')
ON CONFLICT DO NOTHING;


-- -----------------------------------------------------------------------------
-- История статусов
-- -----------------------------------------------------------------------------
-- «Когда заказ стал оплаченным и кто его отменил» — вопрос, который приходит
-- в поддержку каждый день. Без этой таблицы ответа нет.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_svc.order_status_history (
    id          bigserial   PRIMARY KEY,
    order_id    bigint      NOT NULL REFERENCES order_svc.orders (id) ON DELETE CASCADE,
    from_status text,
    to_status   text        NOT NULL,
    reason      text,
    changed_by  text        NOT NULL DEFAULT 'system',
    changed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_status_history_order ON order_svc.order_status_history (order_id, changed_at);

COMMENT ON TABLE order_svc.order_status_history IS 'Журнал смены статусов заказа. Заполняется процедурой sp_change_order_status';


-- -----------------------------------------------------------------------------
-- OUTBOX — исходящие события
-- -----------------------------------------------------------------------------
-- ШАБЛОН «TRANSACTIONAL OUTBOX». Очень важная тема для межсервисного взаимодействия.
--
-- Проблема: заказ оплачен, надо отправить письмо. Если отправлять письмо прямо
-- в момент оплаты и сервис писем лежит — либо мы теряем письмо, либо не можем
-- завершить оплату. И то и другое плохо.
--
-- Решение: в ОДНОЙ транзакции с изменением заказа кладём «событие» в эту таблицу.
-- Отдельная джоба потом спокойно разбирает её и доставляет события соседям,
-- повторяя попытки, пока не получится.
--
-- Итог: заказ оплачен всегда, письмо доставлено рано или поздно.
-- Это называется «согласованность в конечном счёте» (eventual consistency).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS order_svc.outbox_messages (
    id           bigserial   PRIMARY KEY,
    aggregate_id bigint      NOT NULL,
    event_type   text        NOT NULL,
    payload      jsonb       NOT NULL,
    status       text        NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'SENT', 'FAILED')),
    attempts     integer     NOT NULL DEFAULT 0,
    last_error   text,
    created_at   timestamptz NOT NULL DEFAULT now(),
    sent_at      timestamptz
);

CREATE INDEX IF NOT EXISTS ix_outbox_new ON order_svc.outbox_messages (status, id) WHERE status = 'NEW';

COMMENT ON TABLE  order_svc.outbox_messages            IS 'Очередь исходящих событий заказа (шаблон Transactional Outbox)';
COMMENT ON COLUMN order_svc.outbox_messages.event_type IS 'ORDER_CREATED, ORDER_PAID, ORDER_CANCELLED';
COMMENT ON COLUMN order_svc.outbox_messages.payload    IS 'Тело события в формате JSON';


-- -----------------------------------------------------------------------------
-- ТРИГГЕР: пересчёт суммы заказа при изменении позиций
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_svc.fn_recalc_order_total()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    v_order_id bigint := COALESCE(NEW.order_id, OLD.order_id);
BEGIN
    UPDATE order_svc.orders o
    SET total_amount = COALESCE(
            (SELECT sum(i.line_total) FROM order_svc.order_items i WHERE i.order_id = v_order_id),
            0)
    WHERE o.id = v_order_id;

    RETURN NULL;  -- AFTER-триггер: возвращаемое значение не используется
END;
$$;

COMMENT ON FUNCTION order_svc.fn_recalc_order_total() IS
    'Триггерная функция: пересчитывает orders.total_amount после изменения позиций заказа';

DROP TRIGGER IF EXISTS trg_order_items_recalc ON order_svc.order_items;
CREATE TRIGGER trg_order_items_recalc
    AFTER INSERT OR UPDATE OR DELETE ON order_svc.order_items
    FOR EACH ROW
    EXECUTE FUNCTION order_svc.fn_recalc_order_total();

DROP TRIGGER IF EXISTS trg_orders_updated_at ON order_svc.orders;
CREATE TRIGGER trg_orders_updated_at
    BEFORE UPDATE ON order_svc.orders
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_set_updated_at();
