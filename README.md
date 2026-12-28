# AMC MCQ Telegram bot

## Deploy (free)
1. In Telegram, open @BotFather, send /newbot, copy the token.
2. Get a Gemini API key at https://aistudio.google.com/apikey
3. Put this folder in a GitHub repository, then import it at https://vercel.com/new (or run `npx vercel --prod` inside the folder).
4. In Vercel > Settings > Environment Variables add:
   - TELEGRAM_BOT_TOKEN
   - GEMINI_API_KEY
   - WEBHOOK_SECRET (a long random string: letters and numbers only)
   - GEMINI_MODEL (optional, default gemini-3.8-flash)
5. Redeploy.
6. Open once: https://YOUR-PROJECT.vercel.app/api/setup?key=YOUR_WEBHOOK_SECRET
7. Send /start to your bot.

Use the production URL, and keep Deployment Protection off for it, or Telegram cannot reach the bot.
Anyone who finds the bot can use your Gemini quota.
Questions are AI-generated: verify doubtful answers against Australian guidelines.
