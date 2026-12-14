CREATE TABLE IF NOT EXISTS addons (
  id UUID PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  per_admission BOOLEAN NOT NULL DEFAULT FALSE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS promo_codes (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
  discount_value INTEGER NOT NULL CHECK (
    discount_value > 0 AND (discount_type <> 'percent' OR discount_value <= 100)
  ),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  starts_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  max_redemptions INTEGER CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (expires_at IS NULL OR starts_at IS NULL OR expires_at > starts_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS promo_codes_normalized_code_idx
  ON promo_codes (UPPER(code));
CREATE INDEX IF NOT EXISTS promo_codes_active_window_idx
  ON promo_codes (active, starts_at, expires_at);

CREATE TABLE IF NOT EXISTS booking_items (
  id UUID PRIMARY KEY,
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  line_number SMALLINT NOT NULL CHECK (line_number > 0),
  item_type TEXT NOT NULL CHECK (item_type IN ('ticket', 'add_on')),
  ticket_type_id UUID REFERENCES ticket_types(id),
  add_on_id UUID REFERENCES addons(id),
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (booking_id, line_number),
  CHECK (
    (item_type = 'ticket' AND ticket_type_id IS NOT NULL AND add_on_id IS NULL)
    OR (item_type = 'add_on' AND add_on_id IS NOT NULL AND ticket_type_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS booking_items_booking_idx
  ON booking_items (booking_id);
CREATE INDEX IF NOT EXISTS booking_items_addon_idx
  ON booking_items (add_on_id) WHERE add_on_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS booking_guests (
  id UUID PRIMARY KEY,
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  guest_number SMALLINT NOT NULL CHECK (guest_number > 0),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (booking_id, guest_number)
);

CREATE INDEX IF NOT EXISTS booking_guests_booking_idx
  ON booking_guests (booking_id);

ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS guest_count INTEGER NOT NULL DEFAULT 0 CHECK (guest_count >= 0);
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS promo_code_id UUID REFERENCES promo_codes(id) ON DELETE SET NULL;
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS promo_discount_cents INTEGER NOT NULL DEFAULT 0 CHECK (promo_discount_cents >= 0);
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS reschedule_count SMALLINT NOT NULL DEFAULT 0 CHECK (reschedule_count BETWEEN 0 AND 1);
ALTER TABLE bookings
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

UPDATE bookings AS b
SET guest_count = b.quantity * tt.admissions_per_pass
FROM ticket_types AS tt
WHERE b.ticket_type_id = tt.id
  AND b.guest_count = 0;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'bookings'::regclass
      AND conname = 'bookings_status_check'
  ) THEN
    ALTER TABLE bookings DROP CONSTRAINT bookings_status_check;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'bookings'::regclass
      AND conname = 'bookings_status_check'
  ) THEN
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_status_check
      CHECK (status IN ('pending', 'confirmed', 'expired', 'cancelled')) NOT VALID;
  END IF;
END
$$;

ALTER TABLE bookings VALIDATE CONSTRAINT bookings_status_check;
CREATE INDEX IF NOT EXISTS bookings_promo_code_idx
  ON bookings (promo_code_id) WHERE promo_code_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS bookings_status_expiry_idx
  ON bookings (status, expires_at);

CREATE TABLE IF NOT EXISTS promo_code_redemptions (
  id UUID PRIMARY KEY,
  promo_code_id UUID NOT NULL REFERENCES promo_codes(id),
  user_id UUID NOT NULL REFERENCES users(id),
  booking_id UUID NOT NULL UNIQUE REFERENCES bookings(id),
  discount_cents INTEGER NOT NULL CHECK (discount_cents >= 0),
  redeemed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (promo_code_id, booking_id)
);

CREATE INDEX IF NOT EXISTS promo_redemptions_user_idx
  ON promo_code_redemptions (user_id, redeemed_at DESC);
CREATE INDEX IF NOT EXISTS promo_redemptions_code_idx
  ON promo_code_redemptions (promo_code_id, redeemed_at DESC);

INSERT INTO addons (id, slug, name, description, price_cents, per_admission)
VALUES
  ('a8000000-0000-4000-8000-000000000001', 'fast-pass', 'Fast Pass',
   'Priority access to eligible attractions.', 1200, TRUE),
  ('a8000000-0000-4000-8000-000000000002', 'parking', 'All-Day Parking',
   'Convenient parking for one vehicle.', 1800, FALSE),
  ('a8000000-0000-4000-8000-000000000003', 'meal-combo', 'Meal Combo',
   'A park meal and non-alcoholic drink.', 1400, TRUE)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO promo_codes (id, code, discount_type, discount_value)
VALUES
  ('a8100000-0000-4000-8000-000000000001', 'PARK10', 'percent', 10)
ON CONFLICT (code) DO NOTHING;
