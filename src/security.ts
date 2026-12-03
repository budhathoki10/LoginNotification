const sensitive =
  /password|secret|token|authorization|cookie|apikey|privatekey|databaseurl|cardnumber|cvv/i;
export function sanitise(
  value: unknown,
  keys: string[] = [],
  credentials: string[] = [],
): unknown {
  const seen = new WeakSet<object>();
  let budget = 300;
  const walk = (v: unknown, depth: number): unknown => {
    if (--budget < 0 || depth > 8) return "[Truncated]";
    if (typeof v === "string") {
      let s = v.slice(0, 4000);
      for (const c of credentials) if (c) s = s.split(c).join("[REDACTED]");
      return s
        .replace(
          /(?:postgres(?:ql)?|mongodb(?:\+srv)?):\/\/[^\s]+/gi,
          "[REDACTED]",
        )
        .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+\b/g, "[REDACTED]");
    }
    if (v === null || typeof v === "boolean" || typeof v === "number") return v;
    if (typeof v !== "object") return String(v);
    if (seen.has(v)) return "[Circular]";
    seen.add(v);
    const out: Record<string, unknown> = Object.create(null);
    for (const k of Object.keys(v).slice(0, 50)) {
      if (["__proto__", "constructor", "prototype"].includes(k)) continue;
      const normal = k.replace(/[^a-z0-9]/gi, "");
      const descriptor = Object.getOwnPropertyDescriptor(v, k);
      if (descriptor && "value" in descriptor && descriptor.value === undefined)
        continue;
      out[String(walk(k.slice(0, 100), depth + 1))] =
        sensitive.test(normal) ||
        keys.some(
          (x) =>
            x.replace(/[^a-z0-9]/gi, "").toLowerCase() === normal.toLowerCase(),
        )
          ? "[REDACTED]"
          : descriptor && "value" in descriptor
            ? walk(descriptor.value, depth + 1)
            : "[Accessor]";
    }
    return out;
  };
  return walk(value, 0);
}
export function webhookUrl(value: string): string {
  try {
    const u = new URL(value);
    if (
      u.protocol !== "https:" ||
      u.hostname !== "discord.com" ||
      u.port ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !/^\/api(?:\/v10)?\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(u.pathname)
    )
      throw 0;
    return u.href;
  } catch {
    throw new Error("Invalid Discord webhook URL");
  }
}
export const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
export const display = (v: unknown): string =>
  typeof v === "object" ? JSON.stringify(v) : String(v);
