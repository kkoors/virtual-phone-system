export type SecretName =
  | "ADMIN_EMAIL"
  | "ADMIN_PASSWORD"
  | "VOIPMS_API_USERNAME"
  | "VOIPMS_API_PASSWORD"
  | "STRIPE_SECRET_KEY"
  | "STRIPE_WEBHOOK_SECRET"
  | "VOIPMS_CLIENT_PASSWORD_KEY";

export const APP_CONFIG = {
  defaultName: "Virtual Phone",
  sessionCookie: "vps_session",
  themeCookie: "vps_theme",
  passwordMinLength: 10,
  stylesheets: ["/styles/base.css", "/styles/table.css"],
  script: "/app.js",
} as const;

export function secret(env: Env, name: SecretName): string | undefined {
  const value = (env as Env & Record<string, string | undefined>)[name];
  return value && value.trim() ? value.trim() : undefined;
}

export function missingVoipms(env: Env): string[] {
  return (["VOIPMS_API_USERNAME", "VOIPMS_API_PASSWORD"] as SecretName[]).filter((name) => !secret(env, name));
}

export function missingStripe(env: Env): string[] {
  return (["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"] as SecretName[]).filter((name) => !secret(env, name));
}

export function clientPasswordKey(env: Env): string | undefined {
  const value = secret(env, "VOIPMS_CLIENT_PASSWORD_KEY");
  return value && value.length >= 16 ? value : undefined;
}

export function purchasesAllowed(env: Env): boolean {
  return String(env.VOIPMS_ALLOW_PURCHASES ?? "false").toLowerCase() === "true";
}

export function appName(env: Env): string {
  return env.APP_NAME || APP_CONFIG.defaultName;
}

export function appUrl(env: Env, request: Request): string {
  if (env.APP_URL && !env.APP_URL.includes("localhost")) return env.APP_URL.replace(/\/$/, "");
  const url = new URL(request.url);
  return `${url.protocol}//${url.host}`;
}

export function defaultPop(env: Env): string {
  return env.VOIPMS_DEFAULT_POP || "1";
}
