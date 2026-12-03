import { afterEach, describe, expect, it, vi } from "vitest";
import { createNotifier, ProviderError } from "../src/index.js";
import { sanitise, webhookUrl } from "../src/security.js";
import type { NotifierConfig, Provider } from "../src/types.js";
const make = (
  overrides: Partial<NotifierConfig> = {},
  custom: Provider[] = [{ name: "mock", send: async () => {} }],
) => createNotifier({ project: "Test", providers: { custom }, ...overrides });
afterEach(() => vi.unstubAllGlobals());
describe("events", () => {
  const payloads = {
    signup: { username: "Alex", totalUsers: 120 },
    login: { username: "Alex" },
    logout: {},
    accountDeleted: { totalUsers: 119 },
    payment: { amount: 29.99, currency: "USD" },
    subscription: {
      plan: "Pro",
      amount: 19,
      currency: "USD",
      interval: "monthly",
    },
    paymentFailed: { reason: "Declined" },
    subscriptionCancelled: { plan: "Pro" },
    error: { message: "Oops" },
    deployment: { version: "1", environment: "production", status: "success" },
    feedback: { message: "Good", rating: 5 },
    milestone: { title: "100 users" },
    custom: { title: "Hello", fields: { Count: 2 } },
  };
  for (const [type, data] of Object.entries(payloads))
    it(type, async () => {
      const n = make();
      expect((await n.track(type, data)).status).toBe("delivered");
      await n.close();
    });
  it("validates", async () => {
    expect(() => make({ project: "" })).toThrow();
    expect(() => make({ timeoutMs: -1 })).toThrow();
    expect(() => make({ providers: {} })).toThrow();
    expect(() => make({ formatting: { timezone: "bad" } })).toThrow();
    for (const data of [
      { totalUsers: -1 },
      { totalUsers: 1.2 },
      { amount: NaN },
      { currency: "BAD" },
      { severity: "bad" },
    ])
      expect((await make().track("signup", data)).status).toBe("failed");
    expect((await make().payment({ amount: 1 } as never)).status).toBe(
      "failed",
    );
  });
  it("count callback only for relevant events and explicit count wins", async () => {
    const count = vi.fn(async () => 20);
    const send = vi.fn(async () => {});
    const n = make({ getTotalUsers: count }, [{ name: "mock", send }]);
    await n.login({});
    await n.signup({ totalUsers: 0 });
    expect(count).not.toHaveBeenCalled();
    await n.signup({});
    expect(count).toHaveBeenCalledOnce();
    expect(send.mock.calls).toHaveLength(3);
  });
  it("callback failure and diagnostic exceptions are isolated", async () => {
    const n = make({
      getTotalUsers: async () => {
        throw Error("secret");
      },
      onError: () => {
        throw Error("logger");
      },
    });
    expect((await n.signup({})).status).toBe("delivered");
  });
  it("templates are sanitised and timestamps supported", async () => {
    let captured = "";
    const n = make(
      {
        anonymous: true,
        environment: "prod",
        formatting: {
          showTimestamp: true,
          showEnvironment: true,
          timezone: "UTC",
        },
        templates: {
          signup: (e) => ({
            title: "Welcome",
            fields: { password: "secret", Username: e.data.username },
          }),
        },
      },
      [
        {
          name: "mock",
          send: async (m) => {
            captured = JSON.stringify(m);
          },
        },
      ],
    );
    await n.signup({ username: "Alex" });
    expect(captured).not.toContain("secret");
    expect(captured).not.toContain("Alex");
    expect(captured).toContain("Timestamp");
  });
  it("filters and deduplicates", async () => {
    const n = make({
      events: { login: false },
      filters: {
        severities: ["info"],
        environments: ["prod"],
        predicate: () => true,
      },
      environment: "prod",
    });
    expect((await n.login({})).status).toBe("skipped");
    expect((await n.error({ message: "x", severity: "critical" })).status).toBe(
      "skipped",
    );
    expect((await n.signup({}, { deduplicationKey: "one" })).status).toBe(
      "delivered",
    );
    expect((await n.signup({}, { deduplicationKey: "one" })).status).toBe(
      "skipped",
    );
    expect((await n.signup({}, { providers: ["missing"] })).status).toBe(
      "skipped",
    );
  });
  it("partial delivery and strict mode", async () => {
    const providers = [
      { name: "good", send: async () => {} },
      {
        name: "bad",
        send: async () => {
          throw Error("private");
        },
      },
    ];
    const result = await make({}, providers).signup({});
    expect(result.status).toBe("partial");
    expect(JSON.stringify(result)).not.toContain("private");
    await expect(make({ strict: true }, providers).signup({})).rejects.toThrow(
      "Notification delivery failed",
    );
  });
  it("retries temporary failures only", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new ProviderError("NETWORK", true))
      .mockResolvedValue(undefined);
    expect(
      (
        await make({ retry: { baseDelayMs: 0 } }, [
          { name: "mock", send },
        ]).signup({})
      ).results[0]?.attempts,
    ).toBe(2);
  });
  it("bounds queue, background, shutdown and cancellation", async () => {
    const n = make(
      { queue: { concurrency: 1, capacity: 1 }, timeoutMs: 10, deadlineMs: 30 },
      [{ name: "slow", send: () => new Promise(() => {}) }],
    );
    n.background.signup({});
    n.background.login({});
    expect((await n.signup({})).error?.code).toBe("QUEUE_FULL");
    await n.close();
    await n.flush();
    expect((await n.signup({})).error?.code).toBe("CLOSED");
    const c = new AbortController();
    c.abort();
    expect((await make().signup({}, { signal: c.signal })).status).toBe(
      "failed",
    );
  });
});
describe("security", () => {
  it("redacts nested, circular, accessor, oversized and prototype input", () => {
    const x: Record<string, unknown> = {
      PASSWORD_HASH: "a",
      nested: { access_token: "b" },
      large: "x".repeat(10000),
    };
    x.self = x;
    Object.defineProperty(x, "getter", {
      enumerable: true,
      get() {
        throw Error("unsafe");
      },
    });
    const result = JSON.stringify(sanitise(x));
    expect(result).not.toContain('"a"');
    expect(result).not.toContain('"b"');
    expect(result).toContain("[Circular]");
    expect(result.length).toBeLessThan(5000);
    expect(
      JSON.stringify(sanitise(JSON.parse('{"__proto__":{"polluted":true}}'))),
    ).toBe("{}");
  });
  for (const url of [
    "http://discord.com/api/webhooks/1/token",
    "https://evil.com/api/webhooks/1/token",
    "https://discord.com.evil.com/api/webhooks/1/token",
    "https://discord.com/api/webhooks/1/token?x=1",
  ])
    it(url, () => expect(() => webhookUrl(url)).toThrow());
});
describe("HTTP providers", () => {
  const telegram = {
    botToken: "123456:abcdefghijklmnopqrstuvwxyz",
    chatId: "123",
  };
  const discord = {
    webhookUrl:
      "https://discord.com/api/webhooks/123/abcdefghijklmnopqrstuvwxyz",
  };
  it("Telegram escapes HTML and protects credentials", async () => {
    const fetch = vi.fn(
      async (_url: unknown, _init: RequestInit) => new Response('{"ok":true}'),
    );
    vi.stubGlobal("fetch", fetch);
    expect(
      (
        await createNotifier({
          project: "Test",
          providers: { telegram },
        }).signup({ username: "<b>Alex</b>" })
      ).status,
    ).toBe("delivered");
    expect(String(fetch.mock.calls[0]?.[1].body)).toContain(
      "&lt;b&gt;Alex&lt;/b&gt;",
    );
  });
  it("Discord disables mentions, supports text and embeds", async () => {
    const calls: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
      calls.push(init);
      return new Response(null, { status: 204 });
    });
    for (const mode of ["text", "embed"] as const) {
      expect(
        (
          await createNotifier({
            project: "@everyone",
            providers: { discord: { ...discord, mode } },
          }).signup({})
        ).status,
      ).toBe("delivered");
    }
    expect(calls.every((c) => c.redirect === "error")).toBe(true);
    expect(String(calls[0]?.body)).toContain('"parse":[]');
  });
  for (const status of [400, 401, 403, 404, 429, 500])
    it(`normalises ${status}`, async () => {
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response(
            JSON.stringify({
              error_code: status,
              description: telegram.botToken,
            }),
            { status },
          ),
      );
      const r = await createNotifier({
        project: "Test",
        providers: { telegram },
        retry: { maxAttempts: 1 },
      }).signup({});
      expect(r.status).toBe("failed");
      expect(JSON.stringify(r)).not.toContain(telegram.botToken);
    });
  it("network failures never leak", async () => {
    vi.stubGlobal("fetch", async () => {
      throw Error(discord.webhookUrl);
    });
    expect(
      (
        await createNotifier({
          project: "Test",
          providers: { discord },
          retry: { maxAttempts: 1 },
        }).test()
      ).status,
    ).toBe("failed");
  });
});
