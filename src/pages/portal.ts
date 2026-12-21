import { Hono, type Context } from "hono";
import {
  countFeatures,
  countOwned,
  getPlan,
  listPlans,
  ownsDid,
  planAllows,
  requireProvisioned,
} from "../modules/billing/plans";
import { canProvision, createBillingPortal, createCheckout } from "../modules/billing/stripe";
import { missingStripe, missingVoipms, purchasesAllowed } from "../config";
import { nowIso, randomId } from "../crypto";
import { checked, readForm } from "../forms";
import { dataTable, escapeHtml, field, fields, missingSecrets, money, planCard, redirectWith } from "../html";
import { FEATURE_FORMS, FEATURE_NOTES } from "../config/features";
import { DID_ORDER_DEFAULTS, IVR_DEFAULTS, SUBACCOUNT_DEFAULTS, TIME_CONDITION_DEFAULTS, VOICEMAIL_DEFAULTS } from "../config/carrier";
import { renderPage } from "../modules/ui/page";
import type { AppEnv, Plan, User } from "../types";
import { asList, isRoutingValue, voipmsCall, voipmsConfigured, VoipMsError } from "../modules/voipms/client";
import { provisionVoipClient } from "../modules/voipms/provision";
import { USER_COLUMNS } from "../modules/auth/user-columns";

export const portalRoutes = new Hono<AppEnv>();

portalRoutes.use("/portal/*", async (c, next) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login");
  if (user.role === "admin") return c.redirect("/admin");
  await next();
});
portalRoutes.use("/portal", async (c, next) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login");
  if (user.role === "admin") return c.redirect("/admin");
  await next();
});

function page(c: Context<AppEnv>, title: string, body: string) {
  return renderPage(c, title, body, "portal");
}

function fail(error: unknown): string {
  if (error instanceof VoipMsError) return error.message;
  if (error instanceof Error) return error.message;
  return "The request failed.";
}

portalRoutes.get("/portal", async (c) => {
  const user = c.get("user")!;
  const plan = await getPlan(c.env, user.plan_id);
  const dids = await countOwned(c.env, "dids", user.id);
  const subs = await countOwned(c.env, "subaccounts", user.id);
  return page(
    c,
    "Portal",
    `
      <h1>Hello, ${escapeHtml(user.first_name)}</h1>
      ${missingSecrets([...missingVoipms(c.env), ...missingStripe(c.env)])}
      <div class="cards">
        <article class="card"><p class="muted">Plan</p><p class="stat">${escapeHtml(plan?.name || "None")}</p><p>${escapeHtml(user.subscription_status)}</p></article>
        <article class="card"><p class="muted">Numbers</p><p class="stat">${dids}${plan ? ` / ${plan.max_dids}` : ""}</p></article>
        <article class="card"><p class="muted">Subaccounts</p><p class="stat">${subs}${plan ? ` / ${plan.max_subaccounts}` : ""}</p></article>
      </div>
      <p>Carrier client: ${escapeHtml(user.voipms_client_id || "not created yet")}. <a href="/portal/setup">Finish carrier setup</a></p>
    `,
  );
});

portalRoutes.get("/portal/billing", async (c) => {
  const user = c.get("user")!;
  const plans = await listPlans(c.env, true);
  const invoices = await c.env.DB.prepare("SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 20")
    .bind(user.id)
    .all<{ amount_cents: number; currency: string; status: string; hosted_invoice_url: string | null; created_at: string }>();
  return page(
    c,
    "Billing",
    `
      <h1>Billing</h1>
      ${missingSecrets(missingStripe(c.env))}
      <p>Status: <strong>${escapeHtml(user.subscription_status)}</strong>. Provisioning stays locked until the subscription is active or an operator assigns a plan.</p>
      <div class="plans">
        ${plans
          .map((plan) =>
            planCard(
              plan,
              `<form method="post" action="/portal/billing/checkout"><input type="hidden" name="plan_id" value="${escapeHtml(plan.id)}"><button type="submit">Subscribe</button></form>`,
            ),
          )
          .join("")}
      </div>
      <form class="stack-gap" method="post" action="/portal/billing/portal"><button class="btn-secondary" type="submit">Open Stripe customer portal</button></form>
      <h2>Invoices</h2>
      ${dataTable({
        columns: [
          { key: "date", label: "Date" },
          { key: "amount", label: "Amount" },
          { key: "status", label: "Status" },
          { key: "link", label: "Invoice", sortable: false },
        ],
        rows: (invoices.results ?? []).map((invoice) => [
          invoice.created_at,
          money(invoice.amount_cents, invoice.currency),
          invoice.status,
          invoice.hosted_invoice_url ? { html: `<a href="${escapeHtml(invoice.hosted_invoice_url)}">View</a>` } : "",
        ]),
        empty: "No invoices yet.",
        filterPlaceholder: "Filter invoices",
      })}
    `,
  );
});

