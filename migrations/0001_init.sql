-- Application schema for the Virtual Phone portal.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('client', 'admin')),
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  company TEXT,
  phone TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  country TEXT,
  zip TEXT,
  plan_id TEXT,
  subscription_status TEXT NOT NULL DEFAULT 'none',
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  voipms_client_id TEXT,
  voipms_status TEXT NOT NULL DEFAULT 'not_provisioned',
  voipms_client_password TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL,
  monthly_price_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  stripe_price_id TEXT,
  max_dids INTEGER NOT NULL,
  max_subaccounts INTEGER NOT NULL,
  max_voicemails INTEGER NOT NULL,
  allow_forwarding INTEGER NOT NULL DEFAULT 1,
  allow_ivr INTEGER NOT NULL DEFAULT 0,
  allow_ring_groups INTEGER NOT NULL DEFAULT 0,
  allow_recording INTEGER NOT NULL DEFAULT 0,
  allow_time_conditions INTEGER NOT NULL DEFAULT 0,
  allow_callerid_filter INTEGER NOT NULL DEFAULT 0,
  did_monthly TEXT NOT NULL DEFAULT '4.95',
  did_setup TEXT NOT NULL DEFAULT '1.00',
  did_minute TEXT NOT NULL DEFAULT '0.00',
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stripe_invoice_id TEXT,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'usd',
  status TEXT NOT NULL,
  hosted_invoice_url TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE dids (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  did TEXT NOT NULL,
  description TEXT,
  billing_type INTEGER NOT NULL DEFAULT 2,
  routing TEXT,
  status TEXT NOT NULL,
  test_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, did)
);

CREATE TABLE subaccounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  voipms_id TEXT,
  account TEXT NOT NULL,
  username TEXT NOT NULL,
  description TEXT,
  callerid_number TEXT,
  record_calls INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE features (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  voipms_id TEXT NOT NULL,
  name TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE order_attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  did TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_dids_user ON dids(user_id);
CREATE INDEX idx_subaccounts_user ON subaccounts(user_id);
CREATE INDEX idx_features_user ON features(user_id, kind);
CREATE INDEX idx_invoices_user ON invoices(user_id);

INSERT INTO plans (
  id, name, slug, description, monthly_price_cents, stripe_price_id,
  max_dids, max_subaccounts, max_voicemails,
  allow_forwarding, allow_ivr, allow_ring_groups, allow_recording,
  allow_time_conditions, allow_callerid_filter,
  did_monthly, did_setup, did_minute, active, sort_order, created_at, updated_at
) VALUES
(
  'plan_starter', 'Starter', 'starter',
  'One number and one SIP device for a solo office or remote desk.',
  1900, NULL, 1, 1, 1, 1, 0, 0, 0, 0, 0, '4.95', '1.00', '0.00', 1, 1,
  '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'
),
(
  'plan_business', 'Business', 'business',
  'A small team line with IVR, ring groups, and call recording.',
  4900, NULL, 5, 5, 5, 1, 1, 1, 1, 0, 1, '4.95', '1.00', '0.00', 1, 2,
  '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'
),
(
  'plan_office', 'Office', 'office',
  'Multi-number phone system with schedules, filters, and room for growth.',
  9900, NULL, 20, 20, 20, 1, 1, 1, 1, 1, 1, '3.95', '0.50', '0.00', 1, 3,
  '2026-12-21T00:00:00.000Z', '2026-12-21T00:00:00.000Z'
);
