-- Couple-scoped subscriptions: either partner's active purchase unlocks both.
CREATE TABLE IF NOT EXISTS subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    app_user_id TEXT NOT NULL UNIQUE,
    original_transaction_id TEXT,
    product_id TEXT,
    status TEXT NOT NULL,
    is_trial BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ,
    environment TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS subscriptions_user_idx ON subscriptions(user_id);
CREATE INDEX IF NOT EXISTS subscriptions_original_txn_idx
    ON subscriptions(original_transaction_id)
    WHERE original_transaction_id IS NOT NULL;

-- RevenueCat delivers at-least-once; skip already-seen event ids.
CREATE TABLE IF NOT EXISTS subscription_events (
    event_id TEXT PRIMARY KEY,
    received_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
