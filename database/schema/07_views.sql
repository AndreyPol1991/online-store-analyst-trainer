-- =============================================================================
-- 07. ПРЕДСТАВЛЕНИЯ (VIEWS)
-- =============================================================================
-- ПРЕДСТАВЛЕНИЕ — это сохранённый запрос, к которому можно обращаться как к таблице:
--
--     SELECT * FROM product_svc.v_catalog WHERE available_qty > 0;
--
-- Зачем нужны аналитику:
--   * не надо каждый раз вспоминать, как соединить пять таблиц;
--   * бизнес-смысл («витрина каталога», «карточка заказа») закреплён в одном месте;
--   * удобно отдавать аналитикам и отчётам вместо доступа к «сырым» таблицам.
--
-- Представление НЕ хранит данные. Оно каждый раз выполняет запрос заново.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- Витрина каталога: товар + категория + доступный остаток
-- -----------------------------------------------------------------------------
-- Здесь видно, как ФУНКЦИЯ используется внутри ПРЕДСТАВЛЕНИЯ.
--
-- Оговорка для занятия: это представление соединяет данные двух сервисов
-- (product_svc и inventory_svc). Так можно, только пока у них общая база.
-- В настоящей микросервисной системе с раздельными базами product-service
-- спросил бы остатки у inventory-service по API — как и делает наш код
-- (см. services/product-service/core/catalog_service.py).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW product_svc.v_catalog AS
SELECT
    p.id                                        AS product_id,
    p.sku,
    p.name                                      AS product_name,
    p.description,
    c.code                                      AS category_code,
    c.name                                      AS category_name,
    p.price,
    p.image_url,
    p.is_active,
    inventory_svc.fn_available_qty(p.id)        AS available_qty,
    (inventory_svc.fn_available_qty(p.id) > 0)  AS in_stock
FROM product_svc.products p
JOIN product_svc.categories c ON c.id = p.category_id;

COMMENT ON VIEW product_svc.v_catalog IS
    'Витрина каталога: товар, категория и доступный к продаже остаток';


-- -----------------------------------------------------------------------------
-- Карточка заказа со строками
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW order_svc.v_order_details AS
SELECT
    o.id                AS order_id,
    o.user_id,
    o.status,
    o.total_amount,
    o.delivery_address,
    o.created_at,
    o.paid_at,
    i.id                AS item_id,
    i.product_id,
    i.product_name,
    i.unit_price,
    i.qty,
    i.line_total
FROM order_svc.orders o
LEFT JOIN order_svc.order_items i ON i.order_id = o.id;

COMMENT ON VIEW order_svc.v_order_details IS
    'Заказ вместе с позициями. LEFT JOIN — чтобы пустой заказ тоже был виден';


-- -----------------------------------------------------------------------------
-- Оперативная сводка по складу
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW inventory_svc.v_stock_overview AS
SELECT
    s.product_id,
    p.name                       AS product_name,
    p.sku,
    s.on_hand_qty,
    s.reserved_qty,
    s.on_hand_qty - s.reserved_qty AS available_qty,
    (SELECT count(*) FROM inventory_svc.stock_reservations r
      WHERE r.product_id = s.product_id AND r.status = 'ACTIVE') AS active_reservations,
    s.updated_at
FROM inventory_svc.stock s
LEFT JOIN product_svc.products p ON p.id = s.product_id;

COMMENT ON VIEW inventory_svc.v_stock_overview IS
    'Сводка по складу: физический остаток, резерв, доступно, число активных резервов';
