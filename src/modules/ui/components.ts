import type { FieldConfig } from "../../config/features";
import type { Plan } from "../../types";
import { escapeHtml, money } from "./escape";

export function field(label: string, name: string, value = "", type = "text", extra = ""): string {
  return `<label>${escapeHtml(label)}<input name="${escapeHtml(name)}" type="${escapeHtml(type)}" value="${escapeHtml(value)}" ${extra}></label>`;
}

export function fields(configs: FieldConfig[]): string {
  return configs
    .map((item) => field(item.label, item.name, item.value ?? "", item.type ?? "text", item.extra ?? ""))
    .join("");
}

export function missingSecrets(names: string[]): string {
  if (!names.length) return "";
  return `<div class="notice">
    <strong>Setup needed.</strong>
    These secrets are not configured: ${names.map((name) => `<code>${escapeHtml(name)}</code>`).join(", ")}.
    The portal will not pretend a carrier or payment action succeeded.
  </div>`;
}

export function planCard(plan: Plan, actionHtml: string): string {
  const features = [
    `${plan.max_dids} phone number${plan.max_dids === 1 ? "" : "s"}`,
    `${plan.max_subaccounts} subaccount${plan.max_subaccounts === 1 ? "" : "s"}`,
    `${plan.max_voicemails} voicemail box${plan.max_voicemails === 1 ? "" : "es"}`,
    plan.allow_forwarding ? "Call forwarding" : null,
    plan.allow_ivr ? "IVR menus" : null,
    plan.allow_ring_groups ? "Ring groups" : null,
    plan.allow_recording ? "Call recording" : null,
    plan.allow_time_conditions ? "Time schedules" : null,
    plan.allow_callerid_filter ? "Caller ID filters" : null,
  ].filter(Boolean);

  return `<article class="plan">
    <h3>${escapeHtml(plan.name)}</h3>
    <p class="price">${money(plan.monthly_price_cents, plan.currency)}<span>/mo</span></p>
    <p>${escapeHtml(plan.description)}</p>
    <ul>${features.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
    ${actionHtml}
  </article>`;
}

export function flashFromUrl(url: URL): { kind: "ok" | "err"; text: string } | null {
  const ok = url.searchParams.get("ok");
  const err = url.searchParams.get("err");
  if (ok) return { kind: "ok", text: ok };
  if (err) return { kind: "err", text: err };
  return null;
}

export function redirectWith(path: string, kind: "ok" | "err", text: string): string {
  const url = new URL(path, "https://local.invalid");
  url.searchParams.set(kind, text);
  return `${url.pathname}${url.search}`;
}
