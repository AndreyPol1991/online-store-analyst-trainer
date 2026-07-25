-- =============================================================================
-- 05. ФУНКЦИИ БАЗЫ ДАННЫХ
-- =============================================================================
-- ФУНКЦИЯ (function) — именованный кусок логики, который ВОЗВРАЩАЕТ значение
-- и вызывается через SELECT:
--
--     SELECT product_svc.fn_product_price(1);
--     SELECT * FROM product_svc.products p
--     WHERE inventory_svc.fn_available_qty(p.id) > 0;   -- функцию можно вставить в условие!
--
-- Зачем выносить логику в базу, а не писать в коде сервиса:
--   + логика рядом с данными — работает быстро, без пересылки строк по сети;
--   + одна формула на всех потребителей (сервис, отчёт, ручной запрос аналитика);
--   − её сложнее версионировать и тестировать, чем обычный код.
--
-- Что должен уметь аналитик: найти функцию, прочитать её тело и понять,
-- по какой формуле система считает то, что вы описали словами в требованиях.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Занят ли email?
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION user_svc.fn_is_email_taken(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1 FROM user_svc.users WHERE lower(email) = lower(p_email)
    );
$$;

COMMENT ON FUNCTION user_svc.fn_is_email_taken(text) IS
    'Возвращает true, если пользователь с таким email уже зарегистрирован (без учёта регистра)';


-- -----------------------------------------------------------------------------
-- Актуальная цена товара
-- -----------------------------------------------------------------------------
-- Если товара нет или он снят с продажи — функция выбрасывает ИСКЛЮЧЕНИЕ.
-- Обратите внимание на ERRCODE: по нему код сервиса может отличить
-- «бизнес-ошибку» от «база упала».
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION product_svc.fn_product_price(p_product_id bigint)
RETURNS numeric
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_price     numeric(12, 2);
    v_is_active boolean;
BEGIN
    SELECT price, is_active INTO v_price, v_is_active
    FROM product_svc.products
    WHERE id = p_product_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Товар % не найден', p_product_id
            USING ERRCODE = 'P0002';
    END IF;

    IF NOT v_is_active THEN
        RAISE EXCEPTION 'Товар % снят с продажи', p_product_id
            USING ERRCODE = 'P0001';
    END IF;

    RETURN v_price;
END;
$$;

COMMENT ON FUNCTION product_svc.fn_product_price(bigint) IS
    'Актуальная цена активного товара. Ошибка P0002 — товара нет, P0001 — товар неактивен';


-- -----------------------------------------------------------------------------
-- Сколько товара доступно к продаже
-- -----------------------------------------------------------------------------
-- ТА САМАЯ ФОРМУЛА, которую в требованиях пишут словами
-- «доступно = остаток минус резерв». Здесь она в одном месте — и её
-- используют и сервис, и отчёты, и представление v_catalog.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION inventory_svc.fn_available_qty(p_product_id bigint)
RETURNS integer
LANGUAGE sql
STABLE
AS $$
    SELECT COALESCE(
        (SELECT on_hand_qty - reserved_qty FROM inventory_svc.stock WHERE product_id = p_product_id),
        0
    );
$$;

COMMENT ON FUNCTION inventory_svc.fn_available_qty(bigint) IS
    'Доступно к продаже = on_hand_qty - reserved_qty. Если товара нет на складе вовсе — 0';


-- -----------------------------------------------------------------------------
-- Разрешён ли переход статуса заказа
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_svc.fn_is_transition_allowed(p_from text, p_to text)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
    SELECT EXISTS (
        SELECT 1 FROM order_svc.order_status_transitions
        WHERE from_status = p_from AND to_status = p_to
    );
$$;

COMMENT ON FUNCTION order_svc.fn_is_transition_allowed(text, text) IS
    'Проверка по справочнику order_status_transitions: можно ли перевести заказ из статуса A в статус B';


-- -----------------------------------------------------------------------------
-- Сумма заказа по позициям
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION order_svc.fn_order_total(p_order_id bigint)
RETURNS numeric
LANGUAGE sql
STABLE
AS $$
    SELECT COALESCE(sum(line_total), 0)::numeric(12, 2)
    FROM order_svc.order_items
    WHERE order_id = p_order_id;
$$;

COMMENT ON FUNCTION order_svc.fn_order_total(bigint) IS
    'Сумма заказа = сумма всех строк заказа. Используется для сверки с orders.total_amount';
