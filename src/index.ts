import { randomUUID } from "node:crypto";
import type {
  DeliveryOptions,
  DeliveryResult,
  Diagnostic,
  EventType,
  Message,
  NotificationEvent,
  Notifier,
  NotifierConfig,
  Provider,
  ProviderResult,
} from "./types.js";
import { sanitise } from "./security.js";
import {
  discordProvider,
  ProviderError,
  telegramProvider,
} from "./providers.js";
import { defaultMessage, definitions, validate } from "./events.js";
export * from "./types.js";
export {
  ProviderError,
  telegramProvider,
  discordProvider,
} from "./providers.js";
export class DeliveryError extends Error {
  constructor(public result: DeliveryResult) {
    super("Notification delivery failed");
  }
}
const safeError = (code: string) => ({
  code: /^[A-Z_]{1,40}$/.test(code) ? code : "PROVIDER_ERROR",
  message: "Notification delivery failed",
});
function positive(v: number | undefined, fallback: number, zero = false) {
  if (v === undefined) return fallback;
  if (
    !Number.isFinite(v) ||
    v > 2147483647 ||
    v < (zero ? 0 : 1) ||
    !Number.isInteger(v)
  )
    throw new Error("Invalid numeric configuration");
  return v;
}
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error("Cancelled"));
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      done();
      reject(new Error("Cancelled"));
    };
    const timer = setTimeout(() => {
      done();
      resolve();
    }, ms);
    signal.addEventListener("abort", abort, { once: true });
  });
