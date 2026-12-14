CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'visitor' CHECK (role IN ('visitor', 'operator', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS admin_mfa (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  secret_encrypted TEXT,
  pending_secret_encrypted TEXT,
  pending_expires_at TIMESTAMPTZ,
  last_used_step BIGINT NOT NULL DEFAULT -1,
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  failure_window_started_at TIMESTAMPTZ,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ticket_types (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  daily_capacity INTEGER NOT NULL CHECK (daily_capacity > 0),
  admissions_per_pass INTEGER NOT NULL DEFAULT 1 CHECK (admissions_per_pass > 0),
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS rides (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  minimum_height_cm INTEGER,
  status TEXT NOT NULL CHECK (status IN ('open', 'maintenance', 'closed')),
  estimated_wait_mins INTEGER NOT NULL DEFAULT 0 CHECK (estimated_wait_mins >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bookings (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  ticket_type_id UUID NOT NULL REFERENCES ticket_types(id),
  visit_date DATE NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 10),
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL,
  stripe_session_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS bookings_capacity_idx
  ON bookings (ticket_type_id, visit_date, status, expires_at);
CREATE INDEX IF NOT EXISTS bookings_user_idx
  ON bookings (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tickets (
  id UUID PRIMARY KEY,
  booking_id UUID NOT NULL REFERENCES bookings(id),
  token UUID NOT NULL UNIQUE,
  used_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS entries (
  id UUID PRIMARY KEY,
  ticket_id UUID NOT NULL UNIQUE REFERENCES tickets(id),
  entered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE ticket_types
  ADD COLUMN IF NOT EXISTS admissions_per_pass INTEGER NOT NULL DEFAULT 1 CHECK (admissions_per_pass > 0);
