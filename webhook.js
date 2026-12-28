import { waitUntil } from '@vercel/functions';
import { handle } from '../lib/bot.js';

export default function handler(req, res) {
  const secret = process.env.WEBHOOK_SECRET;
  if (req.method !== 'POST' || !secret || req.headers['x-telegram-bot-api-secret-token'] !== secret)
    return res.status(401).end();
  // Reply to Telegram at once (so it does not retry), then keep working.
  waitUntil(handle(req.body).catch(console.error));
  res.status(200).end();
}
