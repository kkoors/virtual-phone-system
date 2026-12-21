import { missingVoipms, secret } from "../../config";

export class VoipMsError extends Error {
  status: string;
  constructor(status: string, message?: string) {
    super(message || status);
    this.status = status;
  }
}

export type VoipMsResponse = Record<string, unknown> & { status: string };

const ENDPOINT = "https://voip.ms/api/v1/rest.php";

export function voipmsConfigured(env: Env): boolean {
  return missingVoipms(env).length === 0;
}

export async function voipmsCall(
  env: Env,
  method: string,
  params: Record<string, string | number | boolean | undefined | null> = {},
): Promise<VoipMsResponse> {
  const username = secret(env, "VOIPMS_API_USERNAME");
  const password = secret(env, "VOIPMS_API_PASSWORD");
  if (!username || !password) {
    throw new VoipMsError(
      "missing_credentials",
      "voip.ms API credentials are not configured. Set VOIPMS_API_USERNAME and VOIPMS_API_PASSWORD.",
    );
  }

  const body = new URLSearchParams();
  body.set("api_username", username);
  body.set("api_password", password);
  body.set("method", method);
  body.set("content_type", "json");
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    body.set(key, typeof value === "boolean" ? (value ? "1" : "0") : String(value));
  }

  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const text = await response.text();
  let parsed: VoipMsResponse;
  try {
    parsed = JSON.parse(text) as VoipMsResponse;
  } catch {
    throw new VoipMsError("invalid_response", "voip.ms returned a non-JSON response.");
  }
  if (parsed.status !== "success") {
    throw new VoipMsError(String(parsed.status), explainVoipStatus(String(parsed.status)));
  }
  return parsed;
}

export function explainVoipStatus(status: string): string {
  const known: Record<string, string> = {
    invalid_credentials: "voip.ms rejected the API username or password.",
    api_not_enabled: "The voip.ms API is not enabled on the reseller account.",
    ip_not_enabled: "This server IP is not on the voip.ms API whitelist. Call getIP from the setup page and add that address.",
    api_limit_exceeded: "voip.ms API rate limit was reached. Wait a minute and try again.",
    missing_credentials: "voip.ms API credentials are not configured.",
  };
  return known[status] ?? `voip.ms returned ${status}.`;
}

export function asList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export const ROUTING_HEADERS = [
  "account",
  "fwd",
  "vm",
  "sip",
  "grp",
  "ivr",
  "sys",
  "recording",
  "queue",
  "cb",
  "tc",
  "disa",
  "ch",
  "cfb",
  "none",
] as const;

export function isRoutingValue(value: string): boolean {
  const [header, record] = value.split(":");
  if (!ROUTING_HEADERS.includes(header as (typeof ROUTING_HEADERS)[number])) return false;
  if (header === "none") return record === "" || record === undefined;
  if (header === "sys") {
    return ["hangup", "busy", "noservice", "disconnected", "dtmf", "echo"].includes(record ?? "");
  }
  return Boolean(record);
}
