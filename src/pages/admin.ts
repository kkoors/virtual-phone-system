import { Hono, type Context } from "hono";
import { getPlan, listPlans } from "../modules/billing/plans";
import { missingStripe, missingVoipms, purchasesAllowed, secret } from "../config";
import { nowIso, randomId } from "../crypto";
import { readForm } from "../forms";
import { dataTable, escapeHtml, field, money, redirectWith } from "../html";
import { renderPage } from "../modules/ui/page";
import type { AppEnv, Plan, User } from "../types";
import { explainVoipStatus, voipmsCall, voipmsConfigured, VoipMsError } from "../modules/voipms/client";
import { provisionVoipClient } from "../modules/voipms/provision";
import { USER_COLUMNS, USER_COLUMNS_QUALIFIED } from "../modules/auth/user-columns";

export const adminRoutes = new Hono<AppEnv>();

adminRoutes.use("/admin/*", async (c, next) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login");
  if (user.role !== "admin") return c.redirect("/portal");
  await next();
});

adminRoutes.use("/admin", async (c, next) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login");
  if (user.role !== "admin") return c.redirect("/portal");
  await next();
});

function page(c: Context<AppEnv>, title: string, body: string) {
  return renderPage(c, title, body, "admin");
}

adminRoutes.get("/admin", async (c) => {
  const clients = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'client'").first<{ n: number }>();
  const active = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'client' AND subscription_status IN ('active', 'manual')",
  ).first<{ n: number }>();
  const dids = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM dids WHERE status = 'active'").first<{ n: number }>();
  return page(
    c,
    "Operator",
    `
      <h1>Operator overview</h1>
      <div class="cards">
        <article class="card"><p class="muted">Clients</p><p class="stat">${clients?.n ?? 0}</p></article>
        <article class="card"><p class="muted">Provisionable</p><p class="stat">${active?.n ?? 0}</p></article>
        <article class="card"><p class="muted">Active numbers</p><p class="stat">${dids?.n ?? 0}</p></article>
      </div>
      <p class="muted">Purchases are ${purchasesAllowed(c.env) ? "enabled" : "disabled"}. Test orders use voip.ms <code>test=1</code> and do not buy a number.</p>
    `,
  );
});

adminRoutes.get("/admin/setup", async (c) => {
  let ip = "Not checked yet.";
  if (voipmsConfigured(c.env)) {
    try {
      const result = await voipmsCall(c.env, "getIP");
      ip = String(result.ip ?? result.address ?? JSON.stringify(result));
    } catch (error) {
      ip = error instanceof VoipMsError ? error.message : "Could not read the outbound IP.";
    }
  }
  const rows = [
    ["ADMIN_EMAIL / ADMIN_PASSWORD", secret(c.env, "ADMIN_EMAIL") && secret(c.env, "ADMIN_PASSWORD") ? "set" : "missing"],
    ["VOIPMS_API_USERNAME", secret(c.env, "VOIPMS_API_USERNAME") ? "set" : "missing"],
    ["VOIPMS_API_PASSWORD", secret(c.env, "VOIPMS_API_PASSWORD") ? "set" : "missing"],
    ["STRIPE_SECRET_KEY", secret(c.env, "STRIPE_SECRET_KEY") ? "set" : "missing"],
    ["STRIPE_WEBHOOK_SECRET", secret(c.env, "STRIPE_WEBHOOK_SECRET") ? "set" : "missing"],
    ["VOIPMS_CLIENT_PASSWORD_KEY", secret(c.env, "VOIPMS_CLIENT_PASSWORD_KEY") ? "set" : "missing"],
  ];
  return page(
    c,
    "Integrations",
    `
      <h1>Integrations</h1>
      <p>Secrets stay in Wrangler or <code>.dev.vars</code>. This page only reports whether a name is present.</p>
      ${dataTable({
        columns: [
          { key: "secret", label: "Secret" },
          { key: "status", label: "Status" },
        ],
        rows: rows.map(([name, status]) => [{ html: `<code>${escapeHtml(name)}</code>` }, status]),
        empty: "No secrets configured.",
        filterPlaceholder: "Filter secrets",
      })}
      <div class="panel stack-gap">
        <h2>voip.ms outbound IP</h2>
        <p>${escapeHtml(ip)}</p>
        <p class="muted">Whitelist this address in voip.ms under SOAP and REST/JSON API. Cloudflare Workers do not have one fixed egress IP, so production calls can fail with <code>ip_not_enabled</code> until the account allows the addresses voip.ms sees. ${escapeHtml(explainVoipStatus("ip_not_enabled"))}</p>
        <p>Missing voip.ms: ${missingVoipms(c.env).join(", ") || "none"}. Missing Stripe: ${missingStripe(c.env).join(", ") || "none"}.</p>
      </div>
    `,
  );
});