portalRoutes.post("/portal/billing/checkout", async (c) => {
  const user = c.get("user")!;
  const form = await readForm(c.req.raw);
  const plan = await getPlan(c.env, form.plan_id);
  if (!plan || !plan.active) return c.redirect(redirectWith("/portal/billing", "err", "Choose an active plan."));
  try {
    const url = await createCheckout(c.env, c.req.raw, user, plan);
    return c.redirect(url);
  } catch (error) {
    return c.redirect(redirectWith("/portal/billing", "err", fail(error)));
  }
});

portalRoutes.post("/portal/billing/portal", async (c) => {
  try {
    return c.redirect(await createBillingPortal(c.env, c.req.raw, c.get("user")!));
  } catch (error) {
    return c.redirect(redirectWith("/portal/billing", "err", fail(error)));
  }
});

portalRoutes.get("/portal/setup", (c) => {
  const user = c.get("user")!;
  return page(
    c,
    "Carrier setup",
    `
      <h1>Carrier setup</h1>
      ${missingSecrets(missingVoipms(c.env))}
      <p>voip.ms needs a reseller client before numbers and subaccounts can be attached. Status: ${escapeHtml(user.voipms_status)} ${user.voipms_client_id ? `(${escapeHtml(user.voipms_client_id)})` : ""}.</p>
      <form class="stack" method="post" action="/portal/setup">
        ${field("First name", "first_name", user.first_name, "text", "required")}
        ${field("Last name", "last_name", user.last_name, "text", "required")}
        ${field("Company", "company", user.company || "")}
        ${field("Phone", "phone", user.phone || "", "tel", "required")}
        ${field("Address", "address", user.address || "", "text", "required")}
        ${field("City", "city", user.city || "", "text", "required")}
        ${field("State", "state", user.state || "", "text", "required")}
        ${field("Country", "country", user.country || "UNITED STATES", "text", "required")}
        ${field("ZIP", "zip", user.zip || "", "text", "required")}
        <button type="submit">Save and create voip.ms client</button>
      </form>
    `,
  );
});

portalRoutes.post("/portal/setup", async (c) => {
  const user = c.get("user")!;
  const form = await readForm(c.req.raw);
  await c.env.DB.prepare(
    `UPDATE users SET first_name=?, last_name=?, company=?, phone=?, address=?, city=?, state=?, country=?, zip=?, updated_at=? WHERE id=?`,
  )
    .bind(form.first_name, form.last_name, form.company || null, form.phone, form.address, form.city, form.state, form.country, form.zip, nowIso(), user.id)
    .run();
  const fresh = await c.env.DB.prepare(`SELECT ${USER_COLUMNS} FROM users WHERE id = ?`).bind(user.id).first<User>();
  if (!fresh) return c.redirect("/portal/setup");
  if (!canProvision(fresh)) {
    return c.redirect(redirectWith("/portal/setup", "err", "Profile saved. Activate a billing plan before creating the voip.ms client."));
  }
  try {
    const id = await provisionVoipClient(c.env, fresh);
    return c.redirect(redirectWith("/portal/setup", "ok", `voip.ms client ${id} is ready.`));
  } catch (error) {
    return c.redirect(redirectWith("/portal/setup", "err", fail(error)));
  }
});

