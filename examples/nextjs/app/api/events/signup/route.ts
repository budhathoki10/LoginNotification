import "server-only";
import { createNotifier } from "@kushal_b/devnotify";
export async function POST(request: Request) {
  const notify = createNotifier({
    project: "Example",
    providers: {
      telegram: {
        botToken: process.env.TELEGRAM_BOT_TOKEN!,
        chatId: process.env.TELEGRAM_CHAT_ID!,
      },
    },
  });
  try {
    const body = await request.json();
    return Response.json(
      await notify.signup({
        username: typeof body.username === "string" ? body.username : undefined,
      }),
    );
  } finally {
    await notify.close();
  }
}