adminRoutes.get("/admin/plans", async (c) => {
  const plans = await listPlans(c.env);
  return page(
    c,
    "Plans",
    `
      <h1>Billing plans</h1>
      <p><a class="btn" href="/admin/plans/new">New plan</a></p>
      ${dataTable({
        columns: [
          { key: "plan", label: "Plan" },
          { key: "price", label: "Price" },
          { key: "limits", label: "Limits" },
          { key: "stripe", label: "Stripe price" },
          { key: "edit", label: "Edit", sortable: false },
        ],
        rows: plans.map((plan) => [
          { html: `${escapeHtml(plan.name)}<br><span class="muted">${plan.active ? "Active" : "Hidden"}</span>` },
          money(plan.monthly_price_cents, plan.currency),
          `${plan.max_dids} DIDs, ${plan.max_subaccounts} subaccounts`,
          plan.stripe_price_id || "not set",
          { html: `<a href="/admin/plans/${escapeHtml(plan.id)}">Edit</a>` },
        ]),
        empty: "No plans yet.",
        filterPlaceholder: "Filter plans",
      })}
    `,
  );
});

adminRoutes.get("/admin/plans/new", (c) => planForm(c, null));
adminRoutes.get("/admin/plans/:id", async (c) => {
  const plan = await getPlan(c.env, c.req.param("id"));
  if (!plan) return c.redirect(redirectWith("/admin/plans", "err", "Plan not found."));
  return planForm(c, plan);
});

adminRoutes.post("/admin/plans", async (c) => savePlan(c, null));
adminRoutes.post("/admin/plans/:id", async (c) => savePlan(c, c.req.param("id")));

adminRoutes.get("/admin/clients", async (c) => {
  const result = await c.env.DB.prepare(
    `SELECT ${USER_COLUMNS_QUALIFIED}, plans.name AS plan_name FROM users
     LEFT JOIN plans ON plans.id = users.plan_id
     WHERE users.role = 'client' ORDER BY users.created_at DESC`,
  ).all<User & { plan_name: string | null }>();
  return page(
    c,
    "Clients",
    `
      <h1>Clients</h1>
      ${dataTable({
        columns: [
          { key: "client", label: "Client" },
          { key: "plan", label: "Plan" },
          { key: "billing", label: "Billing" },
          { key: "carrier", label: "voip.ms" },
          { key: "manage", label: "Manage", sortable: false },
        ],
        rows: (result.results ?? []).map((client) => [
          {
            html: `${escapeHtml(client.first_name)} ${escapeHtml(client.last_name)}<br><span class="muted">${escapeHtml(client.email)}</span>`,
          },
          client.plan_name || "none",
          client.subscription_status,
          client.voipms_client_id || client.voipms_status,
          { html: `<a href="/admin/clients/${escapeHtml(client.id)}">Manage</a>` },
        ]),
        empty: "No clients yet.",
        filterPlaceholder: "Filter clients",
      })}
    `,
  );
});

