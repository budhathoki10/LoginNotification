# DevNotify

Direct notifications from a Node.js 22+ backend to Telegram and Discord using developer-owned credentials. Zero runtime dependencies. No DevNotify server, database, account, telemetry or subscription.

Free within supported provider limits. No additional DevNotify infrastructure or subscription required.

Prepared for manual publication. See RELEASE-REPORT.md in the source repository for verification details. Do not assume the npm name is reserved.

```mermaid
flowchart LR
 A[Your backend] --> B[Validate and sanitise]
 B --> C[Format and filter]
 C --> D[Bounded queue, rate limiting and retries]
 D --> E[Telegram]
 D --> F[Discord]
```

## Install

Once published: `npm install @kushal_b/devnotify`, `pnpm add @kushal_b/devnotify`, `yarn add @kushal_b/devnotify` or `bun add @kushal_b/devnotify`.

For this checkout, run `npm ci`, `npm run check`, then `npm pack`. Install the resulting tarball into your backend.

```ts
import { createNotifier } from "@kushal_b/devnotify";
const notify = createNotifier({
  project: "MotionArcade",
  providers: {
    telegram: {
      botToken: process.env.TELEGRAM_BOT_TOKEN!,
      chatId: process.env.TELEGRAM_CHAT_ID!,
    },
    // Optional second destination:
    // discord: { webhookUrl: process.env.DISCORD_WEBHOOK_URL! },
  },
});
await notify.signup({ username: "Alex", totalUsers: 120 });
await notify.login({ username: "Alex" });
await notify.custom({
  title: "AI generation",
  emoji: "🤖",
  fields: { Generations: 5 },
});
await notify.close();
```

Default registration output:

```text
🎉 New registration

Project: MotionArcade
Username: Alex
Total users: 120
```

## Integration

Trigger events after successful business operations and committed transactions. DevNotify never connects to a database or automatically detects registrations, historical users or authentication events. Authentication, request validation, password hashing and transaction handling belong to your application.

```ts
const user = await registerUser(validatedInput);
const totalUsers = await prisma.user.count();
notify.background.signup({ username: user.name, totalUsers });
```

For Mongoose use `await User.countDocuments()`. For PostgreSQL use `Number((await db.query('SELECT COUNT(*) FROM users')).rows[0].count)`.
You can configure `getTotalUsers: async () => prisma.user.count()` instead. Explicit counts take priority. Only signup/accountDeleted call it. A failed callback emits `USER_COUNT_FAILED` and sends without a count.

Await delivery in serverless handlers or use the host's supported background mechanism. Fire-and-forget work may stop after the response. Next.js users must keep the notifier in a server-only module and call it from route handlers or server actions. Never import credentials into browser bundles.

## API

All event methods take `(data, options?)` and return `Promise<DeliveryResult>`. Methods are `signup`, `login`, `logout`, `accountDeleted`, `payment`, `subscription`, `paymentFailed`, `subscriptionCancelled`, `error`, `deployment`, `feedback`, `milestone`, `custom`. `track(type, data, options?)` supports application event names. Exported TypeScript types describe each payload.

`test()` explicitly sends a connection test. Importing or constructing a notifier does not send anything.

`background` exposes each event method and `track`, returning void. Failures are captured. `flush()` waits for queued work. `close()` rejects new work and drains existing work. No process handlers are installed. Call `close()` from your application's own shutdown handler.

Results have an eventId, status (`delivered`, `partial`, `failed`, `skipped`) and per-provider results with success, attempts and a sanitised error. Delivery is non-throwing by default. `strict: true` throws `DeliveryError` with its result. Invalid configuration throws synchronously.

## Configuration

| Option                 | Default / behavior                                         |
| ---------------------- | ---------------------------------------------------------- |
| project                | Required, 1–200 characters                                 |
| environment            | Optional label                                             |
| anonymous              | Removes the username field                                 |
| providers.telegram     | botToken, chatId; numeric IDs or public @channel names     |
| providers.discord      | webhookUrl, optional username, mode: embed or text         |
| providers.custom       | Array of Provider implementations                          |
| timeoutMs / deadlineMs | 5000 per attempt / 30000 including queue wait              |
| retry                  | maxAttempts: 3, baseDelayMs: 250, maxDelayMs: 5000         |
| queue                  | concurrency: 4 events, capacity: 100 waiting events        |
| rateLimit              | Optional minIntervalMs; cannot reduce built-in intervals   |
| deduplication          | ttlMs: 60000, capacity: 1000                               |
| events                 | Map of event names to enabled booleans                     |
| filters                | severities, environments, synchronous predicate            |
| formatting             | showTimestamp, showEnvironment, showEmojis, timezone       |
| templates              | Event name to synchronous message formatter                |
| redactionKeys          | Additional sensitive key names                             |
| sanitise               | Synchronous user sanitiser; output is redacted again       |
| logging                | level and logger.warn; diagnostics contain safe codes only |
| callbacks              | onSuccess, onError, onRetry, onRateLimit, onDropped        |

