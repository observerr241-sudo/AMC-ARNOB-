import { gzipSync, gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const T = JSON.parse(readFileSync(new URL('./topics.json', import.meta.url)));
const BOT = process.env.TELEGRAM_BOT_TOKEN;
const MODELS = [process.env.GEMINI_MODEL || 'gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const L = 'ABCDE';

export async function tg(method, body) {
  const form = body instanceof FormData;
  const r = await fetch(`https://api.telegram.org/bot${BOT}/${method}`, {
    method: 'POST',
    headers: form ? undefined : { 'content-type': 'application/json' },
    body: form ? body : JSON.stringify(body),
  });
  return r.json();
}
const btn = (text, callback_data) => ({ text, callback_data });
const kb = (rows) => ({ inline_keyboard: rows });
const say = (chat_id, text, rows, extra = {}) =>
  tg('sendMessage', { chat_id, text: text.slice(0, 4096), reply_markup: rows && kb(rows), ...extra });
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const home = (chat) => say(chat, '🩺 AMC MCQ Practice\nChoose a topic:', [
  [btn('🎯 Mixed mock (AMC blueprint)', 'g:m:a')],
  ...T.map((s, i) => [btn(s.n, `s:${i}`)]),
]);

function prompt(si, gi, n) {
  let scope;
  if (si === 'm') {
    const names = shuffle(T.flatMap((s) => s.g.flatMap((g) => g.i.map((x) => `${s.n}: ${x}`))));
    scope = `A mixed mock paper. Follow the AMC blueprint: adult medicine 30%, adult surgery 20%, women's health, child health, mental health, population health and ethics 12.5% each. Draw ideas from: ${names.slice(0, n * 3).join('; ')}`;
  } else {
    const s = T[si];
    const items = gi === 'a' ? s.g.flatMap((g) => g.i) : s.g[gi].i;
    scope = `Specialty: ${s.n}${gi === 'a' ? '' : ` / ${s.g[gi].n}`}. Spread the questions across these: ${shuffle([...items]).join('; ')}`;
  }
  return `You are an experienced item writer for the Australian Medical Council (AMC) CAT MCQ examination.
Write exactly ${n} ORIGINAL single-best-answer questions. ${scope}
Style rules:
- Clinical vignette of 50-120 words: age, sex, setting (e.g. Australian general practice, rural ED), history, examination, relevant results with SI units.
- Lead-in such as "most likely diagnosis", "most appropriate next step", "most appropriate initial investigation" or "best management".
- Balance the three clinician tasks: data gathering, data interpretation, management.
- Exactly 5 plausible, homogeneous options; only one best answer. No "all/none of the above", no negative stems.
- Mostly moderate to hard reasoning, not simple recall. Vary patients and presentations.
- Follow current Australian practice (Therapeutic Guidelines, RACGP, RANZCOG, Australian Immunisation Handbook), Australian drug names and spelling.
- Check each answer for accuracy and safety; avoid points where guidance is uncertain.
Explanation (under 900 characters): why the answer is best, why each other option is wrong, then one "Key point". Refer to options by their wording, never by letter or position.`;
}

async function generate(si, gi, n) {
  const str = { type: 'STRING' };
  const schema = { type: 'ARRAY', items: { type: 'OBJECT',
    properties: { stem: str, options: { type: 'ARRAY', items: str }, answer: { type: 'INTEGER', description: '0-based index of the correct option' }, explanation: str },
    required: ['stem', 'options', 'answer', 'explanation'] } };
  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt(si, gi, n) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: schema },
  });
  const deadline = AbortSignal.timeout(270000);
  let error;
  for (const model of MODELS) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST', signal: deadline, body,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error?.message || r.status);
      const qs = JSON.parse(d.candidates[0].content.parts.map((p) => p.text || '').join(''))
        .filter((q) => q.options?.length === 5 && q.options[q.answer] !== undefined);
      if (!qs.length) throw new Error('No valid questions');
      return qs.slice(0, n).map((q) => {
        const o = shuffle(q.options.map((text, i) => ({ text: text.replace(/^[A-E][.)]\s*/, ''), ok: i === q.answer })));
        return { s: q.stem, o: o.map((x) => x.text), a: o.findIndex((x) => x.ok), e: q.explanation };
      });
    } catch (e) { error = e; console.error(model, e.message); }
  }
  throw error;
}

const qText = (S, i) => `Question ${i + 1}/${S.q.length} · ${S.t}\n\n${S.q[i].s}\n\n${S.q[i].o.map((o, k) => `${L[k]}. ${o}`).join('\n')}`;
const ask = (chat, S, i, score, fileMsg) =>
  say(chat, qText(S, i), [[...L].map((x, k) => btn(x, `a:${i}:${k}:${score}`))], { reply_parameters: { message_id: fileMsg } });

