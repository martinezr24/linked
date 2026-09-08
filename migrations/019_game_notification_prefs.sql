-- Per-user, per-game toggle for "it's your turn" push notifications.
-- A missing row means enabled: notifications are opt-out.
CREATE TABLE IF NOT EXISTS game_notification_prefs (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    game_type TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id, game_type)
);