portalRoutes.get("/portal/numbers", async (c) => {
  const user = c.get("user")!;
  const owned = await c.env.DB.prepare("SELECT * FROM dids WHERE user_id = ? ORDER BY created_at DESC").bind(user.id).all<{
    did: string;
    description: string | null;
    routing: string | null;
    status: string;
  }>();
  const country = c.req.query("country") || "US";
  const region = c.req.query("region") || "";
  const ratecenter = c.req.query("ratecenter") || "";
  let regions: { code: string; label: string }[] = [];
  let centers: string[] = [];
  let results: Record<string, string>[] = [];
  let searchError = "";

  if (voipmsConfigured(c.env)) {
    try {
      if (country === "CA") {
        const provinces = await voipmsCall(c.env, "getProvinces");
        regions = asList<{ province: string; description: string }>(provinces.provinces).map((item) => ({
          code: item.province,
          label: item.description,
        }));
        if (region) {
          const rate = await voipmsCall(c.env, "getRateCentersCAN", { province: region });
          centers = asList<{ ratecenter: string; available: string }>(rate.ratecenters)
            .filter((item) => item.available === "yes")
            .map((item) => item.ratecenter);
          if (ratecenter) {
            const dids = await voipmsCall(c.env, "getDIDsCAN", { province: region, ratecenter });
            results = asList<Record<string, string>>(dids.dids);
          }
        }
      } else {
        const states = await voipmsCall(c.env, "getStates");
        regions = asList<{ state: string; description: string }>(states.states).map((item) => ({
          code: item.state,
          label: item.description,
        }));
        if (region) {
          const rate = await voipmsCall(c.env, "getRateCentersUSA", { state: region });
          centers = asList<{ ratecenter: string; available: string }>(rate.ratecenters)
            .filter((item) => item.available === "yes")
            .map((item) => item.ratecenter);
          if (ratecenter) {
            const dids = await voipmsCall(c.env, "getDIDsUSA", { state: region, ratecenter });
            results = asList<Record<string, string>>(dids.dids);
          }
        }
      }
    } catch (error) {
      searchError = fail(error);
    }
  }

  return page(
    c,
    "Phone numbers",
    `
      <h1>Phone numbers</h1>
      ${missingSecrets(missingVoipms(c.env))}
      ${searchError ? `<div class="flash flash-err">${escapeHtml(searchError)}</div>` : ""}
      <p>${purchasesAllowed(c.env) ? "Live ordering is enabled. A successful order buys the number on the reseller account." : "Live purchases are off. Ordering sends voip.ms <code>test=1</code>, which validates the order and does not buy the number."}</p>
      <form class="row" method="get" action="/portal/numbers">
        <label>Country<select name="country"><option value="US" ${country === "US" ? "selected" : ""}>United States</option><option value="CA" ${country === "CA" ? "selected" : ""}>Canada</option></select></label>
        <label>Region<select name="region"><option value="">Choose</option>${regions.map((item) => `<option value="${escapeHtml(item.code)}" ${item.code === region ? "selected" : ""}>${escapeHtml(item.label)}</option>`).join("")}</select></label>
        <label>Rate center<select name="ratecenter"><option value="">Choose</option>${centers.map((item) => `<option ${item === ratecenter ? "selected" : ""}>${escapeHtml(item)}</option>`).join("")}</select></label>
        <button type="submit">Search</button>
      </form>
      <h2>Available numbers</h2>
      ${dataTable({
        columns: [
          { key: "did", label: "Number" },
          { key: "location", label: "Location" },
          { key: "monthly", label: "Flat monthly" },
          { key: "action", label: "Order", sortable: false },
        ],
        rows: results.slice(0, 40).map((did) => [
          did.did,
          `${did.ratecenter || ""} ${did.state || did.province || ""}`.trim(),
          did.flat_monthly || did.perminute_monthly || "",
          {
            html: `<form method="post" action="/portal/numbers/order"><input type="hidden" name="did" value="${escapeHtml(did.did)}"><input type="hidden" name="description" value="${escapeHtml(`${did.ratecenter || ""} ${did.state || did.province || ""}`)}"><button type="submit">${purchasesAllowed(c.env) ? "Order" : "Test order"}</button></form>`,
          },
        ]),
        empty: "Search a region and rate center to see inventory.",
        filterPlaceholder: "Filter available numbers",
      })}
      <h2>Your numbers</h2>
      ${dataTable({
        columns: [
          { key: "did", label: "Number" },
          { key: "routing", label: "Routing" },
          { key: "status", label: "Status" },
          { key: "action", label: "Configure", sortable: false },
        ],
        rows: (owned.results ?? []).map((did) => [
          did.did,
          did.routing || "none",
          did.status,
          { html: `<a href="/portal/routing?did=${escapeHtml(did.did)}">Configure</a>` },
        ]),
        empty: "No numbers yet.",
        filterPlaceholder: "Filter your numbers",
      })}
    `,
  );
});

