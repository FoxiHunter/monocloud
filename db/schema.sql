CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    email text NOT NULL UNIQUE,
    handle text NOT NULL,
    display_name text NOT NULL,
    password_hash text NOT NULL,
    balance_kop bigint NOT NULL DEFAULT 0 CHECK (balance_kop >= 0),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS operations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id text NOT NULL REFERENCES users (id),
    kind text NOT NULL CHECK (kind IN ('topup', 'bonus')),
    amount_kop bigint NOT NULL CHECK (amount_kop > 0),
    key text NOT NULL UNIQUE,
    note text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS operations_user_created_idx
    ON operations (user_id, created_at DESC, id DESC);
