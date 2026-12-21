import { nowIso, randomId } from "../../crypto";
import type { User } from "../../types";
import { voipmsCall } from "./client";

export async function provisionVoipClient(env: Env, user: User): Promise<string> {
  if (user.voipms_client_id) return user.voipms_client_id;
  if (!user.address || !user.city || !user.state || !user.country || !user.zip || !user.phone) {
    throw new Error("Client profile is missing the address fields voip.ms requires.");
  }
  const password = `Vm${randomId().replaceAll("-", "").slice(0, 12)}`;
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
    .bind(clientId, password, nowIso(), user.id)
    .run();
  return clientId;
}
