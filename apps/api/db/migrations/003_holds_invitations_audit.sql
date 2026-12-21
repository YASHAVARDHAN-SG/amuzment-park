CREATE TABLE IF NOT EXISTS booking_holds (
  id UUID PRIMARY KEY,
  booking_id UUID NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'held'
    CHECK (status IN ('held', 'checkout', 'released', 'expired', 'converted')),
  expires_at TIMESTAMPTZ NOT NULL,
  released_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((status IN ('released', 'expired', 'converted')) = (released_at IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS booking_holds_user_active_idx
  ON booking_holds (user_id, expires_at)
  WHERE status IN ('held', 'checkout');
CREATE INDEX IF NOT EXISTS booking_holds_expiry_idx
  ON booking_holds (expires_at)
  WHERE status IN ('held', 'checkout');

CREATE TABLE IF NOT EXISTS operator_invitations (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  invited_by UUID REFERENCES users(id) ON DELETE SET NULL,
  accepted_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (status <> 'accepted' OR (accepted_at IS NOT NULL AND accepted_user_id IS NOT NULL))
    AND (status <> 'revoked' OR revoked_at IS NOT NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS operator_invitations_pending_email_idx
  ON operator_invitations (LOWER(email)) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS operator_invitations_expiry_idx
  ON operator_invitations (expires_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  request_id TEXT,
  ip_address INET,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_logs_created_idx
  ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_created_idx
  ON audit_logs (actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx
  ON audit_logs (entity_type, entity_id, created_at DESC);