Per-event options: `providers`, `deduplicationKey`, `cooldownMs`, `signal`. Deduplication is opt-in through a key and suppresses repeated attempts even if the first delivery fails. Cache entries expire and capacity is bounded. Filters run before deduplication.

```ts
await notify.error(
  { message: "Database unavailable", severity: "critical" },
  {
    deduplicationKey: "database-unavailable",
    cooldownMs: 60000,
  },
);
```

Templates return `{ title, fields, description? }`; the SDK sanitises the result before rendering. Template callbacks receive a normalised NotificationEvent. Formatting options can append timestamp and environment fields.

## Custom providers

```ts
import type { Provider } from "@kushal_b/devnotify";
const provider: Provider = {
  name: "internal",
  minIntervalMs: 1000,
  async send(message, { signal, event }) {
    // Deliver to your chosen service. Respect signal cancellation.
    // Throw ProviderError(code, true, retryAfterMs) for temporary failures.
    console.log(event.id, message.title, signal.aborted);
  },
};
```

Register with `providers: { custom: [provider] }`. Custom provider code is trusted application code and controls its own network behavior. Built-ins use native fetch, HTTPS and reject redirects.

## Reliability and limits

Retries apply to network errors, timeouts, HTTP 429 and 5xx. Authentication and invalid request errors are permanent. Backoff includes jitter and respects retry-after data. Telegram is conservatively spaced at 3100 ms per instance destination (including groups); Discord at 500 ms with 429 cooldown feedback. External limits can change. Rate state and deduplication are local to one notifier in one process, not coordinated across instances or SDK copies.

Provider failures are isolated. Event concurrency bounds simultaneous dispatch; HTTP concurrency is at most event concurrency times configured providers. Deadlines cancel delivery, including queue waits and retries. Custom providers must obey cancellation; arbitrary callbacks cannot be forcibly stopped. Pending notifications are lost on process termination. Network retries can duplicate a message. There is no exactly-once or guaranteed delivery.

Messages are truncated to provider limits rather than split. Telegram sends escaped HTML; Discord disables mentions and inserts a zero-width character after @. Provider response bodies never appear in results or diagnostics.

## Security and privacy

Supply only necessary fields. Built-in events use field allowlists. Recursive redaction recognises password, secret, token, authorization, cookie, API key, private key, database URL, card number and CVV variations. Circular objects, accessors, depth, field count and strings are bounded. Redaction cannot identify every secret embedded in arbitrary prose. Never pass full requests or database records. Anonymous mode removes the top-level username, not identifiers intentionally added elsewhere.

Credentials stay server-side. No dotenv or telemetry is installed. Telegram and Discord process sent information under their own policies; notifications are not claimed to be end-to-end encrypted. Do not include passwords, sessions, payment card information or private keys. Revoke compromised credentials immediately.

## Troubleshooting and FAQ

`AUTHENTICATION`: replace the provider credential. `FORBIDDEN`: start the Telegram bot or check permissions. `INVALID_REQUEST`: verify chat ID and message configuration. `NOT_FOUND`: replace a deleted Discord webhook. `RATE_LIMITED`: reduce traffic and allow retry-after delays. `QUEUE_FULL`: reduce event volume, filter noisy events or tune bounded capacity. `CANCELLED`: increase the deadline or check cancellation.

Does installation discover users? No. Your application supplies events and counts.
Does it require a hosted service? Only the configured external notification provider.
Can I send from the browser? No, provider credentials would be exposed.
Does it guarantee delivery? No. Use a durable outbox in your application when needed.

See [Telegram setup](docs/telegram.md), [Discord setup](docs/discord.md), [contributing](CONTRIBUTING.md) and [security reporting](SECURITY.md). MIT licensed.