async function start(chat, si, gi, n) {
  await say(chat, `⏳ Writing ${n} questions. This can take 1–3 minutes…`);
  try {
    const t = si === 'm' ? 'Mixed mock' : gi === 'a' ? T[si].n : T[si].g[gi].n;
    const S = { t, id: [si, gi, n].join(':'), q: await generate(si, gi, n), start: Date.now() };
    const f = new FormData();
    f.append('chat_id', String(chat));
    f.append('caption', '🔒 Session file. Don’t open (it holds the answers) or delete it until you finish.');
    f.append('document', new Blob([gzipSync(JSON.stringify(S))]), 'session.bin');
    const sent = await tg('sendDocument', f);
    if (!sent.ok) throw new Error(sent.description);
    await ask(chat, S, 0, 0, sent.result.message_id);
  } catch (e) {
    console.error(e);
    await say(chat, '⚠️ Could not generate the questions (the free Gemini limit may be reached). Try again shortly.',
      [[btn('🔁 Retry', `go:${si}:${gi}:${n}`)], [btn('🏠 Topics', 'home')]]);
  }
}

async function load(msg) {
  const id = msg.reply_to_message?.document?.file_id;
  if (!id) return null;
  const f = await tg('getFile', { file_id: id });
  if (!f.ok) return null;
  const r = await fetch(`https://api.telegram.org/file/bot${BOT}/${f.result.file_path}`);
  return JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())));
}

export async function handle(update) {
  if (update.message) return home(update.message.chat.id);
  const cq = update.callback_query;
  if (!cq?.message) return;
  await tg('answerCallbackQuery', { callback_query_id: cq.id });
  const msg = cq.message, chat = msg.chat.id, mid = msg.message_id;
  const [cmd, a, b, c] = cq.data.split(':');
  const edit = (text, rows) => tg('editMessageText', { chat_id: chat, message_id: mid, text: text.slice(0, 4096), reply_markup: rows && kb(rows) });
  const unbutton = () => tg('editMessageReplyMarkup', { chat_id: chat, message_id: mid });

  if (cmd === 'home') return home(chat);
  if (cmd === 's') return edit(`${T[a].n}\nChoose a subtopic:`, [
    [btn('📚 All subtopics', `g:${a}:a`)],
    ...T[a].g.map((g, i) => [btn(g.n, `g:${a}:${i}`)]),
    [btn('⬅️ Back', 'home')],
  ]);
  if (cmd === 'g') return edit('How many questions?', [
    [10, 15, 20].map((n) => btn(String(n), `go:${a}:${b}:${n}`)), [btn('⬅️ Back', 'home')],
  ]);
  if (cmd === 'go') {
    // Removing the buttons first stops a double tap from starting two generations.
    if (!(await unbutton()).ok) return;
    return start(chat, a === 'm' ? 'm' : +a, b === 'a' ? 'a' : +b, +c);
  }

  const S = await load(msg);
  if (!S) return say(chat, 'Session file not found. Please start again.', [[btn('🏠 Topics', 'home')]]);
  const i = +a;
  if (cmd === 'a') {
    const q = S.q[i], k = +b, ok = k === q.a, score = +c + (ok ? 1 : 0);
    const last = i === S.q.length - 1;
    const result = `${ok ? '✅ Correct' : `❌ You chose ${L[k]}. Correct answer: ${L[q.a]}`}\nScore: ✅ ${score}  ❌ ${i + 1 - score}`;
    const full = `${qText(S, i)}\n\n${result}\n\n💡 ${q.e}`;
    const rows = [[btn(last ? '🏁 See results' : 'Next ➡️', `n:${i + 1}:${score}`)]];
    if (full.length <= 4096) return edit(full, rows);
    await edit(`${qText(S, i)}\n\n${result}`);
    return say(chat, `💡 ${q.e}`, rows, { reply_parameters: { message_id: msg.reply_to_message.message_id } });
  }
  if (cmd === 'n') {
    if (!(await unbutton()).ok) return;
    const score = +b, total = S.q.length;
    if (i < total) return ask(chat, S, i, score, msg.reply_to_message.message_id);
    const mins = Math.round((Date.now() - S.start) / 60000);
    return say(chat, `🏁 ${S.t}\n\n✅ Correct: ${score}\n❌ Wrong: ${total - score}\n📊 ${Math.round((100 * score) / total)}%\n⏱ About ${mins} min (exam pace: ${Math.round((total * 1.4))} min)\n\nPractice score only, not an AMC scaled score.`,
      [[btn('🔁 New set, same topic', `go:${S.id}`)], [btn('🏠 Topics', 'home')]]);
  }
}
