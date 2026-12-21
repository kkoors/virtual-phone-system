export type Role = "client" | "admin";

export type SubscriptionStatus =
  | "none"
  | "active"
  | "past_due"
  | "canceled"
  | "manual";

export type User = {
  id: string;
  email: string;
  password_hash: string;
  password_salt: string;
  role: Role;
  first_name: string;
  last_name: string;
  company: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  zip: string | null;
  plan_id: string | null;
  subscription_status: SubscriptionStatus;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  voipms_client_id: string | null;
  voipms_status: string;
  theme_id: string | null;
  created_at: string;
  updated_at: string;
};

export type Plan = {
  id: string;
  name: string;
  slug: string;
  description: string;
  monthly_price_cents: number;
  currency: string;
  stripe_price_id: string | null;
  max_dids: number;
  max_subaccounts: number;
  max_voicemails: number;
  allow_forwarding: number;
  allow_ivr: number;
  allow_ring_groups: number;
  allow_recording: number;
  allow_time_conditions: number;
  allow_callerid_filter: number;
  did_monthly: string;
  did_setup: string;
  did_minute: string;
  active: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
};

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: User | null;
    theme: import("./config/themes").ThemeId;
    enabledFeatures: string[];
  };
};

export type FeatureFlag =
  | "allow_forwarding"
  | "allow_ivr"
  | "allow_ring_groups"
  | "allow_recording"
  | "allow_time_conditions"
  | "allow_callerid_filter";
