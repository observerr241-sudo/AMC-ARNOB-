import { tg } from '../lib/bot.js';

export default async function handler(req, res) {
  const secret = process.env.WEBHOOK_SECRET;
  if (!secret || req.query.key !== secret) return res.status(401).send('Wrong key');
  res.json(await tg('setWebhook', {
    url: `https://${req.headers.host}/api/webhook`,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query'],
  }));
}
