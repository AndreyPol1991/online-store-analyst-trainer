-- =============================================================================
-- 01. ТАБЛИЦЫ СЕРВИСА ПОЛЬЗОВАТЕЛЕЙ (user-service)
-- =============================================================================
-- Читать так: сначала смотрим, какие СУЩНОСТИ есть у сервиса, какие у них поля,
-- какие ограничения (NOT NULL, UNIQUE, CHECK) и как они связаны (FOREIGN KEY).
-- Это и есть «модель данных» из ваших требований.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Пользователи
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_svc.users (
    id            bigserial   PRIMARY KEY,
    email         text        NOT NULL,
    phone         text        NOT NULL,
    full_name     text        NOT NULL,
    password_hash text        NOT NULL,
    status        text        NOT NULL DEFAULT 'PENDING_VERIFICATION',
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),

    -- CHECK — ограничение на значения. Статус может быть только из этого списка.
    -- Аналитику: это «статусная модель» пользователя, зафиксированная в базе.
    CONSTRAINT ck_users_status CHECK (
        status IN ('PENDING_VERIFICATION', 'ACTIVE', 'BLOCKED')
    )
);

-- UNIQUE-индекс по lower(email): база сама не даст создать двух пользователей
-- с одинаковой почтой, даже если один написал IVAN@, а другой ivan@.
-- Проверка в коде (валидатор) — это удобство для пользователя,
-- проверка в базе — это гарантия целостности. Нужны обе.
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email ON user_svc.users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_phone ON user_svc.users (phone);

COMMENT ON TABLE  user_svc.users               IS 'Зарегистрированные пользователи магазина';
COMMENT ON COLUMN user_svc.users.status        IS 'PENDING_VERIFICATION — ждёт подтверждения; ACTIVE — активен; BLOCKED — заблокирован';
COMMENT ON COLUMN user_svc.users.password_hash IS 'ХЕШ пароля. Открытые пароли не хранят НИКОГДА';


-- -----------------------------------------------------------------------------
-- Коды подтверждения
-- -----------------------------------------------------------------------------
-- Классический сценарий: зарегистрировался -> получил код -> ввёл код -> активен.
-- Обратите внимание на поля attempts / max_attempts / expires_at:
-- это ровно те бизнес-правила, которые аналитик описывает в требованиях
-- («код живёт 15 минут», «не более 3 попыток ввода»).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_svc.verification_codes (
    id           bigserial   PRIMARY KEY,
    user_id      bigint      NOT NULL REFERENCES user_svc.users (id) ON DELETE CASCADE,
    code         text        NOT NULL,
    purpose      text        NOT NULL DEFAULT 'REGISTRATION',
    attempts     integer     NOT NULL DEFAULT 0,
    max_attempts integer     NOT NULL DEFAULT 3,
    expires_at   timestamptz NOT NULL,
    confirmed_at timestamptz,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_codes_user_id    ON user_svc.verification_codes (user_id);
CREATE INDEX IF NOT EXISTS ix_codes_expires_at ON user_svc.verification_codes (expires_at);

COMMENT ON TABLE  user_svc.verification_codes              IS 'Одноразовые коды подтверждения регистрации';
COMMENT ON COLUMN user_svc.verification_codes.expires_at   IS 'После этого момента код недействителен (его чистит джоба)';
COMMENT ON COLUMN user_svc.verification_codes.confirmed_at IS 'NULL — код ещё не использован';


-- -----------------------------------------------------------------------------
-- Уведомления
-- -----------------------------------------------------------------------------
-- Сюда order-service присылает события через свой outbox, а user-service
-- сохраняет их как письма пользователю. Реальной отправки почты нет —
-- на учебном стенде «отправка» = запись в таблицу и строка в логе.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS user_svc.notifications (
    id         bigserial   PRIMARY KEY,
    user_id    bigint      NOT NULL REFERENCES user_svc.users (id) ON DELETE CASCADE,
    channel    text        NOT NULL DEFAULT 'EMAIL' CHECK (channel IN ('EMAIL', 'SMS', 'PUSH')),
    subject    text        NOT NULL,
    body       text        NOT NULL,
    status     text        NOT NULL DEFAULT 'SENT' CHECK (status IN ('NEW', 'SENT', 'FAILED')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_notifications_user_id ON user_svc.notifications (user_id, created_at DESC);

COMMENT ON TABLE user_svc.notifications IS 'Уведомления пользователю (на стенде — просто журнал)';


-- ТРИГГЕРЫ на автозаполнение updated_at
DROP TRIGGER IF EXISTS trg_users_updated_at ON user_svc.users;
CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON user_svc.users
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_set_updated_at();
