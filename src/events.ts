import type { EventType, Message, NotificationEvent } from "./types.js";
export const definitions: Record<EventType, [string, string, string[]]> = {
  signup: ["🎉", "New registration", ["username", "totalUsers"]],
  login: ["🟢", "Successful login", ["username"]],
  logout: ["👋", "User logout", ["username"]],
  accountDeleted: ["🗑️", "Account deleted", ["username", "totalUsers"]],
  payment: ["💰", "New payment received", ["username", "amount", "currency"]],
  subscription: [
    "⭐",
    "New subscription",
    ["username", "plan", "amount", "currency", "interval"],
  ],
  paymentFailed: ["❌", "Payment failed", ["username", "reason"]],
  subscriptionCancelled: ["📋", "Subscription cancelled", ["username", "plan"]],
  error: ["🚨", "Application error", ["message", "severity", "source"]],
  deployment: [
    "🚀",
    "Application deployment",
    ["version", "environment", "status"],
  ],
  feedback: ["💬", "User feedback", ["username", "message", "rating"]],
  milestone: ["🏆", "Business milestone", ["title", "value"]],
  custom: ["📣", "Custom event", ["title", "emoji", "fields"]],
};
export function validate(type: string, data: Record<string, unknown>): void {
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    if (
      ["totalUsers", "amount", "rating", "value"].includes(k) &&
      !(typeof v === "number" && Number.isFinite(v) && v >= 0)
    )
      throw new Error("Invalid numeric event field");
    if (k === "totalUsers" && !Number.isInteger(v))
      throw new Error("Invalid user count");
    if (
      k === "currency" &&
      (typeof v !== "string" || !Intl.supportedValuesOf("currency").includes(v))
    )
      throw new Error("Invalid currency");
    if (
      k === "severity" &&
      !["info", "warning", "error", "critical"].includes(String(v))
    )
      throw new Error("Invalid severity");
    if (
      k !== "fields" &&
      !["totalUsers", "amount", "rating", "value"].includes(k) &&
      typeof v !== "string"
    )
      throw new Error("Invalid event field");
  }
  const required: Record<string, string[]> = {
    payment: ["amount", "currency"],
    subscription: ["plan", "amount", "currency", "interval"],
    paymentFailed: ["reason"],
    subscriptionCancelled: ["plan"],
    error: ["message"],
    deployment: ["version", "environment", "status"],
    feedback: ["message"],
    milestone: ["title"],
    custom: ["title"],
  };
  for (const k of required[type] ?? [])
    if (data[k] === undefined) throw new Error("Missing required event field");
  if (
    type === "deployment" &&
    !["success", "failed"].includes(String(data.status))
  )
    throw new Error("Invalid deployment status");
  if (
    type === "custom" &&
    data.fields !== undefined &&
    (!data.fields ||
      typeof data.fields !== "object" ||
      Array.isArray(data.fields))
  )
    throw new Error("Invalid custom fields");
}
export function defaultMessage(
  event: NotificationEvent,
  emojis = true,
): Message {
  const def = Object.hasOwn(definitions, event.type)
    ? definitions[event.type as EventType]
    : undefined;
  const fields: Record<string, unknown> = { Project: event.project };
  for (const [k, v] of Object.entries(event.data)) {
    if (v === undefined || ["title", "emoji", "currency", "fields"].includes(k))
      continue;
    const label =
      k === "totalUsers" ? "Total users" : k[0]!.toUpperCase() + k.slice(1);
    fields[label] =
      k === "amount" ? `${event.data.currency} ${Number(v).toFixed(2)}` : v;
  }
  if (event.type === "custom") Object.assign(fields, event.data.fields);
  return {
    title: `${emojis ? String(event.data.emoji ?? def?.[0] ?? "📣") + " " : ""}${event.data.title ?? def?.[1] ?? event.type}`,
    fields,
    severity: event.severity,
  };
}