adminRoutes.get("/admin/clients/:id", async (c) => {
  const client = await c.env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ? AND role = 'client'`)
    .bind(c.req.param("id"))
    .first<User>();
  if (!client) return c.redirect(redirectWith("/admin/clients", "err", "Client not found."));
  const plans = await listPlans(c.env);
  const dids = await c.env.DB.prepare("SELECT did, status, routing FROM dids WHERE user_id = ?").bind(client.id).all<{
    did: string;
    status: string;
    routing: string | null;
  }>();
  return page(
    c,
    client.email,
    `
      <h1>${escapeHtml(client.first_name)} ${escapeHtml(client.last_name)}</h1>
      <p class="muted">${escapeHtml(client.email)} · ${escapeHtml(client.company || "No company")}</p>
      <form class="stack panel" method="post" action="/admin/clients/${escapeHtml(client.id)}">
        <label>Plan
          <select name="plan_id">
            <option value="">No plan</option>
            ${plans.map((plan) => `<option value="${escapeHtml(plan.id)}" ${plan.id === client.plan_id ? "selected" : ""}>${escapeHtml(plan.name)}</option>`).join("")}
          </select>
        </label>
        <label>Billing status
          <select name="subscription_status">
            ${["none", "active", "manual", "past_due", "canceled"]
              .map((status) => `<option ${status === client.subscription_status ? "selected" : ""}>${status}</option>`)
              .join("")}
          </select>
        </label>
        <button type="submit">Save assignment</button>
      </form>
      <form class="stack-gap" method="post" action="/admin/clients/${escapeHtml(client.id)}/provision">
        <button type="submit">Create voip.ms reseller client</button>
      </form>
      <p class="muted">voip.ms client: ${escapeHtml(client.voipms_client_id || "not created")} (${escapeHtml(client.voipms_status)})</p>
      <h2>Numbers</h2>
      ${dataTable({
        columns: [
          { key: "did", label: "Number" },
          { key: "routing", label: "Routing" },
          { key: "status", label: "Status" },
        ],
        rows: (dids.results ?? []).map((row) => [row.did, row.routing || "none", row.status]),
        empty: "No numbers yet.",
        filterPlaceholder: "Filter numbers",
      })}
    `,
  );
});

adminRoutes.post("/admin/clients/:id", async (c) => {
  const form = await readForm(c.req.raw);
  await c.env.DB.prepare("UPDATE users SET plan_id = ?, subscription_status = ?, updated_at = ? WHERE id = ? AND role = 'client'")
    .bind(form.plan_id || null, form.subscription_status || "none", nowIso(), c.req.param("id"))
    .run();
  return c.redirect(redirectWith(`/admin/clients/${c.req.param("id")}`, "ok", "Client assignment saved."));
});

adminRoutes.post("/admin/clients/:id/provision", async (c) => {
  const client = await c.env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ? AND role = 'client'`)
    .bind(c.req.param("id"))
    .first<User>();
  if (!client) return c.redirect(redirectWith("/admin/clients", "err", "Client not found."));
  try {
    const id = await provisionVoipClient(c.env, client);
    return c.redirect(redirectWith(`/admin/clients/${client.id}`, "ok", `voip.ms client ${id} is ready.`));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Provisioning failed.";
    return c.redirect(redirectWith(`/admin/clients/${client.id}`, "err", message));
  }
});

