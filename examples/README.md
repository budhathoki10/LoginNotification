# Examples

Run the plain JavaScript example with Node 22 after installing the local package in your application and setting TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID. The library does not load .env files. `node --env-file=.env examples/node.mjs` uses Node's environment loader. This sends a real connection test.

For all integrations below, define a server-side notifier as in the README and use the installed framework version's normal project setup. These snippets show the notification boundary, not a complete authentication system.

## Express

```ts
app.post("/register", async (req, res, next) => {
  try {
    const user = await registerUser(req.body);
    notify.background.signup({ username: user.name });
    res.status(201).json({ userId: user.id });
  } catch (error) {
    next(error);
  }
});
```

## Next.js app route

```ts
// app/api/register/route.ts
import "server-only";
import { notify } from "@/lib/notify";
import { registerUser } from "@/lib/users";
export async function POST(request: Request) {
  const user = await registerUser(await request.json());
  await notify.signup({ username: user.name });
  return Response.json({ userId: user.id }, { status: 201 });
}
```

## Fastify

```ts
app.post("/register", async (request, reply) => {
  const user = await registerUser(request.body);
  notify.background.signup({ username: user.name });
  return reply.code(201).send({ userId: user.id });
});
app.addHook("onClose", async () => notify.close());
```

## NestJS

```ts
@Injectable()
export class NotificationsService implements OnModuleDestroy {
  readonly notify = createNotifier(config);
  async onModuleDestroy() {
    await this.notify.close();
  }
}
// Inject the service into your registration service, then after commit:
await this.notifications.notify.signup({ username: user.name });
```

## Database callbacks

```ts
// Prisma
getTotalUsers: async () => prisma.user.count();
// Mongoose
getTotalUsers: async () => User.countDocuments();
```

Validate requests, hash passwords and commit database changes in registerUser before returning. Await delivery on serverless hosts. Provider credentials must never reach client components. Framework and database dependencies belong to the host application.

## Running the projects

From the repository root run `npm ci && npm run build`. Each framework directory has its own package.json and installs the library using `file:../..`.

Inside express, fastify or nestjs run `npm install`, export Telegram credentials, then `npm start`. POST JSON `{ "username": "Alex" }` to `http://localhost:3000/events/signup`. These are demo event endpoints, not authentication implementations. Do not deploy them publicly without authentication and request validation.

Inside nextjs run `npm install && npm run dev`, then POST to `/api/events/signup`. Keep credentials in the server environment. Use `npm run build` to check production compilation.

Inside prisma run `npm install && npm run setup`, export Telegram credentials and `npm start`. This writes one demo user into a local SQLite database and sends a notification after the insert succeeds. Inside mongoose run `npm install`, set MONGODB_URI pointing to a disposable test database, export Telegram credentials and `npm start`. It writes one demo user. Do not run database examples against production data.

TypeScript is used by the framework examples. node.mjs demonstrates JavaScript. No example credentials are bundled. Database examples require manual runtime verification against your own database and provider credentials.
