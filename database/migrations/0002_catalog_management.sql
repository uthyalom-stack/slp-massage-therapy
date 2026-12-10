PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS service_categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE services ADD COLUMN category_id TEXT REFERENCES service_categories(id);
ALTER TABLE services ADD COLUMN image_url TEXT NOT NULL DEFAULT '';
ALTER TABLE services ADD COLUMN options_json TEXT NOT NULL DEFAULT '[]';

INSERT OR IGNORE INTO service_categories (id, name, description, sort_order) VALUES
('quick-treatments', 'Quick Treatments', 'A shorter session to make space for a reset.', 1),
('relaxation-treatments', 'Relaxation Treatments', 'Longer sessions to help you unwind.', 2),
('desire-treatments', 'Desire Treatments', 'Extended sessions tailored around your preferences.', 3);

UPDATE services SET category_id = 'quick-treatments',
  options_json = '["Gentle Swedish","Soothing Touch","Warm Compress"]'
WHERE id = 'quick-calm-cozy';
UPDATE services SET category_id = 'relaxation-treatments',
  options_json = '["Intense Deep Tissue","Flowing Thai","Muscle Melt"]'
WHERE id = 'relaxation-deep-dive';
UPDATE services SET category_id = 'desire-treatments',
  options_json = '["Full Body Deep Tissue","Custom Blend"]'
WHERE id = 'desire-total-bliss';

CREATE INDEX IF NOT EXISTS idx_services_category_sort ON services(category_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_sort ON service_categories(sort_order, name);

CREATE TABLE IF NOT EXISTS add_ons (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_ngn INTEGER NOT NULL CHECK (price_ngn >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT OR IGNORE INTO add_ons (id, name, description, price_ngn, sort_order) VALUES
('sensual-oils-candles', 'Sensual oils and candles', 'An optional finishing touch for your session.', 30000, 1),
('massage-tools', 'Massage tools', 'Optional massage tools for your session.', 25000, 2);

ALTER TABLE bookings ADD COLUMN treatment_option TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN addon_ids_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE bookings ADD COLUMN addon_total_ngn INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN service_name_snapshot TEXT NOT NULL DEFAULT '';
ALTER TABLE bookings ADD COLUMN service_price_snapshot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN service_duration_snapshot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN addon_names_snapshot TEXT NOT NULL DEFAULT '';
