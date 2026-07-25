-- =============================================================================
-- 03. ТАБЛИЦЫ СЕРВИСА СКЛАДА (inventory-service)
-- =============================================================================
-- Здесь живёт самая «денежная» логика проекта: остатки и резервы.
-- Именно про неё аналитику задают вопросы вида «а что если два человека
-- одновременно купят последний товар?».
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Остатки
-- -----------------------------------------------------------------------------
-- Ключевая идея: остаток делится на ДВА числа.
--   on_hand_qty  — физически лежит на складе
--   reserved_qty — уже обещано покупателям, чьи заказы ещё не оплачены
--   доступно к продаже = on_hand_qty - reserved_qty  (см. функцию fn_available_qty)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_svc.stock (
    product_id   bigint      PRIMARY KEY,     -- ссылка на товар из product_svc (по значению, не по FK:
                                              -- в реальной системе это данные ЧУЖОГО сервиса)
    on_hand_qty  integer     NOT NULL DEFAULT 0,
    reserved_qty integer     NOT NULL DEFAULT 0,
    updated_at   timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT ck_stock_on_hand_non_negative  CHECK (on_hand_qty  >= 0),
    CONSTRAINT ck_stock_reserved_non_negative CHECK (reserved_qty >= 0),
    -- Нельзя зарезервировать больше, чем физически есть. Последний рубеж защиты:
    -- даже при ошибке в коде база не даст записать некорректное состояние.
    CONSTRAINT ck_stock_reserved_le_on_hand   CHECK (reserved_qty <= on_hand_qty)
);

COMMENT ON TABLE  inventory_svc.stock              IS 'Остатки товаров на складе';
COMMENT ON COLUMN inventory_svc.stock.on_hand_qty  IS 'Физический остаток на складе';
COMMENT ON COLUMN inventory_svc.stock.reserved_qty IS 'Зарезервировано под неоплаченные заказы';


-- -----------------------------------------------------------------------------
-- Резервы
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_svc.stock_reservations (
    id         bigserial   PRIMARY KEY,
    order_id   bigint      NOT NULL,
    product_id bigint      NOT NULL,
    qty        integer     NOT NULL CHECK (qty > 0),
    status     text        NOT NULL DEFAULT 'ACTIVE'
                           CHECK (status IN ('ACTIVE', 'CONSUMED', 'RELEASED', 'EXPIRED')),
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    closed_at  timestamptz
);

CREATE INDEX IF NOT EXISTS ix_reservations_order  ON inventory_svc.stock_reservations (order_id);
CREATE INDEX IF NOT EXISTS ix_reservations_active ON inventory_svc.stock_reservations (status, expires_at)
    WHERE status = 'ACTIVE';

COMMENT ON TABLE  inventory_svc.stock_reservations            IS 'Резервы товара под конкретный заказ';
COMMENT ON COLUMN inventory_svc.stock_reservations.status     IS 'ACTIVE — держим; CONSUMED — заказ оплачен, товар списан; RELEASED — отменён вручную; EXPIRED — протух по времени';
COMMENT ON COLUMN inventory_svc.stock_reservations.expires_at IS 'Если до этого времени заказ не оплачен — резерв снимает джоба';


-- -----------------------------------------------------------------------------
-- Движения товара — журнал всех изменений остатка
-- -----------------------------------------------------------------------------
-- Аналитику: такой журнал («лог операций», «движения») почти всегда требуется
-- бизнесу для разбора спорных ситуаций. Из текущего остатка непонятно,
-- КАК он получился; из журнала — понятно.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS inventory_svc.stock_movements (
    id         bigserial   PRIMARY KEY,
    product_id bigint      NOT NULL,
    qty_delta  integer     NOT NULL,
    reason     text        NOT NULL,
    order_id   bigint,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_movements_product ON inventory_svc.stock_movements (product_id, created_at DESC);

COMMENT ON TABLE  inventory_svc.stock_movements           IS 'Журнал движений товара: приход, списание, возврат';
COMMENT ON COLUMN inventory_svc.stock_movements.qty_delta IS 'Со знаком: +10 приход, -2 списание';

DROP TRIGGER IF EXISTS trg_stock_updated_at ON inventory_svc.stock;
CREATE TRIGGER trg_stock_updated_at
    BEFORE UPDATE ON inventory_svc.stock
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_set_updated_at();
