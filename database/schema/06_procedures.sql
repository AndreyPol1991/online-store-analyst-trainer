-- =============================================================================
-- 06. ПРОЦЕДУРЫ БАЗЫ ДАННЫХ
-- =============================================================================
-- ПРОЦЕДУРА (procedure) — логика, которая ЧТО-ТО ДЕЛАЕТ и вызывается через CALL:
--
--     CALL inventory_svc.sp_reserve_stock(1, 10, 2, 15);
--
-- ЧЕМ ОТЛИЧАЕТСЯ ОТ ФУНКЦИИ (частый вопрос на собеседовании):
--   функция   — возвращает значение, вызывается в SELECT, обычно только читает;
--   процедура — ничего не возвращает, вызывается через CALL, меняет данные
--               и может управлять транзакцией.
--
-- ЗАЧЕМ ЗДЕСЬ ПРОЦЕДУРЫ:
-- «зарезервировать товар» — это НЕСКОЛЬКО изменений сразу: увеличить reserved_qty,
-- создать запись резерва, записать движение. Все три должны произойти вместе
-- либо не произойти вовсе. Процедура выполняет их в одной транзакции.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- РЕЗЕРВИРОВАНИЕ ТОВАРА ПОД ЗАКАЗ
-- -----------------------------------------------------------------------------
-- Сценарий из требований:
--   1. Проверить, что товар есть на складе.
--   2. Проверить, что доступного количества хватает.
--   3. Увеличить reserved_qty.
--   4. Создать запись резерва со сроком жизни.
--   5. Записать движение в журнал.
-- Если на шаге 2 не хватило — ошибка, и НИЧЕГО из шагов 3-5 не произойдёт.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE inventory_svc.sp_reserve_stock(
    p_order_id     bigint,
    p_product_id   bigint,
    p_qty          integer,
    p_ttl_minutes  integer DEFAULT 15
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_available integer;
BEGIN
    IF p_qty <= 0 THEN
        RAISE EXCEPTION 'Количество должно быть больше нуля, получено %', p_qty
            USING ERRCODE = 'P0001';
    END IF;

    -- FOR UPDATE блокирует строку остатка до конца транзакции.
    -- ЭТО ОТВЕТ НА ВОПРОС «а если два покупателя одновременно берут последний товар?»:
    -- второй будет ждать, пока первый завершит операцию, и увидит уже новый остаток.
    -- Без этой блокировки оба увидели бы «есть 1 шт.» и оба бы зарезервировали.
    PERFORM 1 FROM inventory_svc.stock WHERE product_id = p_product_id FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Товар % отсутствует на складе', p_product_id
            USING ERRCODE = 'P0002';
    END IF;

    v_available := inventory_svc.fn_available_qty(p_product_id);

    IF v_available < p_qty THEN
        RAISE EXCEPTION 'Недостаточно товара %: доступно %, запрошено %',
            p_product_id, v_available, p_qty
            USING ERRCODE = 'P0001';
    END IF;

    UPDATE inventory_svc.stock
    SET reserved_qty = reserved_qty + p_qty
    WHERE product_id = p_product_id;

    INSERT INTO inventory_svc.stock_reservations (order_id, product_id, qty, status, expires_at)
    VALUES (p_order_id, p_product_id, p_qty, 'ACTIVE',
            now() + make_interval(mins => p_ttl_minutes));

    INSERT INTO inventory_svc.stock_movements (product_id, qty_delta, reason, order_id)
    VALUES (p_product_id, 0, format('Резерв %s шт. под заказ %s', p_qty, p_order_id), p_order_id);
END;
$$;

COMMENT ON PROCEDURE inventory_svc.sp_reserve_stock(bigint, bigint, integer, integer) IS
    'Резервирует товар под заказ. Ошибка P0001 — не хватает остатка, P0002 — товара нет на складе';


-- -----------------------------------------------------------------------------
-- СПИСАНИЕ ЗАРЕЗЕРВИРОВАННОГО ТОВАРА (заказ оплачен)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE inventory_svc.sp_consume_reservation(p_order_id bigint)
LANGUAGE plpgsql
AS $$
DECLARE
    r         record;
    v_active  integer;
BEGIN
    -- ЗАЩИТА ОТ ОПЛАТЫ ПРОТУХШЕГО РЕЗЕРВА (задача #3).
    --
    -- Раньше этой проверки не было: если активных резервов не осталось,
    -- цикл ниже просто ничего не делал, процедура завершалась успешно,
    -- и заказ переводился в PAID — с НЕСПИСАННЫМ товаром.
    --
    -- Поймать это можно было в окне между двумя фоновыми задачами:
    -- склад уже снял протухший резерв, а заказы ещё не успели отменить заказ.
    --
    -- Проверка стоит именно здесь, а не в order-service: тогда её нельзя
    -- обойти ни из другого сервиса, ни скриптом, ни руками.
    SELECT count(*) INTO v_active
    FROM inventory_svc.stock_reservations
    WHERE order_id = p_order_id AND status = 'ACTIVE';

    IF v_active = 0 THEN
        RAISE EXCEPTION 'По заказу % нет активных резервов: списывать нечего', p_order_id
            USING ERRCODE = 'P0001';
    END IF;

    FOR r IN
        SELECT * FROM inventory_svc.stock_reservations
        WHERE order_id = p_order_id AND status = 'ACTIVE'
        FOR UPDATE
    LOOP
        -- Товар уезжает покупателю: уменьшаем и физический остаток, и резерв.
        UPDATE inventory_svc.stock
        SET on_hand_qty  = on_hand_qty  - r.qty,
            reserved_qty = reserved_qty - r.qty
        WHERE product_id = r.product_id;

        UPDATE inventory_svc.stock_reservations
        SET status = 'CONSUMED', closed_at = now()
        WHERE id = r.id;

        INSERT INTO inventory_svc.stock_movements (product_id, qty_delta, reason, order_id)
        VALUES (r.product_id, -r.qty, format('Списание по оплаченному заказу %s', p_order_id), p_order_id);
    END LOOP;
END;
$$;

COMMENT ON PROCEDURE inventory_svc.sp_consume_reservation(bigint) IS
    'Списывает зарезервированный товар после оплаты заказа. Ошибка P0001 — по заказу нет активных резервов';


-- -----------------------------------------------------------------------------
-- СНЯТИЕ РЕЗЕРВА (заказ отменён)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE inventory_svc.sp_release_reservation(
    p_order_id bigint,
    p_reason   text DEFAULT 'RELEASED'
)
LANGUAGE plpgsql
AS $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT * FROM inventory_svc.stock_reservations
        WHERE order_id = p_order_id AND status = 'ACTIVE'
        FOR UPDATE
    LOOP
        -- Физический остаток не трогаем — товар никуда не уезжал.
        -- Возвращаем только резерв, и товар снова доступен к продаже.
        UPDATE inventory_svc.stock
        SET reserved_qty = reserved_qty - r.qty
        WHERE product_id = r.product_id;

        UPDATE inventory_svc.stock_reservations
        SET status = CASE WHEN p_reason = 'EXPIRED' THEN 'EXPIRED' ELSE 'RELEASED' END,
            closed_at = now()
        WHERE id = r.id;

        INSERT INTO inventory_svc.stock_movements (product_id, qty_delta, reason, order_id)
        VALUES (r.product_id, 0, format('Снятие резерва %s шт. по заказу %s (%s)',
                                        r.qty, p_order_id, p_reason), p_order_id);
    END LOOP;
END;
$$;

COMMENT ON PROCEDURE inventory_svc.sp_release_reservation(bigint, text) IS
    'Снимает активные резервы заказа и возвращает товар в свободный остаток';


-- -----------------------------------------------------------------------------
-- ПРОЦЕДУРА ДЛЯ ДЖОБЫ: снять все протухшие резервы
-- -----------------------------------------------------------------------------
-- Её вызывает фоновая задача reservation_expiry_job раз в 30 секунд.
-- Обратите внимание: процедура ИДЕМПОТЕНТНА — повторный запуск ничего не сломает,
-- потому что уже закрытые резервы не попадают в выборку (status = 'ACTIVE').
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE inventory_svc.sp_release_expired_reservations()
LANGUAGE plpgsql
AS $$
DECLARE
    v_order_id bigint;
BEGIN
    FOR v_order_id IN
        SELECT DISTINCT order_id
        FROM inventory_svc.stock_reservations
        WHERE status = 'ACTIVE' AND expires_at < now()
    LOOP
        CALL inventory_svc.sp_release_reservation(v_order_id, 'EXPIRED');
    END LOOP;
END;
$$;

COMMENT ON PROCEDURE inventory_svc.sp_release_expired_reservations() IS
    'Регламентная процедура: снимает резервы, срок которых истёк. Вызывается джобой';


-- -----------------------------------------------------------------------------
-- СМЕНА СТАТУСА ЗАКАЗА
-- -----------------------------------------------------------------------------
-- САМАЯ ПОКАЗАТЕЛЬНАЯ ПРОЦЕДУРА ПРОЕКТА. Она делает четыре вещи сразу:
--   1. проверяет, что переход разрешён (по справочнику);
--   2. меняет статус;
--   3. пишет строку в историю статусов;
--   4. кладёт событие в outbox, чтобы уведомить соседей.
--
-- Если вынести это в код сервиса, любой другой путь изменения заказа
-- (админка, скрипт, миграция) сможет обойти правила. В процедуре — не сможет.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE PROCEDURE order_svc.sp_change_order_status(
    p_order_id   bigint,
    p_new_status text,
    p_reason     text DEFAULT NULL,
    p_changed_by text DEFAULT 'system'
)
LANGUAGE plpgsql
AS $$
DECLARE
    v_current_status text;
    v_user_id        bigint;
    v_total          numeric(12, 2);
BEGIN
    SELECT status, user_id, total_amount
      INTO v_current_status, v_user_id, v_total
    FROM order_svc.orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Заказ % не найден', p_order_id USING ERRCODE = 'P0002';
    END IF;

    IF v_current_status = p_new_status THEN
        RETURN;  -- идемпотентность: повторный вызов не считается ошибкой
    END IF;

    IF NOT order_svc.fn_is_transition_allowed(v_current_status, p_new_status) THEN
        RAISE EXCEPTION 'Недопустимый переход статуса заказа %: % -> %',
            p_order_id, v_current_status, p_new_status
            USING ERRCODE = 'P0001';
    END IF;

    UPDATE order_svc.orders
    SET status           = p_new_status,
        paid_at          = CASE WHEN p_new_status = 'PAID' THEN now() ELSE paid_at END,
        cancelled_reason = CASE WHEN p_new_status = 'CANCELLED' THEN p_reason ELSE cancelled_reason END
    WHERE id = p_order_id;

    INSERT INTO order_svc.order_status_history (order_id, from_status, to_status, reason, changed_by)
    VALUES (p_order_id, v_current_status, p_new_status, p_reason, p_changed_by);

    -- Событие в outbox — в ТОЙ ЖЕ транзакции, что и смена статуса.
    -- Либо есть и новый статус, и событие, либо нет ни того, ни другого.
    INSERT INTO order_svc.outbox_messages (aggregate_id, event_type, payload)
    VALUES (
        p_order_id,
        'ORDER_' || p_new_status,
        jsonb_build_object(
            'order_id',     p_order_id,
            'user_id',      v_user_id,
            'from_status',  v_current_status,
            'to_status',    p_new_status,
            'total_amount', v_total,
            'reason',       p_reason
        )
    );
END;
$$;

COMMENT ON PROCEDURE order_svc.sp_change_order_status(bigint, text, text, text) IS
    'Меняет статус заказа с проверкой допустимости перехода, пишет историю и событие в outbox. Ошибка P0001 — переход запрещён, P0002 — заказа нет';
