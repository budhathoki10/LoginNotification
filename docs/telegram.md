# Telegram setup

1. Install Telegram and open the official verified @BotFather.
2. Use /newbot and follow its prompts. Store the returned token privately.
3. Open your new bot and press Start or send /start.
4. From a trusted local script, call the official `https://api.telegram.org/bot<TOKEN>/getUpdates` endpoint. Read `result[].message.chat.id`. Do not paste a token-bearing URL into public logs, screenshots or issue reports.
5. Store TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in your server environment.
6. Initialise createNotifier and explicitly call `await notify.test()`.

For a private group, add the bot, send a command mentioning it and inspect getUpdates for the group's negative chat ID. Allow the bot to send messages. Group IDs can change when migrated to supergroups; update configuration if that happens. For a channel, add the bot as an administrator with posting permission. Use the public @channel username or the channel's numeric ID obtained from an update. Private channels require the numeric ID.

A bot cannot initiate a private conversation before the user starts it. Incorrect tokens return authentication errors; incorrect chat IDs return invalid request errors; blocked bots or missing permissions return forbidden errors. Rate limiting can return retry_after in seconds. Avoid running getUpdates while another consumer or webhook owns updates; consult the Bot API before changing webhook settings.

Official references: https://core.telegram.org/bots/api#sendmessage and https://core.telegram.org/bots/faq#my-bot-is-hitting-limits-how-do-i-avoid-this
