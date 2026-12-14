CREATE TABLE IF NOT EXISTS games (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  controls TEXT NOT NULL,
  instructions TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds > 0),
  practice_available BOOLEAN NOT NULL DEFAULT TRUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  config JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS games_active_category_idx
  ON games (category, title) WHERE active;

CREATE TABLE IF NOT EXISTS game_sessions (
  id UUID PRIMARY KEY,
  game_id UUID NOT NULL REFERENCES games(id),
  user_id UUID NOT NULL REFERENCES users(id),
  mode TEXT NOT NULL CHECK (mode IN ('practice', 'ranked')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'completed', 'expired', 'rejected')),
  server_seed_hash TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at > started_at),
  CHECK ((status IN ('completed', 'expired', 'rejected')) = (finished_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS game_sessions_user_active_idx
  ON game_sessions (user_id, game_id, started_at DESC)
  WHERE status = 'active';
CREATE INDEX IF NOT EXISTS game_sessions_expiry_idx
  ON game_sessions (expires_at) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS game_session_actions (
  session_id UUID NOT NULL REFERENCES game_sessions(id) ON DELETE CASCADE,
  action_number INTEGER NOT NULL CHECK (action_number > 0),
  action_data JSONB NOT NULL,
  client_action_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (session_id, action_number)
);

CREATE INDEX IF NOT EXISTS game_actions_received_idx
  ON game_session_actions (received_at);

CREATE TABLE IF NOT EXISTS game_scores (
  id UUID PRIMARY KEY,
  session_id UUID NOT NULL UNIQUE REFERENCES game_sessions(id),
  game_id UUID NOT NULL REFERENCES games(id),
  user_id UUID NOT NULL REFERENCES users(id),
  score INTEGER NOT NULL CHECK (score >= 0),
  points_awarded INTEGER NOT NULL DEFAULT 0 CHECK (points_awarded >= 0),
  leaderboard_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  achieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  park_date DATE NOT NULL,
  validation_details JSONB NOT NULL DEFAULT '{}'::JSONB,
  UNIQUE (session_id, game_id)
);

CREATE INDEX IF NOT EXISTS game_scores_leaderboard_idx
  ON game_scores (game_id, park_date DESC, score DESC, achieved_at)
  WHERE leaderboard_eligible;
CREATE INDEX IF NOT EXISTS game_scores_user_idx
  ON game_scores (user_id, achieved_at DESC);
CREATE INDEX IF NOT EXISTS game_scores_game_period_idx
  ON game_scores (game_id, achieved_at DESC)
  WHERE leaderboard_eligible;
