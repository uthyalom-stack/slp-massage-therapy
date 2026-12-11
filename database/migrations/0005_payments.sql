ALTER TABLE bookings ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE bookings ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'awaiting_payment';
ALTER TABLE bookings ADD COLUMN payment_code TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN booking_expires_at TEXT;
UPDATE bookings SET payment_status='legacy' WHERE payment_code='' AND payment_status='awaiting_payment';

CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_payment_code ON bookings(payment_code) WHERE payment_code <> '';
CREATE INDEX IF NOT EXISTS idx_bookings_payment_expiry ON bookings(payment_status, booking_expires_at);

CREATE TABLE IF NOT EXISTS payment_transactions (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE,
  payment_code TEXT NOT NULL UNIQUE,
  method TEXT NOT NULL CHECK (method IN ('manual','flutterwave','paystack')),
  amount_ngn INTEGER NOT NULL CHECK (amount_ngn >= 0),
  status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment','submitted','verified','rejected','paid','failed','expired')),
  provider_reference TEXT UNIQUE,
  transfer_reference TEXT NOT NULL DEFAULT '',
  receipt_key TEXT NOT NULL DEFAULT '',
  rejection_reason TEXT NOT NULL DEFAULT '',
  verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_status ON payment_transactions(status, created_at DESC);
INSERT OR IGNORE INTO site_settings (key,value) VALUES
('payment_manual_enabled','true'),
('payment_flutterwave_enabled','false'),
('payment_paystack_enabled','false'),
('payment_manual_account_name',''),
('payment_manual_bank_name',''),
('payment_manual_account_number',''),
('payment_hold_hours','48');

UPDATE site_settings SET value='Full payment is required to secure your appointment. Manual transfers are confirmed after SLP verifies the funds.' WHERE key='booking_notice' AND value='Appointments are requests until SLP confirms your preferred time.';
UPDATE site_settings SET value='Your selected appointment is held for up to 48 hours while payment is completed. Manual bank transfers are confirmed after SLP verifies the funds in her account.' WHERE key='booking_policy' AND value='Please wait for SLP to confirm your appointment request.';
UPDATE site_settings SET value='Appointments are secured after full payment is verified. Manual bank transfers require SLP to verify the funds before confirmation.' WHERE key='terms_text' AND value='Appointments are subject to confirmation by SLP.';
UPDATE site_settings SET value='Choose your service, preferred style, optional extras and appointment time. Pay the full amount to secure your booking.' WHERE key='booking_description' AND value='Choose your service, preferred style and any optional extras. SLP will reply to confirm your preferred time, location and availability.';
UPDATE site_settings SET value='Complete full payment to secure your selected appointment. Manual transfers are verified by SLP before confirmation.' WHERE key='booking_aside_description' AND value='SLP will reply to confirm availability, final details and your preferred location.';
UPDATE site_settings SET value='Your appointment is held for up to 48 hours while payment is completed. Manual transfers are confirmed after SLP verifies receipt of funds.' WHERE key='booking_legal' AND value='Your request is not confirmed until SLP replies. Your details are used only to respond to this request.';
