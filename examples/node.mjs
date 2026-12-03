import { createNotifier } from "@kushal_b/devnotify";
const notify = createNotifier({
  project: process.env.PROJECT_NAME ?? "Example",
  providers: {
    telegram: {
      botToken: process.env.TELEGRAM_BOT_TOKEN,
      chatId: process.env.TELEGRAM_CHAT_ID,
    },
  },
});
console.log(await notify.test());
await notify.close();
