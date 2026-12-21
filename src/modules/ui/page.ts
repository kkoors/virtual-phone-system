import type { Context } from "hono";
import { appName } from "../../config/app";
import type { AppEnv } from "../../types";
import { flashFromUrl } from "./components";
import { layout } from "./layout";

export function renderPage(
  c: Context<AppEnv>,
  title: string,
  body: string,
  nav: "marketing" | "portal" | "admin" = "marketing",
): Response {
  return c.html(
    layout({
      title,
      user: c.get("user"),
      appName: appName(c.env),
      theme: c.get("theme"),
      enabledFeatures: c.get("enabledFeatures"),
      nav,
      flash: flashFromUrl(new URL(c.req.url)),
      body,
    }),
  );
}
