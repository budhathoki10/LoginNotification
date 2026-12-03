import type { Message, Provider } from "./types.js";
import { display, escapeHtml, webhookUrl } from "./security.js";
export class ProviderError extends Error {
  constructor(
    public code: string,
    public retryable = false,
    public retryAfterMs = 0,
  ) {
    super("Notification delivery failed");
  }
}
async function request(
  url: string,
  body: unknown,
  signal: AbortSignal,
  telegram = false,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal,
      redirect: "error",
    });
  } catch {
    throw new ProviderError(signal.aborted ? "TIMEOUT" : "NETWORK", true);
  }
  let data: Record<string, unknown> = {};
  if (response.status !== 204) {
    try {
      const reader = response.body?.getReader();
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      if (reader) {
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            bytes += chunk.value.byteLength;
            if (bytes > 65536) {
              await reader.cancel();
              throw new Error("Response too large");
            }
            chunks.push(chunk.value);
          }
        } finally {
          reader.releaseLock();
        }
      }
      const text = new TextDecoder().decode(Buffer.concat(chunks));
      if (text.length < 65536) {
        const parsed: unknown = JSON.parse(text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
          data = parsed as Record<string, unknown>;
      }
    } catch {
      /* Provider responses are never exposed. */
    }
  }
  if (response.ok && (!telegram || data.ok === true)) return;
  const status = Number(data.error_code) || response.status;
  const parameters = data.parameters as { retry_after?: number } | undefined;
  const header = response.headers.get("retry-after");
  const headerMs = header
    ? Number.isFinite(Number(header))
      ? Number(header) * 1000
      : Math.max(0, Date.parse(header) - Date.now())
    : 0;
  const after = telegram
    ? Number(parameters?.retry_after) * 1000
    : Number(data.retry_after) * 1000;
  throw new ProviderError(
    status === 429
      ? "RATE_LIMITED"
      : status === 401
        ? "AUTHENTICATION"
        : status === 403
          ? "FORBIDDEN"
          : status === 400
            ? "INVALID_REQUEST"
            : status === 404
              ? "NOT_FOUND"
              : "HTTP_ERROR",
    status === 429 || status >= 500,
    Math.max(0, after || 0, headerMs || 0),
  );
}
function lines(m: Message): string {
  return [
    m.title,
    "",
    ...Object.entries(m.fields).map(([k, v]) => `${k}: ${display(v)}`),
    ...(m.description ? ["", m.description] : []),
  ].join("\n");
}
export function telegramProvider(config: {
  botToken: string;
  chatId: string | number;
}): Provider {
  if (
    typeof config.botToken !== "string" ||
    !/^\d+:[A-Za-z0-9_-]{20,}$/.test(config.botToken)
  )
    throw new Error("Invalid Telegram bot token");
  if (!/^(?:-?\d+|@[A-Za-z0-9_]{5,})$/.test(String(config.chatId)))
    throw new Error("Invalid Telegram chat ID");
  return {
    name: "telegram",
    minIntervalMs: 3100,
    async send(m, { signal }) {
      const text = escapeHtml(lines(m).slice(0, 4000));
      await request(
        `https://api.telegram.org/bot${config.botToken}/sendMessage`,
        { chat_id: config.chatId, text, parse_mode: "HTML" },
        signal,
        true,
      );
    },
  };
}
export function discordProvider(config: {
  webhookUrl: string;
  username?: string;
  mode?: "embed" | "text";
}): Provider {
  const url = webhookUrl(config.webhookUrl);
  return {
    name: "discord",
    minIntervalMs: 500,
    async send(m, { signal }) {
      const text = lines(m).replace(/@/g, "@\u200b");
      await request(
        url,
        {
          allowed_mentions: { parse: [] },
          ...(config.username
            ? { username: config.username.slice(0, 80) }
            : {}),
          ...(config.mode === "text"
            ? { content: text.slice(0, 2000) }
            : {
                embeds: [
                  {
                    title: m.title.replace(/@/g, "@\u200b").slice(0, 256),
                    description: text.slice(0, 4096),
                    color:
                      m.severity === "critical" || m.severity === "error"
                        ? 0xed4245
                        : m.severity === "warning"
                          ? 0xfee75c
                          : 0x57f287,
                  },
                ],
              }),
        },
        signal,
      );
    },
  };
}
