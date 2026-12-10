PRAGMA foreign_keys = ON;

ALTER TABLE bookings ADD COLUMN phone_normalized TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN reminder_sent_at TEXT;
UPDATE bookings SET phone_normalized = CASE WHEN substr(replace(replace(replace(replace(replace(replace(phone,' ',''),'+',''),'-',''),'(',''),')',''),'.',''),1,1)='0' THEN '234'||substr(replace(replace(replace(replace(replace(replace(phone,' ',''),'+',''),'-',''),'(',''),')',''),'.',''),2) ELSE replace(replace(replace(replace(replace(replace(phone,' ',''),'+',''),'-',''),'(',''),')',''),'.','') END WHERE phone_normalized='';

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  phone_normalized TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO customers (id,phone_normalized,customer_name,phone,email) SELECT lower(hex(randomblob(16))),phone_normalized,MAX(customer_name),MAX(phone),MAX(email) FROM bookings WHERE phone_normalized<>'' GROUP BY phone_normalized;
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(customer_name);

CREATE TABLE IF NOT EXISTS booking_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL,
  old_status TEXT,
  new_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE
);
INSERT INTO booking_events (id,booking_id,old_status,new_status,note,actor) SELECT lower(hex(randomblob(16))),id,NULL,status,'Existing booking imported into booking history','migration' FROM bookings;
CREATE INDEX IF NOT EXISTS idx_booking_events_booking ON booking_events(booking_id, created_at);

CREATE TABLE IF NOT EXISTS blocked_dates (
  id TEXT PRIMARY KEY,
  block_date TEXT NOT NULL,
  all_day INTEGER NOT NULL DEFAULT 1,
  start_time TEXT,
  end_time TEXT,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_blocked_dates_date ON blocked_dates(block_date);

CREATE TABLE IF NOT EXISTS testimonials (
  id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  quote TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_started_at INTEGER NOT NULL
);
