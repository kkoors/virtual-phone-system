ALTER TABLE users ADD COLUMN theme_id TEXT;

CREATE TABLE site_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO site_settings (key, value) VALUES
  ('default_theme', 'paper'),
  ('enabled_features', '["billing","setup","numbers","subaccounts","routing","voicemail","forwarding","ivr","ring_groups","schedules","filters","calls","recordings"]');
