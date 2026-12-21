import { Hono } from "hono";
import { listPlans } from "../modules/billing/plans";
import { authenticate, createSession, sessionCookie } from "../modules/auth/session";
import { APP_CONFIG } from "../config";
import { MARKETING_FEATURES } from "../config/features";
import { hashPassword, nowIso, randomId } from "../crypto";
import { readForm, required } from "../forms";
import { escapeHtml, field, planCard, redirectWith } from "../html";
import { renderPage } from "../modules/ui/page";
import type { AppEnv } from "../types";

export const publicRoutes = new Hono<AppEnv>();

publicRoutes.get("/", async (c) => {
  const plans = await listPlans(c.env, true);
  return renderPage(
    c,
    "Hosted phone systems",
    `
      <section class="hero">
        <div>
          <p class="muted">Client portal for virtual phone systems</p>
          <h1>A business line your clients can run themselves.</h1>
          <p class="lede">Sign up, pick a plan, order a number, and route calls to SIP devices, voicemail, menus, and forwarding. The carrier side runs on the operator's voip.ms reseller account.</p>
          <p class="row">
            <a class="btn" href="/signup">Create a client account</a>
            <a class="btn btn-secondary" href="/pricing">See plans</a>
          </p>
        </div>
        <div class="panel">
          <h2>What clients get</h2>
          <p>Numbers, subaccounts, caller ID, voicemail, and the routing features included in the assigned plan. Operators manage plans, clients, and provisioning from the admin area.</p>
        </div>
      </section>
      <section class="plans">
        ${plans.map((plan) => planCard(plan, `<a class="btn" href="/signup?plan=${escapeHtml(plan.slug)}">Choose ${escapeHtml(plan.name)}</a>`)).join("")}
      </section>
    `,
  );
});

publicRoutes.get("/features", (c) =>
  renderPage(
    c,
    "Features",
    `
      <h1>Phone system features</h1>
      <p class="lede">Each feature maps to a voip.ms API method. If the reseller credentials are missing, the portal says so and does not invent a successful order.</p>
      <div class="grid-3">
        ${MARKETING_FEATURES.map((item) => `<article class="card"><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.body)}</p></article>`).join("")}
      </div>
    `,
  ),
);

publicRoutes.get("/pricing", async (c) => {
  const plans = await listPlans(c.env, true);
  return renderPage(
    c,
    "Pricing",
    `
      <h1>Plans</h1>
      <p class="lede">Plan limits control how many numbers and subaccounts a client can provision, and which routing features are available. Number rental is billed through the plan's DID rates when a number is connected.</p>
      <section class="plans">
        ${plans.map((plan) => planCard(plan, `<a class="btn" href="/signup?plan=${escapeHtml(plan.slug)}">Start with ${escapeHtml(plan.name)}</a>`)).join("")}
      </section>
    `,
  );
});

publicRoutes.get("/signup", (c) => {
  const plan = c.req.query("plan") ?? "";
  return renderPage(
    c,
    "Create account",
    `
      <h1>Create a client account</h1>
      <form class="stack" method="post" action="/signup">
        <input type="hidden" name="plan" value="${escapeHtml(plan)}">
        ${field("First name", "first_name", "", "text", "required")}
        ${field("Last name", "last_name", "", "text", "required")}
        ${field("Company", "company")}
        ${field("Email", "email", "", "email", "required")}
        ${field("Password", "password", "", "password", `required minlength=${APP_CONFIG.passwordMinLength}`)}
        ${field("Phone", "phone", "", "tel", "required")}
        ${field("Address", "address", "", "text", "required")}
        ${field("City", "city", "", "text", "required")}
        ${field("State or province", "state", "", "text", "required")}
        ${field("Country", "country", "UNITED STATES", "text", "required")}
        ${field("ZIP or postal code", "zip", "", "text", "required")}
        <button type="submit">Create account</button>
      </form>
    `,
  );
});

publicRoutes.post("/signup", async (c) => {
  const form = await readForm(c.req.raw);
  const missing = required(form, [
    "first_name",
    "last_name",
    "email",
    "password",
    "phone",
    "address",
    "city",
    "state",
    "country",
    "zip",
  ]);
  if (missing) return c.redirect(redirectWith("/signup", "err", `Missing ${missing}.`));
  if (form.password.length < APP_CONFIG.passwordMinLength) {
    return c.redirect(redirectWith("/signup", "err", `Use a password of at least ${APP_CONFIG.passwordMinLength} characters.`));
  }

  const email = form.email.toLowerCase();
  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (exists) return c.redirect(redirectWith("/signup", "err", "That email already has an account."));

  const plan = form.plan
    ? await c.env.DB.prepare("SELECT id FROM plans WHERE slug = ? AND active = 1").bind(form.plan).first<{ id: string }>()
    : null;
  const { hash, salt } = await hashPassword(form.password);
  const id = randomId();
  const stamp = nowIso();
  await c.env.DB.prepare(
    `INSERT INTO users (
      id, email, password_hash, password_salt, role, first_name, last_name, company, phone,
      address, city, state, country, zip, plan_id, subscription_status, voipms_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'client', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'none', 'not_provisioned', ?, ?)`,
  )
    .bind(
      id,
      email,
      hash,
      salt,
      form.first_name,
      form.last_name,
      form.company || null,
      form.phone,
      form.address,
      form.city,
      form.state,
      form.country,
      form.zip,
      plan?.id ?? null,
      stamp,
      stamp,
    )
    .run();

  const token = await createSession(c.env, id);
  c.header("Set-Cookie", sessionCookie(token, new URL(c.req.url).protocol === "https:"));
  return c.redirect("/portal/billing");
});

publicRoutes.get("/login", (c) =>
  renderPage(
    c,
    "Sign in",
    `
      <h1>Sign in</h1>
      <form class="stack" method="post" action="/login">
        ${field("Email", "email", "", "email", "required")}
        ${field("Password", "password", "", "password", "required")}
        <button type="submit">Sign in</button>
      </form>
    `,
  ),
);

publicRoutes.post("/login", async (c) => {
  const form = await readForm(c.req.raw);
  const user = await authenticate(c.env, form.email ?? "", form.password ?? "");
  if (!user) return c.redirect(redirectWith("/login", "err", "Email or password is incorrect."));
  const token = await createSession(c.env, user.id);
  c.header("Set-Cookie", sessionCookie(token, new URL(c.req.url).protocol === "https:"));
  return c.redirect(user.role === "admin" ? "/admin" : "/portal");
});
