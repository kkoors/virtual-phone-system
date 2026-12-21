import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, hashPassword, isEncryptedSecret, verifyPassword } from "./crypto";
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

describe("stored secrets", () => {
  it("encrypts a voip.ms client password so the stored value is not plaintext", async () => {
    const key = "local-test-encryption-key";
    const password = "VmSecretValue123";
    const stored = await encryptSecret(password, key);
    expect(isEncryptedSecret(stored)).toBe(true);
    expect(stored).not.toContain(password);
    expect(await decryptSecret(stored, key)).toBe(password);
    await expect(decryptSecret(stored, "different-encryption-key")).rejects.toThrow();
    await expect(decryptSecret(password, key)).rejects.toThrow("not encrypted");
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

