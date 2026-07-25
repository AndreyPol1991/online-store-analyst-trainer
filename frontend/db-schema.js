/* =============================================================================
 * СТРУКТУРА БАЗЫ ДАННЫХ — выгружена из настоящей базы
 * =============================================================================
 * Файл СГЕНЕРИРОВАН. Не редактируйте его руками.
 * Пересобрать:  python scripts/export_db_schema.py
 *
 * Здесь только структура: таблицы, колонки, ключи, ограничения, индексы,
 * представления, функции, процедуры и триггеры. Данных здесь нет.
 * Используется вкладкой «База данных» на витрине — она работает
 * и без запущенных сервисов.
 * ========================================================================== */

const DB_SCHEMA = {
  "schemas": [
    {
      "name": "user_svc",
      "owner": "user-service",
      "description": "Пользователи, коды подтверждения, уведомления"
    },
    {
      "name": "product_svc",
      "owner": "product-service",
      "description": "Каталог: категории, товары, история цен"
    },
    {
      "name": "inventory_svc",
      "owner": "inventory-service",
      "description": "Склад: остатки, резервы, движения товара"
    },
    {
      "name": "order_svc",
      "owner": "order-service",
      "description": "Заказы, позиции, статусы, очередь событий"
    },
    {
      "name": "trace",
      "owner": "общая",
      "description": "Учебная трассировка межсервисных вызовов"
    }
  ],
  "tables": [
    {
      "name": "stock",
      "schema": "inventory_svc",
      "comment": "Остатки товаров на складе",
      "kind": "table",
      "columns": [
        {
          "name": "product_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "on_hand_qty",
          "type": "integer",
          "not_null": true,
          "default_value": "0",
          "comment": "Физический остаток на складе",
          "is_generated": false
        },
        {
          "name": "reserved_qty",
          "type": "integer",
          "not_null": true,
          "default_value": "0",
          "comment": "Зарезервировано под неоплаченные заказы",
          "is_generated": false
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "ck_stock_on_hand_non_negative",
          "kind": "c",
          "definition": "CHECK ((on_hand_qty >= 0))"
        },
        {
          "name": "ck_stock_reserved_le_on_hand",
          "kind": "c",
          "definition": "CHECK ((reserved_qty <= on_hand_qty))"
        },
        {
          "name": "ck_stock_reserved_non_negative",
          "kind": "c",
          "definition": "CHECK ((reserved_qty >= 0))"
        },
        {
          "name": "stock_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (product_id)"
        }
      ],
      "indexes": [
        {
          "name": "stock_pkey",
          "definition": "CREATE UNIQUE INDEX stock_pkey ON inventory_svc.stock USING btree (product_id)"
        }
      ],
      "triggers": [
        {
          "name": "trg_stock_updated_at",
          "definition": "CREATE TRIGGER trg_stock_updated_at BEFORE UPDATE ON inventory_svc.stock FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at()",
          "function_comment": "Триггерная функция: проставляет updated_at = now() при обновлении строки"
        }
      ],
      "row_count": 8
    },
    {
      "name": "stock_movements",
      "schema": "inventory_svc",
      "comment": "Журнал движений товара: приход, списание, возврат",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('inventory_svc.stock_movements_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "qty_delta",
          "type": "integer",
          "not_null": true,
          "default_value": null,
          "comment": "Со знаком: +10 приход, -2 списание",
          "is_generated": false
        },
        {
          "name": "reason",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "order_id",
          "type": "bigint",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "stock_movements_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_movements_product",
          "definition": "CREATE INDEX ix_movements_product ON inventory_svc.stock_movements USING btree (product_id, created_at DESC)"
        },
        {
          "name": "stock_movements_pkey",
          "definition": "CREATE UNIQUE INDEX stock_movements_pkey ON inventory_svc.stock_movements USING btree (id)"
        }
      ],
      "triggers": [],
      "row_count": 22
    },
    {
      "name": "stock_reservations",
      "schema": "inventory_svc",
      "comment": "Резервы товара под конкретный заказ",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('inventory_svc.stock_reservations_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "order_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "qty",
          "type": "integer",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "status",
          "type": "text",
          "not_null": true,
          "default_value": "'ACTIVE'::text",
          "comment": "ACTIVE — держим; CONSUMED — заказ оплачен, товар списан; RELEASED — отменён вручную; EXPIRED — протух по времени",
          "is_generated": false
        },
        {
          "name": "expires_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": null,
          "comment": "Если до этого времени заказ не оплачен — резерв снимает джоба",
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "closed_at",
          "type": "timestamp with time zone",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "stock_reservations_qty_check",
          "kind": "c",
          "definition": "CHECK ((qty > 0))"
        },
        {
          "name": "stock_reservations_status_check",
          "kind": "c",
          "definition": "CHECK ((status = ANY (ARRAY['ACTIVE'::text, 'CONSUMED'::text, 'RELEASED'::text, 'EXPIRED'::text])))"
        },
        {
          "name": "stock_reservations_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_reservations_active",
          "definition": "CREATE INDEX ix_reservations_active ON inventory_svc.stock_reservations USING btree (status, expires_at) WHERE (status = 'ACTIVE'::text)"
        },
        {
          "name": "ix_reservations_order",
          "definition": "CREATE INDEX ix_reservations_order ON inventory_svc.stock_reservations USING btree (order_id)"
        },
        {
          "name": "stock_reservations_pkey",
          "definition": "CREATE UNIQUE INDEX stock_reservations_pkey ON inventory_svc.stock_reservations USING btree (id)"
        }
      ],
      "triggers": [],
      "row_count": 11
    },
    {
      "name": "v_stock_overview",
      "schema": "inventory_svc",
      "comment": "Сводка по складу: физический остаток, резерв, доступно, число активных резервов",
      "kind": "view",
      "columns": [
        {
          "name": "product_id",
          "type": "bigint",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_name",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "sku",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "on_hand_qty",
          "type": "integer",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "reserved_qty",
          "type": "integer",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "available_qty",
          "type": "integer",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "active_reservations",
          "type": "bigint",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        }
      ],
      "definition": " SELECT s.product_id,\n    p.name AS product_name,\n    p.sku,\n    s.on_hand_qty,\n    s.reserved_qty,\n    s.on_hand_qty - s.reserved_qty AS available_qty,\n    ( SELECT count(*) AS count\n           FROM inventory_svc.stock_reservations r\n          WHERE r.product_id = s.product_id AND r.status = 'ACTIVE'::text) AS active_reservations,\n    s.updated_at\n   FROM inventory_svc.stock s\n     LEFT JOIN product_svc.products p ON p.id = s.product_id;",
      "constraints": [],
      "indexes": [],
      "triggers": [],
      "row_count": 8
    },
    {
      "name": "order_items",
      "schema": "order_svc",
      "comment": "Позиции (строки) заказа",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('order_svc.order_items_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "order_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_name",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "unit_price",
          "type": "numeric(12,2)",
          "not_null": true,
          "default_value": null,
          "comment": "Цена на момент оформления. Снимок, а не ссылка на текущую цену",
          "is_generated": false
        },
        {
          "name": "qty",
          "type": "integer",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "line_total",
          "type": "numeric(12,2)",
          "not_null": false,
          "default_value": "(unit_price * (qty)::numeric)",
          "comment": "Вычисляемая колонка: unit_price * qty",
          "is_generated": true
        }
      ],
      "constraints": [
        {
          "name": "order_items_qty_check",
          "kind": "c",
          "definition": "CHECK ((qty > 0))"
        },
        {
          "name": "order_items_unit_price_check",
          "kind": "c",
          "definition": "CHECK ((unit_price > (0)::numeric))"
        },
        {
          "name": "order_items_order_id_fkey",
          "kind": "f",
          "definition": "FOREIGN KEY (order_id) REFERENCES order_svc.orders(id) ON DELETE CASCADE"
        },
        {
          "name": "order_items_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_order_items_order",
          "definition": "CREATE INDEX ix_order_items_order ON order_svc.order_items USING btree (order_id)"
        },
        {
          "name": "order_items_pkey",
          "definition": "CREATE UNIQUE INDEX order_items_pkey ON order_svc.order_items USING btree (id)"
        }
      ],
      "triggers": [
        {
          "name": "trg_order_items_recalc",
          "definition": "CREATE TRIGGER trg_order_items_recalc AFTER INSERT OR DELETE OR UPDATE ON order_svc.order_items FOR EACH ROW EXECUTE FUNCTION order_svc.fn_recalc_order_total()",
          "function_comment": "Триггерная функция: пересчитывает orders.total_amount после изменения позиций заказа"
        }
      ],
      "row_count": 15
    },
    {
      "name": "order_status_history",
      "schema": "order_svc",
      "comment": "Журнал смены статусов заказа. Заполняется процедурой sp_change_order_status",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('order_svc.order_status_history_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "order_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "from_status",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "to_status",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "reason",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "changed_by",
          "type": "text",
          "not_null": true,
          "default_value": "'system'::text",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "changed_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "order_status_history_order_id_fkey",
          "kind": "f",
          "definition": "FOREIGN KEY (order_id) REFERENCES order_svc.orders(id) ON DELETE CASCADE"
        },
        {
          "name": "order_status_history_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_status_history_order",
          "definition": "CREATE INDEX ix_status_history_order ON order_svc.order_status_history USING btree (order_id, changed_at)"
        },
        {
          "name": "order_status_history_pkey",
          "definition": "CREATE UNIQUE INDEX order_status_history_pkey ON order_svc.order_status_history USING btree (id)"
        }
      ],
      "triggers": [],
      "row_count": 17
    },
    {
      "name": "order_status_transitions",
      "schema": "order_svc",
      "comment": "Справочник разрешённых переходов статуса заказа. Проверяется процедурой sp_change_order_status",
      "kind": "table",
      "columns": [
        {
          "name": "from_status",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "to_status",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "description",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "order_status_transitions_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (from_status, to_status)"
        }
      ],
      "indexes": [
        {
          "name": "order_status_transitions_pkey",
          "definition": "CREATE UNIQUE INDEX order_status_transitions_pkey ON order_svc.order_status_transitions USING btree (from_status, to_status)"
        }
      ],
      "triggers": [],
      "row_count": 7
    },
    {
      "name": "orders",
      "schema": "order_svc",
      "comment": "Заказы покупателей",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('order_svc.orders_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "user_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": "Идентификатор из user-service. Внешнего ключа нет: это данные другого сервиса",
          "is_generated": false
        },
        {
          "name": "status",
          "type": "text",
          "not_null": true,
          "default_value": "'NEW'::text",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "total_amount",
          "type": "numeric(12,2)",
          "not_null": true,
          "default_value": "0",
          "comment": "Итоговая сумма. Пересчитывается триггером при изменении позиций",
          "is_generated": false
        },
        {
          "name": "delivery_address",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "comment",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "paid_at",
          "type": "timestamp with time zone",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "cancelled_reason",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "orders_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_orders_status",
          "definition": "CREATE INDEX ix_orders_status ON order_svc.orders USING btree (status)"
        },
        {
          "name": "ix_orders_user",
          "definition": "CREATE INDEX ix_orders_user ON order_svc.orders USING btree (user_id, created_at DESC)"
        },
        {
          "name": "orders_pkey",
          "definition": "CREATE UNIQUE INDEX orders_pkey ON order_svc.orders USING btree (id)"
        }
      ],
      "triggers": [
        {
          "name": "trg_orders_updated_at",
          "definition": "CREATE TRIGGER trg_orders_updated_at BEFORE UPDATE ON order_svc.orders FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at()",
          "function_comment": "Триггерная функция: проставляет updated_at = now() при обновлении строки"
        }
      ],
      "row_count": 10
    },
    {
      "name": "outbox_messages",
      "schema": "order_svc",
      "comment": "Очередь исходящих событий заказа (шаблон Transactional Outbox)",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('order_svc.outbox_messages_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "aggregate_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "event_type",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": "ORDER_CREATED, ORDER_PAID, ORDER_CANCELLED",
          "is_generated": false
        },
        {
          "name": "payload",
          "type": "jsonb",
          "not_null": true,
          "default_value": null,
          "comment": "Тело события в формате JSON",
          "is_generated": false
        },
        {
          "name": "status",
          "type": "text",
          "not_null": true,
          "default_value": "'NEW'::text",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "attempts",
          "type": "integer",
          "not_null": true,
          "default_value": "0",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "last_error",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "sent_at",
          "type": "timestamp with time zone",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "outbox_messages_status_check",
          "kind": "c",
          "definition": "CHECK ((status = ANY (ARRAY['NEW'::text, 'SENT'::text, 'FAILED'::text])))"
        },
        {
          "name": "outbox_messages_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_outbox_new",
          "definition": "CREATE INDEX ix_outbox_new ON order_svc.outbox_messages USING btree (status, id) WHERE (status = 'NEW'::text)"
        },
        {
          "name": "outbox_messages_pkey",
          "definition": "CREATE UNIQUE INDEX outbox_messages_pkey ON order_svc.outbox_messages USING btree (id)"
        }
      ],
      "triggers": [],
      "row_count": 17
    },
    {
      "name": "v_order_details",
      "schema": "order_svc",
      "comment": "Заказ вместе с позициями. LEFT JOIN — чтобы пустой заказ тоже был виден",
      "kind": "view",
      "columns": [
        {
          "name": "order_id",
          "type": "bigint",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "user_id",
          "type": "bigint",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "status",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "total_amount",
          "type": "numeric(12,2)",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "delivery_address",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "paid_at",
          "type": "timestamp with time zone",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "item_id",
          "type": "bigint",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_id",
          "type": "bigint",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_name",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "unit_price",
          "type": "numeric(12,2)",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "qty",
          "type": "integer",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "line_total",
          "type": "numeric(12,2)",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        }
      ],
      "definition": " SELECT o.id AS order_id,\n    o.user_id,\n    o.status,\n    o.total_amount,\n    o.delivery_address,\n    o.created_at,\n    o.paid_at,\n    i.id AS item_id,\n    i.product_id,\n    i.product_name,\n    i.unit_price,\n    i.qty,\n    i.line_total\n   FROM order_svc.orders o\n     LEFT JOIN order_svc.order_items i ON i.order_id = o.id;",
      "constraints": [],
      "indexes": [],
      "triggers": [],
      "row_count": 15
    },
    {
      "name": "categories",
      "schema": "product_svc",
      "comment": "Категории каталога",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('product_svc.categories_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "code",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": "Машинный код категории — по нему фильтрует фронтенд",
          "is_generated": false
        },
        {
          "name": "name",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "is_active",
          "type": "boolean",
          "not_null": true,
          "default_value": "true",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "categories_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        },
        {
          "name": "categories_code_key",
          "kind": "u",
          "definition": "UNIQUE (code)"
        }
      ],
      "indexes": [
        {
          "name": "categories_code_key",
          "definition": "CREATE UNIQUE INDEX categories_code_key ON product_svc.categories USING btree (code)"
        },
        {
          "name": "categories_pkey",
          "definition": "CREATE UNIQUE INDEX categories_pkey ON product_svc.categories USING btree (id)"
        }
      ],
      "triggers": [],
      "row_count": 3
    },
    {
      "name": "price_history",
      "schema": "product_svc",
      "comment": "История изменения цен. Заполняется триггером trg_products_price_history",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('product_svc.price_history_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "old_price",
          "type": "numeric(12,2)",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "new_price",
          "type": "numeric(12,2)",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "changed_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "price_history_product_id_fkey",
          "kind": "f",
          "definition": "FOREIGN KEY (product_id) REFERENCES product_svc.products(id) ON DELETE CASCADE"
        },
        {
          "name": "price_history_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_price_history_product",
          "definition": "CREATE INDEX ix_price_history_product ON product_svc.price_history USING btree (product_id, changed_at DESC)"
        },
        {
          "name": "price_history_pkey",
          "definition": "CREATE UNIQUE INDEX price_history_pkey ON product_svc.price_history USING btree (id)"
        }
      ],
      "triggers": [],
      "row_count": 0
    },
    {
      "name": "products",
      "schema": "product_svc",
      "comment": "Карточки товаров",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('product_svc.products_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "sku",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": "Артикул — уникальный код товара (то, что на слайде с Wildberries называется «Артикул»)",
          "is_generated": false
        },
        {
          "name": "name",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "description",
          "type": "text",
          "not_null": true,
          "default_value": "''::text",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "category_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "price",
          "type": "numeric(12,2)",
          "not_null": true,
          "default_value": null,
          "comment": "Текущая цена, рубли. Тип numeric — деньги НИКОГДА не хранят во float",
          "is_generated": false
        },
        {
          "name": "is_active",
          "type": "boolean",
          "not_null": true,
          "default_value": "true",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "image_url",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": "Относительный путь к изображению товара. Сам файл в базе не хранится",
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "ck_products_price_positive",
          "kind": "c",
          "definition": "CHECK ((price > (0)::numeric))"
        },
        {
          "name": "products_category_id_fkey",
          "kind": "f",
          "definition": "FOREIGN KEY (category_id) REFERENCES product_svc.categories(id)"
        },
        {
          "name": "products_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        },
        {
          "name": "products_sku_key",
          "kind": "u",
          "definition": "UNIQUE (sku)"
        }
      ],
      "indexes": [
        {
          "name": "ix_products_active",
          "definition": "CREATE INDEX ix_products_active ON product_svc.products USING btree (is_active) WHERE is_active"
        },
        {
          "name": "ix_products_category",
          "definition": "CREATE INDEX ix_products_category ON product_svc.products USING btree (category_id)"
        },
        {
          "name": "products_pkey",
          "definition": "CREATE UNIQUE INDEX products_pkey ON product_svc.products USING btree (id)"
        },
        {
          "name": "products_sku_key",
          "definition": "CREATE UNIQUE INDEX products_sku_key ON product_svc.products USING btree (sku)"
        }
      ],
      "triggers": [
        {
          "name": "trg_products_price_history",
          "definition": "CREATE TRIGGER trg_products_price_history AFTER UPDATE ON product_svc.products FOR EACH ROW EXECUTE FUNCTION product_svc.fn_log_price_change()",
          "function_comment": "Триггерная функция: пишет строку в price_history при изменении цены товара"
        },
        {
          "name": "trg_products_updated_at",
          "definition": "CREATE TRIGGER trg_products_updated_at BEFORE UPDATE ON product_svc.products FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at()",
          "function_comment": "Триггерная функция: проставляет updated_at = now() при обновлении строки"
        }
      ],
      "row_count": 8
    },
    {
      "name": "v_catalog",
      "schema": "product_svc",
      "comment": "Витрина каталога: товар, категория и доступный к продаже остаток",
      "kind": "view",
      "columns": [
        {
          "name": "product_id",
          "type": "bigint",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "sku",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "product_name",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "description",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "category_code",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "category_name",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "price",
          "type": "numeric(12,2)",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "image_url",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "is_active",
          "type": "boolean",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "available_qty",
          "type": "integer",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "in_stock",
          "type": "boolean",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        }
      ],
      "definition": " SELECT p.id AS product_id,\n    p.sku,\n    p.name AS product_name,\n    p.description,\n    c.code AS category_code,\n    c.name AS category_name,\n    p.price,\n    p.image_url,\n    p.is_active,\n    inventory_svc.fn_available_qty(p.id) AS available_qty,\n    inventory_svc.fn_available_qty(p.id) > 0 AS in_stock\n   FROM product_svc.products p\n     JOIN product_svc.categories c ON c.id = p.category_id;",
      "constraints": [],
      "indexes": [],
      "triggers": [],
      "row_count": 8
    },
    {
      "name": "calls",
      "schema": "trace",
      "comment": "Учебная трассировка: каждый шаг каждого запроса",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('trace.calls_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "request_id",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": "Сквозной идентификатор запроса, заголовок X-Request-Id",
          "is_generated": false
        },
        {
          "name": "direction",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": "in — сервис принял запрос; out — сервис позвал соседа",
          "is_generated": false
        },
        {
          "name": "source_service",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "target_service",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "http_method",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "path",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "status_code",
          "type": "integer",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "duration_ms",
          "type": "integer",
          "not_null": true,
          "default_value": null,
          "comment": "Длительность шага в миллисекундах",
          "is_generated": false
        },
        {
          "name": "note",
          "type": "text",
          "not_null": false,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "calls_direction_check",
          "kind": "c",
          "definition": "CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text])))"
        },
        {
          "name": "calls_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "calls_pkey",
          "definition": "CREATE UNIQUE INDEX calls_pkey ON trace.calls USING btree (id)"
        },
        {
          "name": "ix_trace_calls_created_at",
          "definition": "CREATE INDEX ix_trace_calls_created_at ON trace.calls USING btree (created_at DESC)"
        },
        {
          "name": "ix_trace_calls_request_id",
          "definition": "CREATE INDEX ix_trace_calls_request_id ON trace.calls USING btree (request_id)"
        }
      ],
      "triggers": [],
      "row_count": 258
    },
    {
      "name": "notifications",
      "schema": "user_svc",
      "comment": "Уведомления пользователю (на стенде — просто журнал)",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('user_svc.notifications_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "user_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "channel",
          "type": "text",
          "not_null": true,
          "default_value": "'EMAIL'::text",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "subject",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "body",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "status",
          "type": "text",
          "not_null": true,
          "default_value": "'SENT'::text",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "notifications_channel_check",
          "kind": "c",
          "definition": "CHECK ((channel = ANY (ARRAY['EMAIL'::text, 'SMS'::text, 'PUSH'::text])))"
        },
        {
          "name": "notifications_status_check",
          "kind": "c",
          "definition": "CHECK ((status = ANY (ARRAY['NEW'::text, 'SENT'::text, 'FAILED'::text])))"
        },
        {
          "name": "notifications_user_id_fkey",
          "kind": "f",
          "definition": "FOREIGN KEY (user_id) REFERENCES user_svc.users(id) ON DELETE CASCADE"
        },
        {
          "name": "notifications_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_notifications_user_id",
          "definition": "CREATE INDEX ix_notifications_user_id ON user_svc.notifications USING btree (user_id, created_at DESC)"
        },
        {
          "name": "notifications_pkey",
          "definition": "CREATE UNIQUE INDEX notifications_pkey ON user_svc.notifications USING btree (id)"
        }
      ],
      "triggers": [],
      "row_count": 21
    },
    {
      "name": "users",
      "schema": "user_svc",
      "comment": "Зарегистрированные пользователи магазина",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('user_svc.users_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "email",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "phone",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "full_name",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "password_hash",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": "ХЕШ пароля. Открытые пароли не хранят НИКОГДА",
          "is_generated": false
        },
        {
          "name": "status",
          "type": "text",
          "not_null": true,
          "default_value": "'PENDING_VERIFICATION'::text",
          "comment": "PENDING_VERIFICATION — ждёт подтверждения; ACTIVE — активен; BLOCKED — заблокирован",
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "updated_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "ck_users_status",
          "kind": "c",
          "definition": "CHECK ((status = ANY (ARRAY['PENDING_VERIFICATION'::text, 'ACTIVE'::text, 'BLOCKED'::text])))"
        },
        {
          "name": "users_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "users_pkey",
          "definition": "CREATE UNIQUE INDEX users_pkey ON user_svc.users USING btree (id)"
        },
        {
          "name": "ux_users_email",
          "definition": "CREATE UNIQUE INDEX ux_users_email ON user_svc.users USING btree (lower(email))"
        },
        {
          "name": "ux_users_phone",
          "definition": "CREATE UNIQUE INDEX ux_users_phone ON user_svc.users USING btree (phone)"
        }
      ],
      "triggers": [
        {
          "name": "trg_users_updated_at",
          "definition": "CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON user_svc.users FOR EACH ROW EXECUTE FUNCTION fn_set_updated_at()",
          "function_comment": "Триггерная функция: проставляет updated_at = now() при обновлении строки"
        }
      ],
      "row_count": 3
    },
    {
      "name": "verification_codes",
      "schema": "user_svc",
      "comment": "Одноразовые коды подтверждения регистрации",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "type": "bigint",
          "not_null": true,
          "default_value": "nextval('user_svc.verification_codes_id_seq'::regclass)",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "user_id",
          "type": "bigint",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "code",
          "type": "text",
          "not_null": true,
          "default_value": null,
          "comment": null,
          "is_generated": false
        },
        {
          "name": "purpose",
          "type": "text",
          "not_null": true,
          "default_value": "'REGISTRATION'::text",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "attempts",
          "type": "integer",
          "not_null": true,
          "default_value": "0",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "max_attempts",
          "type": "integer",
          "not_null": true,
          "default_value": "3",
          "comment": null,
          "is_generated": false
        },
        {
          "name": "expires_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": null,
          "comment": "После этого момента код недействителен (его чистит джоба)",
          "is_generated": false
        },
        {
          "name": "confirmed_at",
          "type": "timestamp with time zone",
          "not_null": false,
          "default_value": null,
          "comment": "NULL — код ещё не использован",
          "is_generated": false
        },
        {
          "name": "created_at",
          "type": "timestamp with time zone",
          "not_null": true,
          "default_value": "now()",
          "comment": null,
          "is_generated": false
        }
      ],
      "constraints": [
        {
          "name": "verification_codes_user_id_fkey",
          "kind": "f",
          "definition": "FOREIGN KEY (user_id) REFERENCES user_svc.users(id) ON DELETE CASCADE"
        },
        {
          "name": "verification_codes_pkey",
          "kind": "p",
          "definition": "PRIMARY KEY (id)"
        }
      ],
      "indexes": [
        {
          "name": "ix_codes_expires_at",
          "definition": "CREATE INDEX ix_codes_expires_at ON user_svc.verification_codes USING btree (expires_at)"
        },
        {
          "name": "ix_codes_user_id",
          "definition": "CREATE INDEX ix_codes_user_id ON user_svc.verification_codes USING btree (user_id)"
        },
        {
          "name": "verification_codes_pkey",
          "definition": "CREATE UNIQUE INDEX verification_codes_pkey ON user_svc.verification_codes USING btree (id)"
        }
      ],
      "triggers": [],
      "row_count": 2
    }
  ],
  "routines": [
    {
      "schema": "inventory_svc",
      "name": "sp_consume_reservation",
      "kind": "procedure",
      "arguments": "IN p_order_id bigint",
      "returns": null,
      "comment": "Списывает зарезервированный товар со склада после оплаты заказа",
      "language": "plpgsql",
      "source": "\nDECLARE\n    r record;\nBEGIN\n    FOR r IN\n        SELECT * FROM inventory_svc.stock_reservations\n        WHERE order_id = p_order_id AND status = 'ACTIVE'\n        FOR UPDATE\n    LOOP\n        -- Товар уезжает покупателю: уменьшаем и физический остаток, и резерв.\n        UPDATE inventory_svc.stock\n        SET on_hand_qty  = on_hand_qty  - r.qty,\n            reserved_qty = reserved_qty - r.qty\n        WHERE product_id = r.product_id;\n\n        UPDATE inventory_svc.stock_reservations\n        SET status = 'CONSUMED', closed_at = now()\n        WHERE id = r.id;\n\n        INSERT INTO inventory_svc.stock_movements (product_id, qty_delta, reason, order_id)\n        VALUES (r.product_id, -r.qty, format('Списание по оплаченному заказу %s', p_order_id), p_order_id);\n    END LOOP;\nEND;\n"
    },
    {
      "schema": "inventory_svc",
      "name": "sp_release_expired_reservations",
      "kind": "procedure",
      "arguments": "",
      "returns": null,
      "comment": "Регламентная процедура: снимает резервы, срок которых истёк. Вызывается джобой",
      "language": "plpgsql",
      "source": "\nDECLARE\n    v_order_id bigint;\nBEGIN\n    FOR v_order_id IN\n        SELECT DISTINCT order_id\n        FROM inventory_svc.stock_reservations\n        WHERE status = 'ACTIVE' AND expires_at < now()\n    LOOP\n        CALL inventory_svc.sp_release_reservation(v_order_id, 'EXPIRED');\n    END LOOP;\nEND;\n"
    },
    {
      "schema": "inventory_svc",
      "name": "sp_release_reservation",
      "kind": "procedure",
      "arguments": "IN p_order_id bigint, IN p_reason text DEFAULT 'RELEASED'::text",
      "returns": null,
      "comment": "Снимает активные резервы заказа и возвращает товар в свободный остаток",
      "language": "plpgsql",
      "source": "\nDECLARE\n    r record;\nBEGIN\n    FOR r IN\n        SELECT * FROM inventory_svc.stock_reservations\n        WHERE order_id = p_order_id AND status = 'ACTIVE'\n        FOR UPDATE\n    LOOP\n        -- Физический остаток не трогаем — товар никуда не уезжал.\n        -- Возвращаем только резерв, и товар снова доступен к продаже.\n        UPDATE inventory_svc.stock\n        SET reserved_qty = reserved_qty - r.qty\n        WHERE product_id = r.product_id;\n\n        UPDATE inventory_svc.stock_reservations\n        SET status = CASE WHEN p_reason = 'EXPIRED' THEN 'EXPIRED' ELSE 'RELEASED' END,\n            closed_at = now()\n        WHERE id = r.id;\n\n        INSERT INTO inventory_svc.stock_movements (product_id, qty_delta, reason, order_id)\n        VALUES (r.product_id, 0, format('Снятие резерва %s шт. по заказу %s (%s)',\n                                        r.qty, p_order_id, p_reason), p_order_id);\n    END LOOP;\nEND;\n"
    },
    {
      "schema": "inventory_svc",
      "name": "sp_reserve_stock",
      "kind": "procedure",
      "arguments": "IN p_order_id bigint, IN p_product_id bigint, IN p_qty integer, IN p_ttl_minutes integer DEFAULT 15",
      "returns": null,
      "comment": "Резервирует товар под заказ. Ошибка P0001 — не хватает остатка, P0002 — товара нет на складе",
      "language": "plpgsql",
      "source": "\nDECLARE\n    v_available integer;\nBEGIN\n    IF p_qty <= 0 THEN\n        RAISE EXCEPTION 'Количество должно быть больше нуля, получено %', p_qty\n            USING ERRCODE = 'P0001';\n    END IF;\n\n    -- FOR UPDATE блокирует строку остатка до конца транзакции.\n    -- ЭТО ОТВЕТ НА ВОПРОС «а если два покупателя одновременно берут последний товар?»:\n    -- второй будет ждать, пока первый завершит операцию, и увидит уже новый остаток.\n    -- Без этой блокировки оба увидели бы «есть 1 шт.» и оба бы зарезервировали.\n    PERFORM 1 FROM inventory_svc.stock WHERE product_id = p_product_id FOR UPDATE;\n\n    IF NOT FOUND THEN\n        RAISE EXCEPTION 'Товар % отсутствует на складе', p_product_id\n            USING ERRCODE = 'P0002';\n    END IF;\n\n    v_available := inventory_svc.fn_available_qty(p_product_id);\n\n    IF v_available < p_qty THEN\n        RAISE EXCEPTION 'Недостаточно товара %: доступно %, запрошено %',\n            p_product_id, v_available, p_qty\n            USING ERRCODE = 'P0001';\n    END IF;\n\n    UPDATE inventory_svc.stock\n    SET reserved_qty = reserved_qty + p_qty\n    WHERE product_id = p_product_id;\n\n    INSERT INTO inventory_svc.stock_reservations (order_id, product_id, qty, status, expires_at)\n    VALUES (p_order_id, p_product_id, p_qty, 'ACTIVE',\n            now() + make_interval(mins => p_ttl_minutes));\n\n    INSERT INTO inventory_svc.stock_movements (product_id, qty_delta, reason, order_id)\n    VALUES (p_product_id, 0, format('Резерв %s шт. под заказ %s', p_qty, p_order_id), p_order_id);\nEND;\n"
    },
    {
      "schema": "inventory_svc",
      "name": "fn_available_qty",
      "kind": "function",
      "arguments": "p_product_id bigint",
      "returns": "integer",
      "comment": "Доступно к продаже = on_hand_qty - reserved_qty. Если товара нет на складе вовсе — 0",
      "language": "sql",
      "source": "\n    SELECT COALESCE(\n        (SELECT on_hand_qty - reserved_qty FROM inventory_svc.stock WHERE product_id = p_product_id),\n        0\n    );\n"
    },
    {
      "schema": "order_svc",
      "name": "sp_change_order_status",
      "kind": "procedure",
      "arguments": "IN p_order_id bigint, IN p_new_status text, IN p_reason text DEFAULT NULL::text, IN p_changed_by text DEFAULT 'system'::text",
      "returns": null,
      "comment": "Меняет статус заказа с проверкой допустимости перехода, пишет историю и событие в outbox. Ошибка P0001 — переход запрещён, P0002 — заказа нет",
      "language": "plpgsql",
      "source": "\nDECLARE\n    v_current_status text;\n    v_user_id        bigint;\n    v_total          numeric(12, 2);\nBEGIN\n    SELECT status, user_id, total_amount\n      INTO v_current_status, v_user_id, v_total\n    FROM order_svc.orders\n    WHERE id = p_order_id\n    FOR UPDATE;\n\n    IF NOT FOUND THEN\n        RAISE EXCEPTION 'Заказ % не найден', p_order_id USING ERRCODE = 'P0002';\n    END IF;\n\n    IF v_current_status = p_new_status THEN\n        RETURN;  -- идемпотентность: повторный вызов не считается ошибкой\n    END IF;\n\n    IF NOT order_svc.fn_is_transition_allowed(v_current_status, p_new_status) THEN\n        RAISE EXCEPTION 'Недопустимый переход статуса заказа %: % -> %',\n            p_order_id, v_current_status, p_new_status\n            USING ERRCODE = 'P0001';\n    END IF;\n\n    UPDATE order_svc.orders\n    SET status           = p_new_status,\n        paid_at          = CASE WHEN p_new_status = 'PAID' THEN now() ELSE paid_at END,\n        cancelled_reason = CASE WHEN p_new_status = 'CANCELLED' THEN p_reason ELSE cancelled_reason END\n    WHERE id = p_order_id;\n\n    INSERT INTO order_svc.order_status_history (order_id, from_status, to_status, reason, changed_by)\n    VALUES (p_order_id, v_current_status, p_new_status, p_reason, p_changed_by);\n\n    -- Событие в outbox — в ТОЙ ЖЕ транзакции, что и смена статуса.\n    -- Либо есть и новый статус, и событие, либо нет ни того, ни другого.\n    INSERT INTO order_svc.outbox_messages (aggregate_id, event_type, payload)\n    VALUES (\n        p_order_id,\n        'ORDER_' || p_new_status,\n        jsonb_build_object(\n            'order_id',     p_order_id,\n            'user_id',      v_user_id,\n            'from_status',  v_current_status,\n            'to_status',    p_new_status,\n            'total_amount', v_total,\n            'reason',       p_reason\n        )\n    );\nEND;\n"
    },
    {
      "schema": "order_svc",
      "name": "fn_is_transition_allowed",
      "kind": "function",
      "arguments": "p_from text, p_to text",
      "returns": "boolean",
      "comment": "Проверка по справочнику order_status_transitions: можно ли перевести заказ из статуса A в статус B",
      "language": "sql",
      "source": "\n    SELECT EXISTS (\n        SELECT 1 FROM order_svc.order_status_transitions\n        WHERE from_status = p_from AND to_status = p_to\n    );\n"
    },
    {
      "schema": "order_svc",
      "name": "fn_order_total",
      "kind": "function",
      "arguments": "p_order_id bigint",
      "returns": "numeric",
      "comment": "Сумма заказа = сумма всех строк заказа. Используется для сверки с orders.total_amount",
      "language": "sql",
      "source": "\n    SELECT COALESCE(sum(line_total), 0)::numeric(12, 2)\n    FROM order_svc.order_items\n    WHERE order_id = p_order_id;\n"
    },
    {
      "schema": "order_svc",
      "name": "fn_recalc_order_total",
      "kind": "function",
      "arguments": "",
      "returns": "trigger",
      "comment": "Триггерная функция: пересчитывает orders.total_amount после изменения позиций заказа",
      "language": "plpgsql",
      "source": "\nDECLARE\n    v_order_id bigint := COALESCE(NEW.order_id, OLD.order_id);\nBEGIN\n    UPDATE order_svc.orders o\n    SET total_amount = COALESCE(\n            (SELECT sum(i.line_total) FROM order_svc.order_items i WHERE i.order_id = v_order_id),\n            0)\n    WHERE o.id = v_order_id;\n\n    RETURN NULL;  -- AFTER-триггер: возвращаемое значение не используется\nEND;\n"
    },
    {
      "schema": "product_svc",
      "name": "fn_log_price_change",
      "kind": "function",
      "arguments": "",
      "returns": "trigger",
      "comment": "Триггерная функция: пишет строку в price_history при изменении цены товара",
      "language": "plpgsql",
      "source": "\nBEGIN\n    -- IS DISTINCT FROM корректно сравнивает значения, даже если одно из них NULL\n    IF NEW.price IS DISTINCT FROM OLD.price THEN\n        INSERT INTO product_svc.price_history (product_id, old_price, new_price)\n        VALUES (OLD.id, OLD.price, NEW.price);\n    END IF;\n    RETURN NEW;\nEND;\n"
    },
    {
      "schema": "product_svc",
      "name": "fn_product_price",
      "kind": "function",
      "arguments": "p_product_id bigint",
      "returns": "numeric",
      "comment": "Актуальная цена активного товара. Ошибка P0002 — товара нет, P0001 — товар неактивен",
      "language": "plpgsql",
      "source": "\nDECLARE\n    v_price     numeric(12, 2);\n    v_is_active boolean;\nBEGIN\n    SELECT price, is_active INTO v_price, v_is_active\n    FROM product_svc.products\n    WHERE id = p_product_id;\n\n    IF NOT FOUND THEN\n        RAISE EXCEPTION 'Товар % не найден', p_product_id\n            USING ERRCODE = 'P0002';\n    END IF;\n\n    IF NOT v_is_active THEN\n        RAISE EXCEPTION 'Товар % снят с продажи', p_product_id\n            USING ERRCODE = 'P0001';\n    END IF;\n\n    RETURN v_price;\nEND;\n"
    },
    {
      "schema": "user_svc",
      "name": "fn_is_email_taken",
      "kind": "function",
      "arguments": "p_email text",
      "returns": "boolean",
      "comment": "Возвращает true, если пользователь с таким email уже зарегистрирован (без учёта регистра)",
      "language": "sql",
      "source": "\n    SELECT EXISTS (\n        SELECT 1 FROM user_svc.users WHERE lower(email) = lower(p_email)\n    );\n"
    }
  ],
  "foreign_keys": [
    {
      "from_schema": "order_svc",
      "from_table": "order_items",
      "to_schema": "order_svc",
      "to_table": "orders",
      "definition": "FOREIGN KEY (order_id) REFERENCES order_svc.orders(id) ON DELETE CASCADE"
    },
    {
      "from_schema": "order_svc",
      "from_table": "order_status_history",
      "to_schema": "order_svc",
      "to_table": "orders",
      "definition": "FOREIGN KEY (order_id) REFERENCES order_svc.orders(id) ON DELETE CASCADE"
    },
    {
      "from_schema": "product_svc",
      "from_table": "price_history",
      "to_schema": "product_svc",
      "to_table": "products",
      "definition": "FOREIGN KEY (product_id) REFERENCES product_svc.products(id) ON DELETE CASCADE"
    },
    {
      "from_schema": "product_svc",
      "from_table": "products",
      "to_schema": "product_svc",
      "to_table": "categories",
      "definition": "FOREIGN KEY (category_id) REFERENCES product_svc.categories(id)"
    },
    {
      "from_schema": "user_svc",
      "from_table": "notifications",
      "to_schema": "user_svc",
      "to_table": "users",
      "definition": "FOREIGN KEY (user_id) REFERENCES user_svc.users(id) ON DELETE CASCADE"
    },
    {
      "from_schema": "user_svc",
      "from_table": "verification_codes",
      "to_schema": "user_svc",
      "to_table": "users",
      "definition": "FOREIGN KEY (user_id) REFERENCES user_svc.users(id) ON DELETE CASCADE"
    }
  ]
};
