import { Hono } from "hono";
import { configurableFeatures } from "../../config/features";
import { DEFAULT_THEME, THEMES, isThemeId } from "../../config/themes";
import { readForm } from "../../forms";
import { escapeHtml, redirectWith } from "../../html";
import { renderPage } from "../ui/page";
import type { AppEnv } from "../../types";
import { enabledFeatureIds, saveUserTheme, setSiteSetting, siteSetting, themeCookie } from "./store";

export const settingsRoutes = new Hono<AppEnv>();

function themeCards(current: string, action: string): string {
  return `<form method="post" action="${action}">
    <div class="theme-grid">
      ${THEMES.map(
        (theme) => `<label class="theme-card ${theme.id === current ? "is-active" : ""}">
          <span class="swatch swatch-${theme.id}"></span>
          <strong>${escapeHtml(theme.name)}</strong>
          <span class="muted">${escapeHtml(theme.description)}</span>
          <span><input type="radio" name="theme" value="${theme.id}" ${theme.id === current ? "checked" : ""}> Use this theme</span>
        </label>`,
      ).join("")}
    </div>
    <p class="stack-gap"><button type="submit">Apply theme</button></p>
  </form>`;
}

settingsRoutes.get("/settings", (c) =>
  renderPage(
    c,
    "Settings",
    `
      <h1>Settings</h1>
      <p class="lede">Choose a theme for this browser. Signed-in clients and operators keep the choice on their account.</p>
      ${themeCards(c.get("theme"), "/settings")}
    `,
  ),
);

settingsRoutes.post("/settings", async (c) => {
  const form = await readForm(c.req.raw);
  if (!isThemeId(form.theme)) return c.redirect(redirectWith("/settings", "err", "Choose a listed theme."));
  const user = c.get("user");
  if (user) await saveUserTheme(c.env, user.id, form.theme);
  c.header("Set-Cookie", themeCookie(form.theme, new URL(c.req.url).protocol === "https:"));
  return c.redirect(redirectWith("/settings", "ok", "Theme applied."));
});

settingsRoutes.get("/portal/settings", (c) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login");
  if (user.role === "admin") return c.redirect("/admin/settings");
  return renderPage(
    c,
    "Settings",
    `
      <h1>Settings</h1>
      <p class="lede">The selected theme applies across the portal, billing pages, and marketing pages.</p>
      ${themeCards(c.get("theme"), "/portal/settings")}
    `,
    "portal",
  );
});

settingsRoutes.post("/portal/settings", async (c) => {
  const user = c.get("user");
  if (!user || user.role !== "client") return c.redirect("/login");
  const form = await readForm(c.req.raw);
  if (!isThemeId(form.theme)) return c.redirect(redirectWith("/portal/settings", "err", "Choose a listed theme."));
  await saveUserTheme(c.env, user.id, form.theme);
  c.header("Set-Cookie", themeCookie(form.theme, new URL(c.req.url).protocol === "https:"));
  return c.redirect(redirectWith("/portal/settings", "ok", "Theme applied."));
});

settingsRoutes.get("/admin/settings", async (c) => {
  const user = c.get("user");
  if (!user) return c.redirect("/login");
  if (user.role !== "admin") return c.redirect("/portal");
  const enabled = await enabledFeatureIds(c.env);
  const defaultTheme = (await siteSetting(c.env, "default_theme")) ?? DEFAULT_THEME;
  return renderPage(
    c,
    "Settings",
    `
      <h1>Settings</h1>
      <h2>Your theme</h2>
      ${themeCards(c.get("theme"), "/admin/settings")}
      <h2>Site default theme</h2>
      <form class="stack panel" method="post" action="/admin/settings/default">
        <label>Default theme for visitors
          <select name="theme">
            ${THEMES.map((theme) => `<option value="${theme.id}" ${theme.id === defaultTheme ? "selected" : ""}>${escapeHtml(theme.name)}</option>`).join("")}
          </select>
        </label>
        <button type="submit">Save default theme</button>
      </form>
      <h2>Portal features</h2>
      <form class="stack panel" method="post" action="/admin/settings/features">
        ${configurableFeatures()
          .map(
            (feature) =>
              `<label><input type="checkbox" name="feature" value="${escapeHtml(feature.id)}" ${enabled.includes(feature.id) ? "checked" : ""}> ${escapeHtml(feature.label)}</label>`,
          )
          .join("")}
        <button type="submit">Save feature availability</button>
      </form>
    `,
    "admin",
  );
});

settingsRoutes.post("/admin/settings", async (c) => {
  const user = c.get("user");
  if (!user || user.role !== "admin") return c.redirect("/login");
  const form = await readForm(c.req.raw);
  if (!isThemeId(form.theme)) return c.redirect(redirectWith("/admin/settings", "err", "Choose a listed theme."));
  await saveUserTheme(c.env, user.id, form.theme);
  c.header("Set-Cookie", themeCookie(form.theme, new URL(c.req.url).protocol === "https:"));
  return c.redirect(redirectWith("/admin/settings", "ok", "Theme applied."));
});

settingsRoutes.post("/admin/settings/default", async (c) => {
  const user = c.get("user");
  if (!user || user.role !== "admin") return c.redirect("/login");
  const form = await readForm(c.req.raw);
  if (!isThemeId(form.theme)) return c.redirect(redirectWith("/admin/settings", "err", "Choose a listed theme."));
  await setSiteSetting(c.env, "default_theme", form.theme);
  return c.redirect(redirectWith("/admin/settings", "ok", "Default theme saved."));
});

settingsRoutes.post("/admin/settings/features", async (c) => {
  const user = c.get("user");
  if (!user || user.role !== "admin") return c.redirect("/login");
  const body = await c.req.raw.formData();
  const allowed = new Set(configurableFeatures().map((feature) => feature.id));
  const selected = body.getAll("feature").filter((value): value is string => typeof value === "string" && allowed.has(value));
  await setSiteSetting(c.env, "enabled_features", JSON.stringify(selected));
  return c.redirect(redirectWith("/admin/settings", "ok", "Feature availability saved."));
});
