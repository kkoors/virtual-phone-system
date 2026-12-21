import { hashPassword, nowIso, randomId, randomToken, sha256Hex, verifyPassword } from "../../crypto";
import { APP_CONFIG, secret } from "../../config";
import type { User } from "../../types";
import { USER_COLUMNS, USER_COLUMNS_QUALIFIED } from "./user-columns";

const COOKIE = APP_CONFIG.sessionCookie;
const SESSION_DAYS = 14;

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function sessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_DAYS * 24 * 60 * 60}`,
  ];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(secure: boolean): string {
  const parts = [`${COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

export async function ensureAdmin(env: Env): Promise<void> {
  const email = secret(env, "ADMIN_EMAIL")?.toLowerCase();
  const password = secret(env, "ADMIN_PASSWORD");
  if (!email || !password) return;
  const existing = await env.DB.prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1").first();
  if (existing) return;
  const { hash, salt } = await hashPassword(password);
  const stamp = nowIso();
  await env.DB.prepare(
    `INSERT INTO users (
      id, email, password_hash, password_salt, role, first_name, last_name,
      subscription_status, voipms_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'admin', 'Kevin', 'Koors', 'manual', 'operator', ?, ?)`,
  )
    .bind(randomId(), email, hash, salt, stamp, stamp)
    .run();
}

export async function createSession(env: Env, userId: string): Promise<string> {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare(
    "INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(randomId(), userId, await sha256Hex(token), expires, nowIso())
    .run();
  return token;
}

export async function destroySession(env: Env, request: Request): Promise<void> {
  const token = readCookie(request, COOKIE);
  if (!token) return;
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256Hex(token)).run();
}

export async function userFromRequest(env: Env, request: Request): Promise<User | null> {
  const token = readCookie(request, COOKIE);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT ${USER_COLUMNS_QUALIFIED} FROM sessions
     JOIN users ON users.id = sessions.user_id
     WHERE sessions.token_hash = ? AND sessions.expires_at > ?`,
  )
    .bind(await sha256Hex(token), nowIso())
    .first<User>();
  return row ?? null;
}

export async function authenticate(env: Env, email: string, password: string): Promise<User | null> {
  const user = await env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE email = ?`)
    .bind(email.trim().toLowerCase())
    .first<User>();
  if (!user) return null;
  const ok = await verifyPassword(password, user.password_salt, user.password_hash);
  return ok ? user : null;
}

export function assertSameOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const site = request.headers.get("Sec-Fetch-Site");
  if (site === "same-origin" || site === "none") return true;
  if (site) return false;
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  return origin === new URL(request.url).origin;
}
