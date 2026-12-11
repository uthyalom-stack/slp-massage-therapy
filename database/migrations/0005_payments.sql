ALTER TABLE bookings ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE bookings ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'awaiting_payment';
ALTER TABLE bookings ADD COLUMN payment_code TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN booking_expires_at TEXT;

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
