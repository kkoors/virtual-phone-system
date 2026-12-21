import { canProvision } from "./stripe";
import type { FeatureFlag, Plan, User } from "../../types";

export async function getPlan(env: Env, planId: string | null): Promise<Plan | null> {
  if (!planId) return null;
  return env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(planId).first<Plan>();
}

export async function listPlans(env: Env, activeOnly = false): Promise<Plan[]> {
  const sql = activeOnly
    ? "SELECT * FROM plans WHERE active = 1 ORDER BY sort_order, name"
    : "SELECT * FROM plans ORDER BY sort_order, name";
  const result = await env.DB.prepare(sql).all<Plan>();
  return result.results ?? [];
}

export async function requireProvisioned(env: Env, user: User): Promise<{ plan: Plan } | { error: string }> {
  if (!canProvision(user)) {
    return { error: "Choose and pay for a billing plan before provisioning phone service." };
  }
  const plan = await getPlan(env, user.plan_id);
  if (!plan) return { error: "No billing plan is assigned to this account." };
  return { plan };
}

export function planAllows(plan: Plan, flag: FeatureFlag): boolean {
  return plan[flag] === 1;
}

export async function countOwned(env: Env, table: "dids" | "subaccounts", userId: string): Promise<number> {
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ? AND ${table === "dids" ? "status = 'active'" : "1=1"}`)
    .bind(userId)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

export async function countFeatures(env: Env, userId: string, kind: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM features WHERE user_id = ? AND kind = ?")
    .bind(userId, kind)
    .first<{ n: number }>();
  return Number(row?.n ?? 0);
}

export async function ownsDid(env: Env, userId: string, did: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT id FROM dids WHERE user_id = ? AND did = ? AND status = 'active'")
    .bind(userId, did)
    .first();
  return Boolean(row);
}

export async function ownsFeature(env: Env, userId: string, kind: string, voipmsId: string): Promise<boolean> {
  const row = await env.DB.prepare("SELECT id FROM features WHERE user_id = ? AND kind = ? AND voipms_id = ?")
    .bind(userId, kind, voipmsId)
    .first();
  return Boolean(row);
}
