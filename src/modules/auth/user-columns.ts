export const USER_COLUMNS = [
  "id",
  "email",
  "password_hash",
  "password_salt",
  "role",
  "first_name",
  "last_name",
  "company",
  "phone",
  "address",
  "city",
  "state",
  "country",
  "zip",
  "plan_id",
  "subscription_status",
  "stripe_customer_id",
  "stripe_subscription_id",
  "voipms_client_id",
  "voipms_status",
  "theme_id",
  "created_at",
  "updated_at",
].join(", ");

export const USER_COLUMNS_QUALIFIED = USER_COLUMNS.split(", ")
  .map((column) => `users.${column}`)
  .join(", ");
