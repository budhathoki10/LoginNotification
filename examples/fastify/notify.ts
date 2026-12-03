import { createNotifier } from "@kushal_b/devnotify";
export const notify = createNotifier({
  project: "Example",
  providers: {
    telegram: {
      botToken: process.env.TELEGRAM_BOT_TOKEN!,
      chatId: process.env.TELEGRAM_CHAT_ID!,
    },
  },
});
