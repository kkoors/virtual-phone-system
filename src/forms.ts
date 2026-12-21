export async function readForm(request: Request): Promise<Record<string, string>> {
  const body = await request.formData();
  const out: Record<string, string> = {};
  for (const [key, value] of body.entries()) {
    if (typeof value === "string") out[key] = value.trim();
  }
  return out;
}

export function required(form: Record<string, string>, keys: string[]): string | null {
  for (const key of keys) {
    if (!form[key]) return key;
  }
  return null;
}

export function checked(form: Record<string, string>, key: string): boolean {
  return form[key] === "1" || form[key] === "on" || form[key] === "yes";
}
