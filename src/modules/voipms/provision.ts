import { clientPasswordKey } from "../../config";
import { decryptSecret, encryptSecret, isEncryptedSecret, nowIso, randomId } from "../../crypto";
import type { User } from "../../types";
import { voipmsCall } from "./client";

export async function provisionVoipClient(env: Env, user: User): Promise<string> {
  if (user.voipms_client_id) return user.voipms_client_id;
  if (!user.address || !user.city || !user.state || !user.country || !user.zip || !user.phone) {
    throw new Error("Client profile is missing the address fields voip.ms requires.");
  }
  const key = clientPasswordKey(env);
  if (!key) {
    throw new Error("VOIPMS_CLIENT_PASSWORD_KEY is not configured. The reseller client password will not be stored.");
  }
  const password = `Vm${randomId().replaceAll("-", "").slice(0, 12)}`;
  const encrypted = await encryptSecret(password, key);
  const result = await voipmsCall(env, "signupClient", {
    firstname: user.first_name,
    lastname: user.last_name,
    company: user.company,
    address: user.address,
    city: user.city,
    state: user.state,
    country: user.country,
    zip: user.zip,
    phone_number: user.phone,
    email: user.email,
    confirm_email: user.email,
    password,
    confirm_password: password,
    activate: 1,
  });
  const clientId = String(result.client ?? "");
  if (!clientId) throw new Error("voip.ms did not return a client ID.");
  await env.DB.prepare(
    "UPDATE users SET voipms_client_id = ?, voipms_status = 'active', voipms_client_password = ?, updated_at = ? WHERE id = ?",
  )
    .bind(clientId, encrypted, nowIso(), user.id)
    .run();
  return clientId;
}

export async function readVoipClientPassword(env: Env, userId: string): Promise<string | null> {
  const key = clientPasswordKey(env);
  if (!key) return null;
  const row = await env.DB.prepare("SELECT voipms_client_password FROM users WHERE id = ?")
    .bind(userId)
    .first<{ voipms_client_password: string | null }>();
  const stored = row?.voipms_client_password;
  if (!stored) return null;
  if (!isEncryptedSecret(stored)) {
    const encrypted = await encryptSecret(stored, key);
    await env.DB.prepare("UPDATE users SET voipms_client_password = ?, updated_at = ? WHERE id = ?")
      .bind(encrypted, nowIso(), userId)
      .run();
    return stored;
  }
  return decryptSecret(stored, key);
}

export async function reencryptLegacyClientPasswords(env: Env): Promise<void> {
  const key = clientPasswordKey(env);
  if (!key) return;
  const rows = await env.DB.prepare(
    "SELECT id, voipms_client_password FROM users WHERE voipms_client_password IS NOT NULL AND voipms_client_password != ''",
  ).all<{ id: string; voipms_client_password: string }>();
  for (const row of rows.results ?? []) {
    if (isEncryptedSecret(row.voipms_client_password)) continue;
    const encrypted = await encryptSecret(row.voipms_client_password, key);
    await env.DB.prepare("UPDATE users SET voipms_client_password = ?, updated_at = ? WHERE id = ?")
      .bind(encrypted, nowIso(), row.id)
      .run();
  }
}
