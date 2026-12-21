import { ADMIN_NAV, APP_CONFIG, PORTAL_FEATURES } from "../../config";
import { themeById, type ThemeId } from "../../config/themes";
import type { User } from "../../types";
import { escapeHtml } from "./escape";

type LayoutOptions = {
  title: string;
  user: User | null;
  appName: string;
  theme: ThemeId;
  body: string;
  flash?: { kind: "ok" | "err"; text: string } | null;
  nav?: "marketing" | "portal" | "admin";
  enabledFeatures?: string[];
};

export function layout(options: LayoutOptions): string {
  const { title, user, appName, body, flash, nav = "marketing", theme, enabledFeatures } = options;
  const themeConfig = themeById(theme);
  const flashHtml = flash
    ? `<div class="flash ${flash.kind === "ok" ? "flash-ok" : "flash-err"}">${escapeHtml(flash.text)}</div>`
    : "";

  const marketingNav = `
    <a href="/features">Features</a>
    <a href="/pricing">Pricing</a>
    <a href="/settings">Settings</a>
    ${user ? `<a href="${user.role === "admin" ? "/admin" : "/portal"}">Open portal</a>` : `<a href="/login">Sign in</a><a class="btn btn-small" href="/signup">Start a system</a>`}
  `;

  const portalLinks = PORTAL_FEATURES.filter((feature) => {
    if (!feature.nav) return false;
    if (feature.id === "overview" || feature.id === "settings") return true;
    if (!enabledFeatures) return true;
    return enabledFeatures.includes(feature.id);
  }).map((feature) => [feature.path, feature.label] as const);

  const side =
    nav === "portal" || nav === "admin"
      ? `<aside class="side">
          <a class="brand" href="/">${escapeHtml(appName)}</a>
          <p class="side-label">${nav === "admin" ? "Operator" : "Client portal"}</p>
          <nav>
            ${(nav === "admin" ? ADMIN_NAV.map((item) => [item.path, item.label] as const) : portalLinks)
              .map(([href, label]) => `<a href="${href}">${label}</a>`)
              .join("")}
          </nav>
          <form method="post" action="/logout" class="side-foot">
            <button class="linkish" type="submit">Sign out</button>
          </form>
        </aside>`
      : "";

  const styles = [...APP_CONFIG.stylesheets, themeConfig.stylesheet]
    .map((href) => `<link rel="stylesheet" href="${href}">`)
    .join("\n  ");

  return `<!doctype html>
<html lang="en" data-theme="${escapeHtml(themeConfig.id)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <title>${escapeHtml(title)} · ${escapeHtml(appName)}</title>
  ${styles}
</head>
<body class="${nav}">
  ${
    nav === "marketing"
      ? `<header class="top">
          <a class="brand" href="/">${escapeHtml(appName)}</a>
          <nav>${marketingNav}</nav>
        </header>`
      : ""
  }
  <div class="${nav === "marketing" ? "shell" : "app-shell"}">
    ${side}
    <main>
      ${flashHtml}
      ${body}
    </main>
  </div>
  ${nav === "marketing" ? `<footer class="foot"><p>${escapeHtml(appName)} hosts client phone systems on voip.ms. Numbers, routing, and billing stay in one portal.</p></footer>` : ""}
  <script src="${APP_CONFIG.script}" defer></script>
</body>
</html>`;
}
