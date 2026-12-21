import { APP_CONFIG } from "../../config/app";
import { configurableFeatures } from "../../config/features";
import { DEFAULT_THEME, isThemeId, type ThemeId } from "../../config/themes";
import type { User } from "../../types";

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function themeCookie(theme: ThemeId, secure: boolean): string {
  const parts = [
    `${APP_CONFIG.themeCookie}=${encodeURIComponent(theme)}`,
    "Path=/",
    "SameSite=Lax",
    "Max-Age=31536000",
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export async function siteSetting(env: Env, key: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT value FROM site_settings WHERE key = ?").bind(key).first<{ value: string }>();
  return row?.value ?? null;
}

export async function setSiteSetting(env: Env, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO site_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  )
    .bind(key, value)
    .run();
}

export async function enabledFeatureIds(env: Env): Promise<string[]> {
  const raw = await siteSetting(env, "enabled_features");
  const fallback = configurableFeatures().map((feature) => feature.id);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return fallback;
    return parsed.filter((item): item is string => typeof item === "string");
  } catch {
    return fallback;
  }
}

export async function resolveTheme(env: Env, request: Request, user: User | null): Promise<ThemeId> {
  if (user?.theme_id && isThemeId(user.theme_id)) return user.theme_id;
  const cookie = readCookie(request, APP_CONFIG.themeCookie);
  if (isThemeId(cookie)) return cookie;
  const stored = await siteSetting(env, "default_theme");
  return isThemeId(stored) ? stored : DEFAULT_THEME;
}

export async function saveUserTheme(env: Env, userId: string, theme: ThemeId): Promise<void> {
  await env.DB.prepare("UPDATE users SET theme_id = ? WHERE id = ?").bind(theme, userId).run();
}
