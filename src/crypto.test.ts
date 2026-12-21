import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./crypto";
import { isRoutingValue } from "./modules/voipms/client";
import { dataTable } from "./modules/ui/table";
import { isThemeId } from "./config/themes";

describe("passwords", () => {
  it("verifies a matching password and rejects a different one", async () => {
    const stored = await hashPassword("correct horse battery");
    expect(await verifyPassword("correct horse battery", stored.salt, stored.hash)).toBe(true);
    expect(await verifyPassword("wrong password", stored.salt, stored.hash)).toBe(false);
  });
});

describe("routing values", () => {
  it("accepts voip.ms route headers and rejects unknown ones", () => {
    expect(isRoutingValue("account:100001_desk")).toBe(true);
    expect(isRoutingValue("none:")).toBe(true);
    expect(isRoutingValue("sys:hangup")).toBe(true);
    expect(isRoutingValue("javascript:alert(1)")).toBe(false);
  });
});

describe("shared table", () => {
  it("escapes text cells and uses the shared table class", () => {
    const html = dataTable({
      columns: [{ key: "name", label: "Name" }],
      rows: [["<script>alert(1)</script>"]],
      empty: "None",
    });
    expect(html).toContain('class="data-table"');
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("No matching rows.");
  });
});

describe("themes", () => {
  it("accepts configured theme ids only", () => {
    expect(isThemeId("harbor")).toBe(true);
    expect(isThemeId("neon")).toBe(false);
  });
});