portalRoutes.post("/portal/numbers/order", async (c) => {
  const user = c.get("user")!;
  const gate = await requireProvisioned(c.env, user);
  if ("error" in gate) return c.redirect(redirectWith("/portal/numbers", "err", gate.error));
  if (!user.voipms_client_id) return c.redirect(redirectWith("/portal/setup", "err", "Create the voip.ms client before ordering a number."));
  const owned = await countOwned(c.env, "dids", user.id);
  if (owned >= gate.plan.max_dids) return c.redirect(redirectWith("/portal/numbers", "err", "This plan has no remaining number slots."));
  const form = await readForm(c.req.raw);
  const did = (form.did || "").replace(/\D/g, "");
  if (did.length < 10) return c.redirect(redirectWith("/portal/numbers", "err", "Enter a valid number."));
  const live = purchasesAllowed(c.env);
  try {
    const pop = await defaultPop(c.env);
    await voipmsCall(c.env, "orderDID", {
      did,
      routing: DID_ORDER_DEFAULTS.routing,
      pop,
      dialtime: DID_ORDER_DEFAULTS.dialtime,
      cnam: DID_ORDER_DEFAULTS.cnam,
      billing_type: DID_ORDER_DEFAULTS.billingType,
      account: undefined,
      monthly: gate.plan.did_monthly,
      setup: gate.plan.did_setup,
      minute: gate.plan.did_minute,
      note: `portal:${user.id}`,
      test: live ? 0 : 1,
    });
    await c.env.DB.prepare(
      "INSERT INTO order_attempts (id, user_id, did, mode, status, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(randomId(), user.id, did, live ? "live" : "test", "success", live ? "ordered" : "test order accepted", nowIso())
      .run();
    if (live) {
      await c.env.DB.prepare(
        "INSERT INTO dids (id, user_id, did, description, billing_type, routing, status, test_order, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', 0, ?)",
      )
        .bind(randomId(), user.id, did, form.description || null, DID_ORDER_DEFAULTS.billingType, DID_ORDER_DEFAULTS.routing, nowIso())
        .run();
      return c.redirect(redirectWith("/portal/numbers", "ok", `Number ${did} was ordered.`));
    }
    return c.redirect(redirectWith("/portal/numbers", "ok", `Test order for ${did} succeeded. No number was purchased.`));
  } catch (error) {
    await c.env.DB.prepare(
      "INSERT INTO order_attempts (id, user_id, did, mode, status, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(randomId(), user.id, did, live ? "live" : "test", "failed", fail(error), nowIso())
      .run();
    return c.redirect(redirectWith("/portal/numbers", "err", fail(error)));
  }
});

portalRoutes.get("/portal/subaccounts", async (c) => {
  const user = c.get("user")!;
  const rows = await c.env.DB.prepare("SELECT * FROM subaccounts WHERE user_id = ? ORDER BY created_at DESC").bind(user.id).all<{
    account: string;
    username: string;
    description: string | null;
    callerid_number: string | null;
    record_calls: number;
  }>();
  return page(
    c,
    "Subaccounts",
    `
      <h1>Subaccounts</h1>
      ${missingSecrets(missingVoipms(c.env))}
      <form class="stack panel" method="post" action="/portal/subaccounts">
        ${field("Username", "username", "", "text", "required pattern=[A-Za-z0-9]+")}
        ${field("SIP password", "password", "", "password", "required minlength=8")}
        ${field("Description", "description")}
        ${field("Caller ID number", "callerid_number")}
        <label><input type="checkbox" name="record_calls" value="1"> Record calls</label>
        <button type="submit">Create subaccount</button>
      </form>
      ${dataTable({
        columns: [
          { key: "account", label: "Account" },
          { key: "callerid", label: "Caller ID" },
          { key: "recording", label: "Recording" },
        ],
        rows: (rows.results ?? []).map((row) => [
          { html: `${escapeHtml(row.account)}<br><span class="muted">${escapeHtml(row.description || row.username)}</span>` },
          row.callerid_number || "default",
          row.record_calls ? "on" : "off",
        ]),
        empty: "No subaccounts yet.",
        filterPlaceholder: "Filter subaccounts",
      })}
    `,
  );
});

portalRoutes.post("/portal/subaccounts", async (c) => {
  const user = c.get("user")!;
  const gate = await requireProvisioned(c.env, user);
  if ("error" in gate) return c.redirect(redirectWith("/portal/subaccounts", "err", gate.error));
  if (!user.voipms_client_id) return c.redirect(redirectWith("/portal/setup", "err", "Create the voip.ms client first."));
  const count = await countOwned(c.env, "subaccounts", user.id);
  if (count >= gate.plan.max_subaccounts) return c.redirect(redirectWith("/portal/subaccounts", "err", "This plan has no remaining subaccount slots."));
  const form = await readForm(c.req.raw);
  if (checked(form, "record_calls") && !planAllows(gate.plan, "allow_recording")) {
    return c.redirect(redirectWith("/portal/subaccounts", "err", "Call recording is not included in this plan."));
  }
  try {
    await voipmsCall(c.env, "createSubAccount", {
      username: form.username,
      protocol: SUBACCOUNT_DEFAULTS.protocol,
      description: form.description || form.username,
      auth_type: SUBACCOUNT_DEFAULTS.authType,
      password: form.password,
      device_type: SUBACCOUNT_DEFAULTS.deviceType,
      callerid_number: form.callerid_number,
      canada_routing: SUBACCOUNT_DEFAULTS.canadaRouting,
      lock_international: SUBACCOUNT_DEFAULTS.lockInternational,
      international_route: SUBACCOUNT_DEFAULTS.internationalRoute,
      music_on_hold: SUBACCOUNT_DEFAULTS.musicOnHold,
      allowed_codecs: SUBACCOUNT_DEFAULTS.allowedCodecs,
      dtmf_mode: SUBACCOUNT_DEFAULTS.dtmfMode,
      nat: SUBACCOUNT_DEFAULTS.nat,
      record_calls: checked(form, "record_calls") ? 1 : 0,
      reseller_client: user.voipms_client_id,
    });
    const listed = await voipmsCall(c.env, "getSubAccounts", { account: user.voipms_client_id });
    const match = asList<{ id: string; account: string; username: string }>(listed.accounts).find(
      (item) => item.username === form.username || item.account.endsWith(`_${form.username}`),
    );
    await c.env.DB.prepare(
      "INSERT INTO subaccounts (id, user_id, voipms_id, account, username, description, callerid_number, record_calls, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        randomId(),
        user.id,
        match?.id ?? null,
        match?.account ?? form.username,
        form.username,
        form.description || null,
        form.callerid_number || null,
        checked(form, "record_calls") ? 1 : 0,
        nowIso(),
      )
      .run();
    return c.redirect(redirectWith("/portal/subaccounts", "ok", "Subaccount created."));
  } catch (error) {
    return c.redirect(redirectWith("/portal/subaccounts", "err", fail(error)));
  }
});

portalRoutes.get("/portal/routing", async (c) => {
  const user = c.get("user")!;
  const dids = await c.env.DB.prepare("SELECT did, routing FROM dids WHERE user_id = ? AND status = 'active'").bind(user.id).all<{ did: string; routing: string | null }>();
  const selected = c.req.query("did") || dids.results?.[0]?.did || "";
  const subs = await c.env.DB.prepare("SELECT account FROM subaccounts WHERE user_id = ?").bind(user.id).all<{ account: string }>();
  const features = await c.env.DB.prepare("SELECT kind, voipms_id, name FROM features WHERE user_id = ?").bind(user.id).all<{ kind: string; voipms_id: string; name: string }>();
  const options = [
    `<option value="none:">No route</option>`,
    ...(subs.results ?? []).map((row) => `<option value="account:${escapeHtml(row.account)}">Subaccount ${escapeHtml(row.account)}</option>`),
    ...(features.results ?? []).map((row) => {
      const header = row.kind === "voicemail" ? "vm" : row.kind === "forwarding" ? "fwd" : row.kind === "ivr" ? "ivr" : row.kind === "ring_group" ? "grp" : row.kind === "time_condition" ? "tc" : "";
      return header ? `<option value="${header}:${escapeHtml(row.voipms_id)}">${escapeHtml(row.kind)} ${escapeHtml(row.name)}</option>` : "";
    }),
    `<option value="sys:hangup">Hang up</option>`,
  ];
  return page(
    c,
    "Call routing",
    `
      <h1>Call routing</h1>
      ${missingSecrets(missingVoipms(c.env))}
      <form class="stack panel" method="post" action="/portal/routing">
        <label>Number<select name="did">${(dids.results ?? []).map((row) => `<option ${row.did === selected ? "selected" : ""}>${escapeHtml(row.did)}</option>`).join("")}</select></label>
        <label>Main route<select name="routing">${options.join("")}</select></label>
        <label>If busy<select name="failover_busy">${options.join("")}</select></label>
        <label>If unreachable<select name="failover_unreachable">${options.join("")}</select></label>
        <label>If no answer<select name="failover_noanswer">${options.join("")}</select></label>
        ${field("Dial timeout seconds", "dialtime", String(DID_ORDER_DEFAULTS.dialtime), "number")}
        ${field("Caller ID prefix", "callerid_prefix")}
        <label><input type="checkbox" name="cnam" value="1"> Look up caller name</label>
        <label><input type="checkbox" name="record_calls" value="1"> Record calls on this number</label>
        <button type="submit">Save routing</button>
      </form>
    `,
  );
});

portalRoutes.post("/portal/routing", async (c) => {
  const user = c.get("user")!;
  const gate = await requireProvisioned(c.env, user);
  if ("error" in gate) return c.redirect(redirectWith("/portal/routing", "err", gate.error));
  const form = await readForm(c.req.raw);
  if (!(await ownsDid(c.env, user.id, form.did))) return c.redirect(redirectWith("/portal/routing", "err", "That number is not on this account."));
  for (const key of ["routing", "failover_busy", "failover_unreachable", "failover_noanswer"]) {
    if (form[key] && !isRoutingValue(form[key])) return c.redirect(redirectWith("/portal/routing", "err", "Choose a valid route."));
  }
  if (checked(form, "record_calls") && !planAllows(gate.plan, "allow_recording")) {
    return c.redirect(redirectWith("/portal/routing", "err", "Call recording is not included in this plan."));
  }
  try {
    const current = await voipmsCall(c.env, "getDIDsInfo", { did: form.did, client: user.voipms_client_id });
    const info = asList<Record<string, string>>(current.dids)[0] ?? {};
    await voipmsCall(c.env, "setDIDInfo", {
      did: form.did,
      routing: form.routing || DID_ORDER_DEFAULTS.routing,
      failover_busy: form.failover_busy || DID_ORDER_DEFAULTS.routing,
      failover_unreachable: form.failover_unreachable || DID_ORDER_DEFAULTS.routing,
      failover_noanswer: form.failover_noanswer || DID_ORDER_DEFAULTS.routing,
      pop: info.pop || c.env.VOIPMS_DEFAULT_POP || "1",
      dialtime: form.dialtime || info.dialtime || String(DID_ORDER_DEFAULTS.dialtime),
      cnam: checked(form, "cnam") ? 1 : DID_ORDER_DEFAULTS.cnam,
      callerid_prefix: form.callerid_prefix,
      record_calls: checked(form, "record_calls") ? 1 : 0,
      billing_type: info.billing_type || String(DID_ORDER_DEFAULTS.billingType),
      note: info.note,
    });
    if (form.routing?.startsWith("account:")) {
      const account = form.routing.slice("account:".length);
      try {
        await voipmsCall(c.env, "connectDID", {
          did: form.did,
          account,
          monthly: gate.plan.did_monthly,
          setup: gate.plan.did_setup,
          minute: gate.plan.did_minute,
          dont_charge_setup: 1,
          dont_charge_monthly: 1,
        });
      } catch (error) {
        if (!(error instanceof VoipMsError) || !/already|connected/i.test(error.status + error.message)) throw error;
      }
    }
    await c.env.DB.prepare("UPDATE dids SET routing = ? WHERE user_id = ? AND did = ?").bind(form.routing, user.id, form.did).run();
    return c.redirect(redirectWith("/portal/routing", "ok", "Routing saved."));
  } catch (error) {
    return c.redirect(redirectWith("/portal/routing", "err", fail(error)));
  }
});

portalRoutes.get("/portal/voicemail", (c) => featurePage(c, "voicemail", "Voicemail", configuredForm("voicemail")));
portalRoutes.post("/portal/voicemail", async (c) => {
  const user = c.get("user")!;
  const gate = await requireProvisioned(c.env, user);
  if ("error" in gate) return c.redirect(redirectWith("/portal/voicemail", "err", gate.error));
  if ((await countFeatures(c.env, user.id, "voicemail")) >= gate.plan.max_voicemails) {
    return c.redirect(redirectWith("/portal/voicemail", "err", "This plan has no remaining voicemail boxes."));
  }
  const form = await readForm(c.req.raw);
  try {
    await voipmsCall(c.env, "createVoicemail", {
      digits: form.digits,
      name: form.name,
      password: form.password,
      skip_password: VOICEMAIL_DEFAULTS.skipPassword,
      email: form.email || user.email,
      attach_message: VOICEMAIL_DEFAULTS.attachMessage,
      delete_message: VOICEMAIL_DEFAULTS.deleteMessage,
      say_time: VOICEMAIL_DEFAULTS.sayTime,
      timezone: form.timezone || VOICEMAIL_DEFAULTS.timezone,
      say_callerid: VOICEMAIL_DEFAULTS.sayCallerId,
      play_instructions: VOICEMAIL_DEFAULTS.playInstructions,
      language: VOICEMAIL_DEFAULTS.language,
      client: user.voipms_client_id,
    });
    await saveFeature(c.env, user.id, "voicemail", form.digits, form.name, form.email || user.email);
    return c.redirect(redirectWith("/portal/voicemail", "ok", "Voicemail box created."));
  } catch (error) {
    return c.redirect(redirectWith("/portal/voicemail", "err", fail(error)));
  }
});

portalRoutes.get("/portal/forwarding", (c) => featurePage(c, "forwarding", "Forwarding", configuredForm("forwarding"), "allow_forwarding"));
portalRoutes.post("/portal/forwarding", async (c) => {
  const denied = await denyFeature(c, "allow_forwarding", "/portal/forwarding");
  if (denied) return denied;
  const user = c.get("user")!;
  const form = await readForm(c.req.raw);
  try {
    const result = await voipmsCall(c.env, "setForwarding", {
      phone_number: form.phone_number,
      description: form.description,
      callerid_override: form.callerid_override,
    });
    await saveFeature(c.env, user.id, "forwarding", String(result.forwarding), form.description || form.phone_number, form.phone_number);
    return c.redirect(redirectWith("/portal/forwarding", "ok", "Forwarding destination saved."));
  } catch (error) {
    return c.redirect(redirectWith("/portal/forwarding", "err", fail(error)));
  }
});

portalRoutes.get("/portal/ivr", (c) => featurePage(c, "ivr", "IVR menus", configuredForm("ivr"), "allow_ivr"));
portalRoutes.post("/portal/ivr", async (c) => {
  const denied = await denyFeature(c, "allow_ivr", "/portal/ivr");
  if (denied) return denied;
  const user = c.get("user")!;
  const form = await readForm(c.req.raw);
  try {
    const result = await voipmsCall(c.env, "setIVR", {
      name: form.name,
      recording: form.recording,
      timeout: form.timeout || IVR_DEFAULTS.timeout,
      language: IVR_DEFAULTS.language,
      voicemailsetup: form.voicemailsetup || IVR_DEFAULTS.voicemailSetup,
      choices: form.choices,
    });
    await saveFeature(c.env, user.id, "ivr", String(result.ivr), form.name, form.choices);
    return c.redirect(redirectWith("/portal/ivr", "ok", "IVR saved."));
  } catch (error) {
    return c.redirect(redirectWith("/portal/ivr", "err", fail(error)));
  }
});

portalRoutes.get("/portal/ring-groups", (c) => featurePage(c, "ring_group", "Ring groups", configuredForm("ring_group"), "allow_ring_groups"));
portalRoutes.post("/portal/ring-groups", async (c) => {
  const denied = await denyFeature(c, "allow_ring_groups", "/portal/ring-groups");
  if (denied) return denied;
  const user = c.get("user")!;
  const form = await readForm(c.req.raw);
  try {
    const result = await voipmsCall(c.env, "setRingGroup", {
      name: form.name,
      members: form.members,
      voicemail: form.voicemail || "0",
    });
    await saveFeature(c.env, user.id, "ring_group", String(result.ring_group), form.name, form.members);
    return c.redirect(redirectWith("/portal/ring-groups", "ok", "Ring group saved."));
  } catch (error) {
    return c.redirect(redirectWith("/portal/ring-groups", "err", fail(error)));
  }
});

portalRoutes.get("/portal/schedules", (c) => featurePage(c, "time_condition", "Schedules", configuredForm("time_condition"), "allow_time_conditions"));
portalRoutes.post("/portal/schedules", async (c) => {
  const denied = await denyFeature(c, "allow_time_conditions", "/portal/schedules");
  if (denied) return denied;
  const user = c.get("user")!;
  const form = await readForm(c.req.raw);
  try {
    const result = await voipmsCall(c.env, "setTimeCondition", {
      name: form.name,
      routing_match: form.routing_match,
      routing_nomatch: form.routing_nomatch,
      starthour: form.starthour || TIME_CONDITION_DEFAULTS.startHour,
      startminute: form.startminute || TIME_CONDITION_DEFAULTS.startMinute,
      endhour: form.endhour || TIME_CONDITION_DEFAULTS.endHour,
      endminute: form.endminute || TIME_CONDITION_DEFAULTS.endMinute,
      weekdaystart: form.weekdaystart || TIME_CONDITION_DEFAULTS.weekdayStart,
      weekdayend: form.weekdayend || TIME_CONDITION_DEFAULTS.weekdayEnd,
    });
    await saveFeature(c.env, user.id, "time_condition", String(result.timecondition), form.name, `${form.routing_match} / ${form.routing_nomatch}`);
    return c.redirect(redirectWith("/portal/schedules", "ok", "Schedule saved."));
  } catch (error) {
    return c.redirect(redirectWith("/portal/schedules", "err", fail(error)));
  }
});

portalRoutes.get("/portal/filters", (c) => featurePage(c, "callerid_filter", "Caller ID filters", configuredForm("callerid_filter"), "allow_callerid_filter"));
portalRoutes.post("/portal/filters", async (c) => {
  const denied = await denyFeature(c, "allow_callerid_filter", "/portal/filters");
  if (denied) return denied;
  const user = c.get("user")!;
  const form = await readForm(c.req.raw);
  if (!(await ownsDid(c.env, user.id, form.did)) && form.did !== "all") {
    return c.redirect(redirectWith("/portal/filters", "err", "Choose a number on this account, or all."));
  }
  try {
    const result = await voipmsCall(c.env, "setCallerIDFiltering", {
      callerid: form.callerid,
      did: form.did,
      routing: form.routing,
      note: form.note,
    });
    await saveFeature(c.env, user.id, "callerid_filter", String(result.filtering), form.callerid, form.routing);
    return c.redirect(redirectWith("/portal/filters", "ok", "Caller ID filter saved."));
  } catch (error) {
    return c.redirect(redirectWith("/portal/filters", "err", fail(error)));
  }
});

portalRoutes.get("/portal/calls", async (c) => {
  const user = c.get("user")!;
  let rows: Record<string, string>[] = [];
  let error = "";
  if (user.voipms_client_id && voipmsConfigured(c.env)) {
    const to = new Date();
    const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const fmt = (date: Date) => date.toISOString().slice(0, 10);
    try {
      const result = await voipmsCall(c.env, "getResellerCDR", {
        client: user.voipms_client_id,
        date_from: fmt(from),
        date_to: fmt(to),
        timezone: -6,
        answered: 1,
        noanswer: 1,
        busy: 1,
        failed: 1,
      });
      rows = asList<Record<string, string>>(result.cdr);
    } catch (err) {
      error = fail(err);
    }
  }
  return page(
    c,
    "Call history",
    `
      <h1>Call history</h1>
      ${missingSecrets(missingVoipms(c.env))}
      ${error ? `<div class="flash flash-err">${escapeHtml(error)}</div>` : ""}
      <p class="muted">Last 7 days from voip.ms reseller CDR.</p>
      ${dataTable({
        columns: [
          { key: "date", label: "When" },
          { key: "from", label: "From" },
          { key: "to", label: "To" },
          { key: "result", label: "Result" },
          { key: "duration", label: "Duration" },
        ],
        rows: rows.map((row) => [row.date, row.callerid, row.destination, row.disposition, row.duration]),
        empty: "No calls to show.",
        filterPlaceholder: "Filter calls",
      })}
    `,
  );
});

portalRoutes.get("/portal/recordings", async (c) => {
  const user = c.get("user")!;
  const plan = await getPlan(c.env, user.plan_id);
  const subs = await c.env.DB.prepare("SELECT account FROM subaccounts WHERE user_id = ?").bind(user.id).all<{ account: string }>();
  let rows: Record<string, string>[] = [];
  let error = "";
  if (plan && planAllows(plan, "allow_recording") && voipmsConfigured(c.env) && subs.results?.[0]) {
    const to = new Date().toISOString().slice(0, 10);
    const from = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    try {
      const result = await voipmsCall(c.env, "getCallRecordings", {
        account: subs.results[0].account,
        date_from: from,
        date_to: to,
        call_type: "all",
      });
      rows = asList<Record<string, string>>(result.recordings);
    } catch (err) {
      error = fail(err);
    }
  }
  return page(
    c,
    "Recordings",
    `
      <h1>Recordings</h1>
      ${missingSecrets(missingVoipms(c.env))}
      ${plan && !planAllows(plan, "allow_recording") ? `<div class="notice">Call recording is not included in the current plan.</div>` : ""}
      ${error ? `<div class="flash flash-err">${escapeHtml(error)}</div>` : ""}
      ${dataTable({
        columns: [
          { key: "when", label: "When" },
          { key: "destination", label: "Destination" },
          { key: "type", label: "Type" },
          { key: "duration", label: "Duration" },
        ],
        rows: rows.map((row) => [row.datetime, row.destination, row.type, row.duration]),
        empty: "No recordings to show.",
        filterPlaceholder: "Filter recordings",
      })}
    `,
  );
});

async function featurePage(
  c: Context<AppEnv>,
  kind: string,
  title: string,
  formHtml: string,
  flag?: Plan extends never ? never : import("../types").FeatureFlag,
) {
  const user = c.get("user")!;
  const plan = await getPlan(c.env, user.plan_id);
  const rows = await c.env.DB.prepare("SELECT name, voipms_id, detail FROM features WHERE user_id = ? AND kind = ? ORDER BY created_at DESC")
    .bind(user.id, kind)
    .all<{ name: string; voipms_id: string; detail: string | null }>();
  const blocked = flag && plan && !planAllows(plan, flag);
  return page(
    c,
    title,
    `
      <h1>${escapeHtml(title)}</h1>
      ${missingSecrets(missingVoipms(c.env))}
      ${blocked ? `<div class="notice">This feature is not included in the current plan.</div>` : `<form class="stack panel" method="post">${formHtml}<button type="submit">Save</button></form>`}
      ${dataTable({
        columns: [
          { key: "name", label: "Name" },
          { key: "id", label: "ID" },
          { key: "detail", label: "Detail" },
        ],
        rows: (rows.results ?? []).map((row) => [row.name, row.voipms_id, row.detail || ""]),
        empty: "Nothing saved yet.",
        filterPlaceholder: "Filter saved items",
      })}
    `,
  );
}

async function denyFeature(
  c: Context<AppEnv>,
  flag: import("../types").FeatureFlag,
  path: string,
) {
  const user = c.get("user")!;
  const gate = await requireProvisioned(c.env, user);
  if ("error" in gate) return c.redirect(redirectWith(path, "err", gate.error));
  if (!planAllows(gate.plan, flag)) return c.redirect(redirectWith(path, "err", "This feature is not included in the current plan."));
  if (!user.voipms_client_id) return c.redirect(redirectWith("/portal/setup", "err", "Create the voip.ms client first."));
  return null;
}

async function saveFeature(env: Env, userId: string, kind: string, voipmsId: string, name: string, detail: string) {
  await env.DB.prepare(
    "INSERT INTO features (id, user_id, kind, voipms_id, name, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(randomId(), userId, kind, voipmsId, name, detail, nowIso())
    .run();
}

async function defaultPop(env: Env): Promise<string> {
  try {
    const servers = await voipmsCall(env, "getServersInfo");
    const recommended = asList<{ server_pop: string; server_recommended: string }>(servers.servers).find(
      (server) => server.server_recommended === "Yes",
    );
    if (recommended) return String(recommended.server_pop);
  } catch {
    // Fall through to the configured default when the lookup fails.
  }
  return env.VOIPMS_DEFAULT_POP || "1";
}

function configuredForm(kind: string): string {
  const note = FEATURE_NOTES[kind];
  return `${fields(FEATURE_FORMS[kind] ?? [])}${note ? `<p class="muted">${escapeHtml(note)}</p>` : ""}`;
}