export function createNotifier(config: NotifierConfig): Notifier {
  if (
    !config ||
    typeof config.project !== "string" ||
    !config.project.trim() ||
    config.project.length > 200
  )
    throw new Error("A project name of 1 to 200 characters is required");
  if (config.formatting?.timezone)
    new Intl.DateTimeFormat("en", { timeZone: config.formatting.timezone });
  const providers: Provider[] = [];
  if (config.providers?.telegram)
    providers.push(telegramProvider(config.providers.telegram));
  if (config.providers?.discord)
    providers.push(discordProvider(config.providers.discord));
  providers.push(...(config.providers?.custom ?? []));
  if (
    !providers.length ||
    providers.some((p) => !p.name || typeof p.send !== "function") ||
    new Set(providers.map((p) => p.name)).size !== providers.length
  )
    throw new Error("Configure unique notification providers");
  const concurrency = positive(config.queue?.concurrency, 4),
    capacity = positive(config.queue?.capacity, 100),
    timeout = positive(config.timeoutMs, 5000),
    deadline = positive(config.deadlineMs, 30000),
    attempts = positive(config.retry?.maxAttempts, 3),
    base = positive(config.retry?.baseDelayMs, 250, true),
    maxDelay = positive(config.retry?.maxDelayMs, 5000),
    ttl = positive(config.deduplication?.ttlMs, 60000),
    cacheCapacity = positive(config.deduplication?.capacity, 1000);
  if (
    attempts > 10 ||
    concurrency > 100 ||
    capacity > 100000 ||
    cacheCapacity > 100000
  )
    throw new Error("Configuration exceeds safety bounds");
  positive(config.rateLimit?.minIntervalMs, 0, true);
  for (const p of providers) positive(p.minIntervalMs, 0, true);
  const secrets = [
    config.providers?.telegram?.botToken,
    config.providers?.discord?.webhookUrl,
  ].filter((v): v is string => !!v);
  const clean = (v: unknown) => sanitise(v, config.redactionKeys, secrets);
  const emit = (
    name: "onSuccess" | "onError" | "onRetry" | "onRateLimit" | "onDropped",
    value: Diagnostic | DeliveryResult,
  ) => {
    try {
      const fn = config[name] as
        ((v: Diagnostic | DeliveryResult) => void) | undefined;
      const returned = fn?.(value);
      Promise.resolve(returned).catch(() => {});
    } catch {
      /* Diagnostics cannot interrupt delivery. */
    }
    if (name === "onError")
      try {
        Promise.resolve(config.logging?.logger.warn(value as Diagnostic)).catch(
          () => {},
        );
      } catch {
        /* Silent by default. */
      }
  };
  const cache = new Map<string, number>(),
    next = new Map<string, number>();
  let active = 0,
    closed = false;
  const pending: Array<{
    run: () => Promise<DeliveryResult>;
    resolve: (r: DeliveryResult) => void;
    reject: (e: unknown) => void;
  }> = [];
  const waiters: Array<() => void> = [];
  const pump = () => {
    while (active < concurrency && pending.length) {
      const job = pending.shift()!;
      active++;
      void job
        .run()
        .then(job.resolve, job.reject)
        .finally(() => {
          active--;
          pump();
          if (!active && !pending.length) waiters.splice(0).forEach((f) => f());
        });
    }
  };
  async function deliver(
    provider: Provider,
    message: Message,
    event: NotificationEvent,
    signal: AbortSignal,
  ): Promise<ProviderResult> {
    let count = 0;
    try {
      for (; count < attempts;) {
        const now = Date.now(),
          slot = Math.max(now, next.get(provider.name) ?? 0);
        next.set(
          provider.name,
          slot +
            Math.max(
              provider.minIntervalMs ?? 0,
              config.rateLimit?.minIntervalMs ?? 0,
            ),
        );
        if (slot > now) await sleep(slot - now, signal);
        count++;
        const controller = new AbortController();
        const abort = () => controller.abort();
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) controller.abort();
        const timer = setTimeout(abort, timeout);
        try {
          await Promise.race([
            provider.send(message, { signal: controller.signal, event }),
            new Promise<never>((_, reject) => {
              if (controller.signal.aborted)
                reject(new ProviderError("TIMEOUT", true));
              else
                controller.signal.addEventListener(
                  "abort",
                  () => reject(new ProviderError("TIMEOUT", true)),
                  { once: true },
                );
            }),
          ]);
          return { provider: provider.name, success: true, attempts: count };
        } catch (error) {
          const e =
            error instanceof ProviderError
              ? error
              : new ProviderError("PROVIDER_ERROR");
          if (!e.retryable || count >= attempts || signal.aborted)
            return {
              provider: provider.name,
              success: false,
              attempts: count,
              error: safeError(e.code),
            };
          const diagnostic = {
            code: e.code,
            eventId: event.id,
            provider: provider.name,
            attempt: count,
          };
          emit("onRetry", diagnostic);
          if (e.code === "RATE_LIMITED") {
            emit("onRateLimit", diagnostic);
            next.set(
              provider.name,
              Math.max(
                next.get(provider.name) ?? 0,
                Date.now() + e.retryAfterMs,
              ),
            );
          }
          await sleep(
            Math.max(
              e.retryAfterMs,
              Math.min(maxDelay, base * 2 ** (count - 1)) *
                (0.5 + Math.random() * 0.5),
            ),
            signal,
          );
        } finally {
          clearTimeout(timer);
          signal.removeEventListener("abort", abort);
        }
      }
    } catch {
      /* Deadline or cancellation. */
    }
    return {
      provider: provider.name,
      success: false,
      attempts: count,
      error: safeError(signal.aborted ? "CANCELLED" : "PROVIDER_ERROR"),
    };
  }
  function enqueue(
    type: string,
    input: Record<string, unknown>,
    options: DeliveryOptions = {},
  ): Promise<DeliveryResult> {
    const id = randomUUID();
    const failed = (code: string): DeliveryResult => ({
      eventId: id,
      status: "failed",
      results: [],
      error: safeError(code),
    });
    const finish = (r: DeliveryResult) => {
      if (r.status === "failed" || r.status === "partial") {
        emit("onError", {
          code: r.error?.code ?? "DELIVERY_FAILED",
          eventId: id,
        });
        if (config.strict) throw new DeliveryError(r);
      } else if (r.status === "delivered") emit("onSuccess", r);
      return r;
    };
    if (closed || pending.length >= capacity) {
      emit("onDropped", {
        code: closed ? "CLOSED" : "QUEUE_FULL",
        eventId: id,
      });
      return Promise.resolve(failed(closed ? "CLOSED" : "QUEUE_FULL")).then(
        finish,
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadline);
    const abort = () => controller.abort();
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) controller.abort();
    let data: Record<string, unknown>;
    try {
      if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        typeof type !== "string" ||
        !type ||
        type.length > 100
      )
        throw 0;
      if (Object.hasOwn(definitions, type)) validate(type, input);
      const def = Object.hasOwn(definitions, type)
        ? definitions[type as EventType]
        : undefined;
      data = Object.fromEntries(
        Object.entries(input).filter(([k]) => !def || def[2].includes(k)),
      );
      data = clean(data) as Record<string, unknown>;
    } catch {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      return Promise.resolve(failed("INVALID_EVENT")).then(finish);
    }
    const task = async (): Promise<DeliveryResult> => {
      try {
        if (controller.signal.aborted) return failed("CANCELLED");
        if (config.events?.[type] === false)
          return { eventId: id, status: "skipped", results: [] };
        if (
          (type === "signup" || type === "accountDeleted") &&
          data.totalUsers === undefined &&
          config.getTotalUsers
        )
          try {
            const count = await Promise.race([
              config.getTotalUsers(),
              new Promise<never>((_, reject) =>
                controller.signal.addEventListener(
                  "abort",
                  () => reject(new Error("Deadline")),
                  { once: true },
                ),
              ),
            ]);
            validate(type, { totalUsers: count });
            data.totalUsers = count;
          } catch {
            emit("onError", { code: "USER_COUNT_FAILED", eventId: id });
          }
        if (config.sanitise)
          data = clean(config.sanitise(data)) as Record<string, unknown>;
        if (config.anonymous) delete data.username;
        const event: NotificationEvent = {
          id,
          type,
          project: String(clean(config.project)),
          data,
          timestamp: new Date().toISOString(),
          environment: config.environment,
          severity: (data.severity ?? "info") as NotificationEvent["severity"],
        };
        const filters = config.filters;
        if (
          (filters?.severities &&
            !filters.severities.includes(event.severity)) ||
          (filters?.environments &&
            !filters.environments.includes(event.environment ?? "")) ||
          (filters?.predicate && !filters.predicate(event))
        )
          return { eventId: id, status: "skipped", results: [] };
        const selected = providers.filter(
          (p) => !options.providers || options.providers.includes(p.name),
        );
        if (!selected.length)
          return { eventId: id, status: "skipped", results: [] };
        const key = options.deduplicationKey;
        const now = Date.now();
        for (const [k, expires] of cache) if (expires <= now) cache.delete(k);
        if (key) {
          if (typeof key !== "string" || key.length > 200) throw 0;
          if (cache.has(key))
            return { eventId: id, status: "skipped", results: [] };
          if (cache.size >= cacheCapacity)
            cache.delete(cache.keys().next().value!);
          cache.set(key, now + positive(options.cooldownMs, ttl, true));
        }
        let message =
          config.templates?.[type]?.(event) ??
          defaultMessage(event, config.formatting?.showEmojis !== false);
        if (config.formatting?.showTimestamp)
          message.fields.Timestamp = new Intl.DateTimeFormat("en-GB", {
            dateStyle: "medium",
            timeStyle: "long",
            timeZone: config.formatting.timezone ?? "UTC",
          }).format(new Date(event.timestamp));
        if (config.formatting?.showEnvironment && event.environment)
          message.fields.Environment = event.environment;
        message = clean(message) as Message;
        if (
          typeof message.title !== "string" ||
          !message.fields ||
          typeof message.fields !== "object"
        )
          throw 0;
        const results = await Promise.all(
          selected.map((p) => deliver(p, message, event, controller.signal)),
        );
        const successes = results.filter((r) => r.success).length;
        return {
          eventId: id,
          status:
            successes === results.length
              ? "delivered"
              : successes
                ? "partial"
                : "failed",
          results,
        };
      } catch {
        return failed("PROCESSING_FAILED");
      }
    };
    return new Promise<DeliveryResult>((resolve, reject) => {
      pending.push({ run: async () => finish(await task()), resolve, reject });
      pump();
    }).finally(() => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
    });
  }
  const flush = () =>
    active || pending.length
      ? new Promise<void>((resolve) => waiters.push(resolve))
      : Promise.resolve();
  const api = {
    track: enqueue,
    test: () =>
      enqueue("custom", {
        title: "DevNotify connection test",
        emoji: "✅",
        fields: { Message: "Your application notifications are ready." },
      }),
    flush,
    close: async () => {
      closed = true;
      await flush();
    },
    background: {
      track: (
        type: string,
        data: Record<string, unknown>,
        options?: DeliveryOptions,
      ) => {
        void enqueue(type, data, options).catch(() => {});
      },
    },
  } as Notifier;
  for (const type of Object.keys(definitions) as EventType[]) {
    Object.assign(api, {
      [type]: (data: Record<string, unknown>, options?: DeliveryOptions) =>
        enqueue(type, data, options),
    });
    Object.assign(api.background, {
      [type]: (data: Record<string, unknown>, options?: DeliveryOptions) => {
        void enqueue(type, data, options).catch(() => {});
      },
    });
  }
  return api;
}
