PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tagline TEXT NOT NULL,
  description TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  price_ngn INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  service_id TEXT NOT NULL,
  preferred_date TEXT NOT NULL,
  preferred_time TEXT NOT NULL,
  location_type TEXT NOT NULL CHECK (location_type IN ('home', 'client_location', 'discuss')),
  address TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'completed', 'cancelled')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (service_id) REFERENCES services(id)
);

CREATE INDEX IF NOT EXISTS idx_bookings_date_status ON bookings(preferred_date, status);
CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON bookings(created_at DESC);

CREATE TABLE IF NOT EXISTS testimonials (
  id TEXT PRIMARY KEY,
  client_name TEXT NOT NULL,
  quote TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO services (id, name, tagline, description, duration_minutes, price_ngn, sort_order) VALUES
('quick-calm-cozy', 'Calm & Cozy', 'A gentle reset', 'A shorter session designed around gentle Swedish techniques, soothing touch or a warm compress.', 30, 72000, 1),
('relaxation-deep-dive', 'Deep Dive', 'Let the tension go', 'A longer relaxation session with options including intense deep tissue, flowing Thai or Muscle Melt.', 60, 130000, 2),
('desire-total-bliss', 'Total Bliss', 'Time to fully unwind', 'An extended session with full-body deep tissue or a custom blend tailored after a consultation.', 90, 205000, 3);

INSERT OR IGNORE INTO site_settings (key, value) VALUES
('business_name', 'SLP Massage Therapy'),
('tagline', 'Your wellness. Your experience.'),
('phone_display', '0812 270 1228'),
('email_display', 'slpmassage@yahoo.com'),
('whatsapp_number', '2348122701228'),
('service_area', 'To be confirmed'),
('booking_notice', 'Appointments are requests until SLP confirms your preferred time.');
