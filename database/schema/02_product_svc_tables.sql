-- =============================================================================
-- 02. ТАБЛИЦЫ СЕРВИСА ТОВАРОВ (product-service)
-- =============================================================================

CREATE TABLE IF NOT EXISTS product_svc.categories (
    id        bigserial PRIMARY KEY,
    code      text      NOT NULL UNIQUE,   -- машинный код: 'electronics'
    name      text      NOT NULL,          -- название для человека: 'Электроника'
    is_active boolean   NOT NULL DEFAULT true
);

COMMENT ON TABLE  product_svc.categories      IS 'Категории каталога';
COMMENT ON COLUMN product_svc.categories.code IS 'Машинный код категории — по нему фильтрует фронтенд';


CREATE TABLE IF NOT EXISTS product_svc.products (
    id          bigserial      PRIMARY KEY,
    sku         text           NOT NULL UNIQUE,
    name        text           NOT NULL,
    description text           NOT NULL DEFAULT '',
    category_id bigint         NOT NULL REFERENCES product_svc.categories (id),
    price       numeric(12, 2) NOT NULL,
    -- В базе хранится ПУТЬ к картинке, а не сама картинка.
    -- Файлы лежат отдельно (у нас — в frontend/img, в проде — в CDN или S3).
    -- Хранить изображения прямо в базе — плохая практика: она раздувается,
    -- резервные копии становятся огромными, отдача файлов замедляется.
    image_url   text,
    is_active   boolean        NOT NULL DEFAULT true,
    created_at  timestamptz    NOT NULL DEFAULT now(),
    updated_at  timestamptz    NOT NULL DEFAULT now(),

    -- Цена не может быть отрицательной. Это правило живёт в базе,
    -- поэтому его невозможно обойти даже прямым UPDATE мимо приложения.
    CONSTRAINT ck_products_price_positive CHECK (price > 0)
);

CREATE INDEX IF NOT EXISTS ix_products_category ON product_svc.products (category_id);
CREATE INDEX IF NOT EXISTS ix_products_active   ON product_svc.products (is_active) WHERE is_active;

COMMENT ON TABLE  product_svc.products       IS 'Карточки товаров';
COMMENT ON COLUMN product_svc.products.sku   IS 'Артикул — уникальный код товара (то, что на слайде с Wildberries называется «Артикул»)';
COMMENT ON COLUMN product_svc.products.price IS 'Текущая цена, рубли. Тип numeric — деньги НИКОГДА не хранят во float';
COMMENT ON COLUMN product_svc.products.image_url IS 'Относительный путь к изображению товара. Сам файл в базе не хранится';


-- -----------------------------------------------------------------------------
-- История цен — заполняется ТРИГГЕРОМ, а не кодом сервиса
-- -----------------------------------------------------------------------------
-- Отличный пример для занятия: разработчик может забыть записать историю,
-- аналитик может забыть про неё написать. Триггер не забывает никогда.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS product_svc.price_history (
    id         bigserial      PRIMARY KEY,
    product_id bigint         NOT NULL REFERENCES product_svc.products (id) ON DELETE CASCADE,
    old_price  numeric(12, 2) NOT NULL,
    new_price  numeric(12, 2) NOT NULL,
    changed_at timestamptz    NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_price_history_product ON product_svc.price_history (product_id, changed_at DESC);

COMMENT ON TABLE product_svc.price_history IS 'История изменения цен. Заполняется триггером trg_products_price_history';


CREATE OR REPLACE FUNCTION product_svc.fn_log_price_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    -- IS DISTINCT FROM корректно сравнивает значения, даже если одно из них NULL
    IF NEW.price IS DISTINCT FROM OLD.price THEN
        INSERT INTO product_svc.price_history (product_id, old_price, new_price)
        VALUES (OLD.id, OLD.price, NEW.price);
    END IF;
    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION product_svc.fn_log_price_change() IS
    'Триггерная функция: пишет строку в price_history при изменении цены товара';

DROP TRIGGER IF EXISTS trg_products_price_history ON product_svc.products;
CREATE TRIGGER trg_products_price_history
    AFTER UPDATE ON product_svc.products
    FOR EACH ROW
    EXECUTE FUNCTION product_svc.fn_log_price_change();

DROP TRIGGER IF EXISTS trg_products_updated_at ON product_svc.products;
CREATE TRIGGER trg_products_updated_at
    BEFORE UPDATE ON product_svc.products
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_set_updated_at();
