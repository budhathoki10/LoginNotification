import { expect, it, vi, afterEach } from "vitest";
import {
  createNotifier,
  ProviderError,
  telegramProvider,
} from "../src/index.js";
import { sanitise } from "../src/security.js";
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("honors provider cooldown and retry diagnostics", async () => {
  vi.useFakeTimers();
  const send = vi
    .fn()
    .mockRejectedValueOnce(new ProviderError("RATE_LIMITED", true, 2000))
    .mockResolvedValue(undefined);
  const retry = vi.fn(),
    rate = vi.fn();
  const n = createNotifier({
    project: "Test",
    providers: { custom: [{ name: "p", send, minIntervalMs: 100 }] },
    onRetry: retry,
    onRateLimit: rate,
  });
  const promise = n.signup({});
  await vi.advanceTimersByTimeAsync(1999);
  expect(send).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(101);
  expect((await promise).status).toBe("delivered");
  expect(rate).toHaveBeenCalledOnce();
  expect(retry).toHaveBeenCalledOnce();
});
it("waits for rate slots and cancels deadline", async () => {
  vi.useFakeTimers();
  const send = vi.fn(async () => {});
  const n = createNotifier({
    project: "Test",
    deadlineMs: 50,
    providers: { custom: [{ name: "p", send, minIntervalMs: 100 }] },
  });
  await n.signup({});
  const second = n.signup({});
  await vi.advanceTimersByTimeAsync(60);
  expect((await second).status).toBe("failed");
  expect(send).toHaveBeenCalledOnce();
});
it("handles full cache eviction, expiry, custom metadata and template errors", async () => {
  vi.useFakeTimers();
  const n = createNotifier({
    project: "Test",
    providers: { custom: [{ name: "p", send: async () => {} }] },
    deduplication: { capacity: 1, ttlMs: 10 },
    templates: {
      error: () => {
        throw Error("secret");
      },
    },
  });
  await n.track(
    "order.created",
    { nested: { password: "a" }, items: [1, 2] },
    { deduplicationKey: "a" },
  );
  await n.login({}, { deduplicationKey: "b" });
  expect((await n.login({}, { deduplicationKey: "a" })).status).toBe(
    "delivered",
  );
  await vi.advanceTimersByTimeAsync(11);
  expect((await n.login({}, { deduplicationKey: "a" })).status).toBe(
    "delivered",
  );
  expect((await n.error({ message: "x" })).status).toBe("failed");
  expect(
    (await n.signup({}, { deduplicationKey: "x".repeat(201) })).status,
  ).toBe("failed");
});
it("sanitises custom transforms and safely invokes observers", async () => {
  const success = vi.fn();
  const n = createNotifier({
    project: "Test",
    providers: {
      custom: [
        {
          name: "p",
          send: async (m) => {
            expect(JSON.stringify(m)).not.toContain("hidden");
          },
        },
      ],
    },
    sanitise: (data) => ({ ...data, password: "hidden" }),
    onSuccess: success,
    formatting: { showEmojis: false },
  });
  n.background.track("order.created", { amount: 1 });
  n.background.login({});
  await n.flush();
  expect(success).toHaveBeenCalledTimes(2);
});
it("validates provider configuration and event shapes", async () => {
  expect(() => telegramProvider({ botToken: "bad", chatId: 1 })).toThrow();
  expect(() =>
    telegramProvider({
      botToken: "123:abcdefghijklmnopqrstuvwxyz",
      chatId: "bad",
    }),
  ).toThrow();
  const n = createNotifier({
    project: "t",
    providers: { custom: [{ name: "p", send: async () => {} }] },
  });
  for (const [type, data] of [
    ["deployment", { version: "1", environment: "prod", status: "bad" }],
    ["custom", { title: "x", fields: [] }],
    ["login", { username: 1 }],
  ] as const)
    expect((await n.track(type, data)).status).toBe("failed");
});
it("bounded redaction handles custom keys, non-JSON values and deep nesting", () => {
  expect(
    JSON.stringify(
      sanitise({ custom: "hidden", f: () => {}, nil: null, flag: true, n: 3 }, [
        "custom",
      ]),
    ),
  ).not.toContain("hidden");
  let obj: unknown = {};
  for (let i = 0; i < 20; i++) obj = { obj };
  expect(JSON.stringify(sanitise(obj))).toContain("Truncated");
  expect(
    JSON.stringify(
      sanitise({ message: "postgres://u:p@host/db eyJabc.def.ghi" }, [], []),
    ),
  ).not.toContain("u:p");
});
it("normalises Telegram retry-after and accepts empty provider response safely", async () => {
  vi.useFakeTimers();
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      new Response('{"parameters":{"retry_after":1}}', {
        status: 429,
        headers: { "retry-after": "1" },
      }),
    )
    .mockResolvedValueOnce(new Response('{"ok":true}'));
  vi.stubGlobal("fetch", fetch);
  const n = createNotifier({
    project: "Test",
    providers: {
      telegram: { botToken: "123:abcdefghijklmnopqrstuvwxyz", chatId: 1 },
    },
  });
  const p = n.test();
  await vi.advanceTimersByTimeAsync(3200);
  expect((await p).status).toBe("delivered");
  expect(fetch).toHaveBeenCalledTimes(2);
});