function planForm(c: Context<AppEnv>, plan: Plan | null) {
  const action = plan ? `/admin/plans/${plan.id}` : "/admin/plans";
  const value = plan ?? {
    name: "",
    slug: "",
    description: "",
    monthly_price_cents: 1900,
    stripe_price_id: "",
    max_dids: 1,
    max_subaccounts: 1,
    max_voicemails: 1,
    allow_forwarding: 1,
    allow_ivr: 0,
    allow_ring_groups: 0,
    allow_recording: 0,
    allow_time_conditions: 0,
    allow_callerid_filter: 0,
    did_monthly: "4.95",
    did_setup: "1.00",
    did_minute: "0.00",
    active: 1,
    sort_order: 10,
  };
  const labels: Record<string, string> = {
    allow_forwarding: "Call forwarding",
    allow_ivr: "IVR menus",
    allow_ring_groups: "Ring groups",
    allow_recording: "Call recording",
    allow_time_conditions: "Time schedules",
    allow_callerid_filter: "Caller ID filters",
    active: "Active",
  };
  const box = (name: string, on: number) =>
    `<label><input type="checkbox" name="${name}" value="1" ${on ? "checked" : ""}> ${labels[name] ?? name}</label>`;
  return page(
    c,
    plan ? `Edit ${plan.name}` : "New plan",
    `
      <h1>${plan ? "Edit plan" : "New plan"}</h1>
      <form class="stack" method="post" action="${action}">
        ${field("Name", "name", value.name, "text", "required")}
        ${field("Slug", "slug", value.slug, "text", "required")}
        <label>Description<textarea name="description" required>${escapeHtml(value.description)}</textarea></label>
        ${field("Monthly price (cents)", "monthly_price_cents", String(value.monthly_price_cents), "number", "required")}
        ${field("Stripe price ID", "stripe_price_id", value.stripe_price_id || "")}
        ${field("Max numbers", "max_dids", String(value.max_dids), "number", "required")}
        ${field("Max subaccounts", "max_subaccounts", String(value.max_subaccounts), "number", "required")}
        ${field("Max voicemail boxes", "max_voicemails", String(value.max_voicemails), "number", "required")}
        ${field("Client DID monthly", "did_monthly", value.did_monthly)}
        ${field("Client DID setup", "did_setup", value.did_setup)}
        ${field("Client DID minute", "did_minute", value.did_minute)}
        ${field("Sort order", "sort_order", String(value.sort_order), "number")}
        ${box("allow_forwarding", value.allow_forwarding)}
        ${box("allow_ivr", value.allow_ivr)}
        ${box("allow_ring_groups", value.allow_ring_groups)}
        ${box("allow_recording", value.allow_recording)}
        ${box("allow_time_conditions", value.allow_time_conditions)}
        ${box("allow_callerid_filter", value.allow_callerid_filter)}
        ${box("active", value.active)}
        <button type="submit">Save plan</button>
      </form>
    `,
  );
}

async function savePlan(c: Context<AppEnv>, id: string | null) {
  const form = await readForm(c.req.raw);
  const stamp = nowIso();
  const flag = (name: string) => (form[name] ? 1 : 0);
  if (id) {
    await c.env.DB.prepare(
      `UPDATE plans SET name=?, slug=?, description=?, monthly_price_cents=?, stripe_price_id=?,
       max_dids=?, max_subaccounts=?, max_voicemails=?, allow_forwarding=?, allow_ivr=?, allow_ring_groups=?,
       allow_recording=?, allow_time_conditions=?, allow_callerid_filter=?, did_monthly=?, did_setup=?, did_minute=?,
       active=?, sort_order=?, updated_at=? WHERE id=?`,
    )
      .bind(
        form.name,
        form.slug,
        form.description,
        Number(form.monthly_price_cents),
        form.stripe_price_id || null,
        Number(form.max_dids),
        Number(form.max_subaccounts),
        Number(form.max_voicemails),
        flag("allow_forwarding"),
        flag("allow_ivr"),
        flag("allow_ring_groups"),
        flag("allow_recording"),
        flag("allow_time_conditions"),
        flag("allow_callerid_filter"),
        form.did_monthly,
        form.did_setup,
        form.did_minute,
        flag("active"),
        Number(form.sort_order || 0),
        stamp,
        id,
      )
      .run();
  } else {
    await c.env.DB.prepare(
      `INSERT INTO plans (
        id, name, slug, description, monthly_price_cents, currency, stripe_price_id,
        max_dids, max_subaccounts, max_voicemails, allow_forwarding, allow_ivr, allow_ring_groups,
        allow_recording, allow_time_conditions, allow_callerid_filter, did_monthly, did_setup, did_minute,
        active, sort_order, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'usd', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        randomId(),
        form.name,
        form.slug,
        form.description,
        Number(form.monthly_price_cents),
        form.stripe_price_id || null,
        Number(form.max_dids),
        Number(form.max_subaccounts),
        Number(form.max_voicemails),
        flag("allow_forwarding"),
        flag("allow_ivr"),
        flag("allow_ring_groups"),
        flag("allow_recording"),
        flag("allow_time_conditions"),
        flag("allow_callerid_filter"),
        form.did_monthly || "4.95",
        form.did_setup || "1.00",
        form.did_minute || "0.00",
        flag("active"),
        Number(form.sort_order || 0),
        stamp,
        stamp,
      )
      .run();
  }
  return c.redirect(redirectWith("/admin/plans", "ok", "Plan saved."));
}
