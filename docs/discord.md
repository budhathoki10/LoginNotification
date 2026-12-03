# Discord setup

1. Create or select your server and create a private notification channel.
2. Open channel settings, Integrations, Webhooks. Create a webhook.
3. Copy its URL into DISCORD_WEBHOOK_URL in your server environment.
4. Configure providers.discord.webhookUrl and call `await notify.test()`.

The URL is a credential. Never post it in source code, screenshots or support issues. Delete a compromised webhook in channel integrations and create a replacement; update the application environment. Ensure the channel permissions restrict who can read notifications. The built-in adapter accepts HTTPS discord.com webhook paths, without query strings. Forum thread configuration is not supported in this release.

Embeds are the default. Set mode: 'text' for normal messages and username to override the webhook display name. Mentions are disabled. Rate limits remain controlled by Discord.

Official references: https://docs.discord.com/developers/resources/webhook#execute-webhook and https://docs.discord.com/developers/topics/rate-limits
