import { Hono } from "hono";
import { featureByPath } from "./config/features";
import { assertSameOrigin, clearSessionCookie, destroySession, ensureAdmin, userFromRequest } from "./modules/auth/session";
import { handleStripeWebhook } from "./modules/billing/stripe";
import { enabledFeatureIds, resolveTheme } from "./modules/settings/store";
import { settingsRoutes } from "./modules/settings/routes";
import { renderPage } from "./modules/ui/page";
import { adminRoutes } from "./pages/admin";
import { portalRoutes } from "./pages/portal";
import { publicRoutes } from "./pages/public";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>();

app.use("*", async (c, next) => {
  await ensureAdmin(c.env);
  const user = await userFromRequest(c.env, c.req.raw);
  c.set("user", user);
  c.set("theme", await resolveTheme(c.env, c.req.raw, user));
  c.set("enabledFeatures", await enabledFeatureIds(c.env));
  const path = new URL(c.req.url).pathname;
  if (path !== "/stripe/webhook" && !assertSameOrigin(c.req.raw)) {
    return c.text("Cross-site request blocked.", 403);
  }
  await next();
});

app.post("/stripe/webhook", (c) => handleStripeWebhook(c.env, c.req.raw));

app.post("/logout", async (c) => {
  await destroySession(c.env, c.req.raw);
  c.header("Set-Cookie", clearSessionCookie(new URL(c.req.url).protocol === "https:"));
  return c.redirect("/");
});

app.use("/portal/*", async (c, next) => {
  const feature = featureByPath(new URL(c.req.url).pathname);
  if (feature && feature.id !== "overview" && feature.id !== "settings" && !c.get("enabledFeatures").includes(feature.id)) {
    return renderPage(c, feature.title, `<h1>${feature.title}</h1><div class="notice">This feature is turned off in site settings.</div>`, "portal");
  }
  await next();
});

app.route("/", publicRoutes);
app.route("/", portalRoutes);
app.route("/", adminRoutes);
app.route("/", settingsRoutes);

app.get("/health", (c) => c.json({ ok: true }));

app.notFound((c) => c.env.ASSETS.fetch(c.req.raw));

app.onError((error, c) => {
  console.error(JSON.stringify({ message: "request failed", error: error.message }));
  return c.text("Something went wrong.", 500);
});

export default app;
