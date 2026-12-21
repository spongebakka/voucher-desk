// Voucher Desk photo reader: a phone sends a photo of the Maitre'D reading and/or card machine slips (several can be in one photo),
// Claude reads the numbers off it, and what it read goes into the inbox for the laptop doing the cash-up (see inbox.mjs).
// The photo itself is never stored: it is sent to Claude, read, and forgotten. Only the numbers wait in the inbox,
// and the laptop deletes them the moment it takes them (or after an hour).
// Needs VD_PASSCODE (same as sync) in Netlify, plus a key for the service that reads the photos:
//   ANTHROPIC_API_KEY  → Claude (claude-opus-5-5), or
//   GEMINI_API_KEY     → Google Gemini (GEMINI_MODEL, default gemini-3.8-flash).
// With both, Claude is used unless VD_READER is set to "gemini". Without either it answers "no-key" and nothing is sent anywhere.
// Both get the same instructions (PROMPT) and must answer in the same shape (SCHEMA), so the laptop can't tell them apart.
// A phone gets in with the key from the laptop's QR code (x-vd-pair, see pair.mjs), or the sync passcode.
//
//   POST /api/photo   body: the photo (image/jpeg, png or webp), header x-vd-pair or x-vd-passcode
//                     answers { ok, summary, retake (why to take it again, or null) }
import Anthropic from '@anthropic-ai/sdk';
import { GoogleGenAI } from '@google/genai';
import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pairOk } from './pair.mjs';

export const config = { path: '/api/photo' };

const MAX_BYTES = 3.5e6;   // Claude takes up to 5 MB once base64 adds a third; the phone page sends ~1 MB
const MAX_ITEMS = 40;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const digest = s => createHash('sha256').update(String(s)).digest();
const env = k => (globalThis.Netlify?.env?.get(k)) ?? process.env[k];

// No "number or null" (anyOf) anywhere: Claude refuses a schema with more than a few of those (19/12–21/12 every photo failed
// with "too many parameters with union types"). A number that can't be read is left out instead, and tidy() puts the nulls back.
const num = { type: 'number' };
const slipSchema = {
  type: 'object', additionalProperties: false,
  required: ['tid', 'report'],
  properties: {
    tid: { type: 'string' },
    report: { type: 'string', enum: ['x-report', 'end-of-day', 'other'] },
    sale: num, refund: num
  }
};
const lines = { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'amount'], properties: { name: { type: 'string' }, amount: { type: 'number' } } } };
const readingSchema = {
  type: 'object', additionalProperties: false,
  required: ['discounts', 'payments'],
  properties: {
    time: { type: 'string' },
    food: num, drinks: num, misc: num, netSales: num,
    discounts: lines,
    total: num,
    payments: lines,
    subTotal: num, tipsDue: num
  }
};
// "reading" is the latest till reading in the photo (the final one), "earlier" a second one if the photo has two (the 5pm one).
export const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['sharp', 'slips', 'unsure', 'note'],
  properties: {
    sharp: { type: 'boolean' },
    reading: readingSchema,
    earlier: readingSchema,
    slips: { type: 'array', items: slipSchema },
    unsure: { type: 'array', items: { type: 'string' } },
    note: { type: 'string' }
  }
};

export const PROMPT = `This is a photo taken at a restaurant's end-of-day cash-up. It may show one piece of paper or several laid out together: the till reading and any number of card machine slips. Read every one. Read the numbers exactly as printed. Never work a number out, round it or guess it: if a line is cut off, blurred or not in the photo, leave that number out.

"reading": the till's (Maitre'D) report, a long paper strip. Leave "reading" out if it isn't in the photo. The photo may show only part of it.
- time: the time printed at the top of the reading, 24-hour "HH:MM" (e.g. "17:02" or "23:48"). Leave it out if it can't be read.
- food, drinks, misc: the department totals near the top ("Food", "Drinks", "Misc"), not item lines.
- netSales: NET SALES.
- discounts: each discount line printed between VAT and the first TOTAL (e.g. "Staff 25%"), with its amount as a positive number. Not VAT.
- total: the first TOTAL.
- payments: every line between that TOTAL and SUB-TOTAL, in printed order (Visa, Mastercard, Amex, Spoonity Gift Card, Offline Card, PAID OUT #1, PAID OUT #2, Staff Produce Paid In, GIFT CERTIFICATE, Cash, or others). Give the name as printed, without the count in front of it. A minus printed before or after the amount ("144.00-") means the amount is negative.
- subTotal: SUB-TOTAL. tipsDue: TIPS DUE, as a positive number.
Ignore NET DEPOSIT, CUSTOMERS, counts, and anything after the second TOTAL.
Till print makes some digits look alike (6 and 8, 0 and 9, 3 and 8, 1 and 7, 5 and 6). Before you answer, check the reading's own sums: the payments (with their minus signs) add up to SUB-TOTAL, and SUB-TOTAL less TIPS DUE is the TOTAL. If they don't, look again at each digit of those lines. Still give each number as printed: never change one just to make a sum work.
If the photo has two different till readings (usually the 5pm one and the final one), put the one printed latest in "reading" and the other in "earlier", read the same way. Leave "earlier" out when there is only one reading.

"slips": one entry for each card machine (PayFacto) slip in the photo, in any order; [] if there are none.
- tid: the terminal number printed after "TID", digits only (e.g. "37173612"). "" if it can't be read.
- report: "x-report" for an X REPORT, "end-of-day" for an End of day receipt, "other" for anything else.
- sale: the amount of SALE in the totals ("Total Sales" on an X REPORT, "Totals" on an End of day receipt). This is all the sales, tips included. Not the lines per card type, and not "Total tips".
- refund: the amount of REFUND in the same totals, 0 if it is printed as 0 or no REFUND line is printed there.
Each card machine prints one long strip: an X REPORT, then an End of day receipt below it, both with the same TID. Give one entry for each report you can read, so usually two entries per strip. The X REPORT's print is small: if it can't be read but the End of day receipt on the same strip can, give only the End of day entry (that is fine, and doesn't make the photo unsharp). Never mix numbers from two different strips.

"sharp": false if any number you would need is blurred, too dark, glared, too small to be sure of, or cut off at the edge; true otherwise. A photo showing only part of the reading can still be sharp.
"unsure": every number you gave that you aren't completely sure of: blurred, creased, glared, very small, or with a digit that could be another (6 or 8, 0 or 9, 3 or 8, 1 or 7, 5 or 6). Name each one as it's named in this answer: "food", "drinks", "misc", "discounts", "netSales", "total", "subTotal", "tipsDue", a payment's name as printed (e.g. "Mastercard"), or "slip" and its TID (e.g. "slip 37173612"). For a number on the "earlier" reading, put "earlier " in front (e.g. "earlier tipsDue"). Staff check these on the paper, so name a number whenever you have any doubt. [] if you're sure of every number.
"note" is shown to restaurant staff doing the cash-up. Leave it "" unless there's something they need to know that "unsure" doesn't cover. Then say it in one short, plain sentence. Don't mention anything you were able to confirm, and don't use words like "values" or "X reports".`;

export default async (req, context) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const pass = env('VD_PASSCODE'), reader = pickReader();
  if (!pass) return json({ error: 'not-set-up' }, 503);
  const pair = req.headers.get('x-vd-pair');
  if (pair ? !(await pairOk(context, pair)) : !timingSafeEqual(digest(req.headers.get('x-vd-passcode') || ''), digest(pass))) {
    await new Promise(r => setTimeout(r, 600));   // slows down guessing
    return json({ error: pair ? 'pair' : 'passcode' }, 401);
  }
  if (!reader) return json({ error: 'no-key' }, 503);
  const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!TYPES.includes(type)) return json({ error: 'type' }, 415);
  const photo = Buffer.from(await req.arrayBuffer());
  if (!photo.length) return json({ error: 'empty' }, 400);
  if (photo.length > MAX_BYTES) return json({ error: 'too-big' }, 413);

  const production = context?.deploy?.context === 'production';
  const store = getStore({ name: production ? 'voucher-desk-inbox' : 'voucher-desk-inbox-test', consistency: 'strong' });
  const { blobs } = await store.list();
  if (blobs.length >= MAX_ITEMS) return json({ error: 'full' }, 429);

  let read;
  try { read = reader.name === 'gemini' ? await readGemini(reader.key, photo, type) : await readPhoto(new Anthropic({ apiKey: reader.key, timeout: 25e3, maxRetries: 0 }), photo, type); }
  catch (e) { console.error('photo read failed', reader.name, e?.status, e?.message); return json({ error: whyRead(e), why: String(e?.status || '') + ' ' + String(e?.message || e).slice(0, 160) }, 502); }
  if (read.error) { console.error('photo answer', reader.name, read.error, read.why || ''); return json(read, 502); }

  const now = Date.now();
  await store.set(`${String(now).padStart(15, '0')}-${Math.random().toString(36).slice(2, 8)}`, JSON.stringify({ kind: 'vd-photo', v: 2, by: reader.name, read }));
  return json({ ok: true, by: reader.name, summary: summary(read), retake: retake(read) });
};

// Why a call to Claude or Gemini failed, in a word the phone and laptop turn into plain English.
export function whyRead(e){
  const st = Number(e?.status) || 0, m = String(e?.message || e || '').toLowerCase();
  if (/credit|billing|quota|resource.?exhausted|spend limit/.test(m)) return 'credit';
  if (st === 401 || st === 403 || /api.?key|permission|unauthori[sz]ed/.test(m)) return 'bad-key';
  if (st === 429 || st === 529 || st === 503 || /overload|rate.?limit|unavailable/.test(m)) return 'busy';
  if (/timed? ?out|timeout|abort/.test(m) || e?.name === 'APIConnectionTimeoutError') return 'slow';
  if (st === 404 || /model/.test(m) && /not.?found|does not exist|unknown/.test(m)) return 'model';
  return 'read';
}

// Puts back the nulls the answer leaves out, so the rest (and the laptop) sees the same shape as before.
const READ_KEYS = ['time', 'food', 'drinks', 'misc', 'netSales', 'total', 'subTotal', 'tipsDue'];
export function tidy(r){
  if (!r || r.error) return r;
  const rd = d => {
    if (!d || typeof d !== 'object') return null;
    const o = { ...d, discounts: d.discounts || [], payments: d.payments || [] };
    for (const k of READ_KEYS) if (o[k] === undefined || o[k] === '') o[k] = null;
    return READ_KEYS.some(k => o[k] != null) || o.discounts.length || o.payments.length ? o : null;
  };
  return { ...r, reading: rd(r.reading), earlier: rd(r.earlier),
    slips: (r.slips || []).map(x => ({ tid: x.tid ? String(x.tid) : null, report: x.report || 'other', sale: x.sale ?? null, refund: x.refund ?? null })),
    unsure: r.unsure || [], note: r.note || '' };
}

// Which service reads the photos: whichever key is in Netlify (Claude if both, unless VD_READER=gemini).
export function pickReader(){
  const claude = env('ANTHROPIC_API_KEY'), gemini = env('GEMINI_API_KEY');
  if (gemini && (!claude || String(env('VD_READER') || '').toLowerCase() === 'gemini')) return { name: 'gemini', key: gemini };
  return claude ? { name: 'claude', key: claude } : null;
}

export async function readGemini(apiKey, photo, type){
  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 25e3 } });
  const res = await ai.models.generateContent({
    model: env('GEMINI_MODEL') || 'gemini-3.8-flash',
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: type, data: photo.toString('base64') } }, { text: PROMPT }] }],
    config: { responseMimeType: 'application/json', responseJsonSchema: SCHEMA, maxOutputTokens: 8000 }
  });
  const text = res.text;
  if (!text) return { error: 'refused', why: String(res.promptFeedback?.blockReason || res.candidates?.[0]?.finishReason || 'no answer') };
  try { return tidy(JSON.parse(text)); } catch { return { error: 'bad-answer' }; }
}

export async function readPhoto(client, photo, type){
  const res = await client.beta.messages.create({
    model: 'claude-opus-5-5',
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',   // if the model declines, the API tries another one in the same call
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: type, data: photo.toString('base64') } },
      { type: 'text', text: PROMPT }
    ] }]
  });
  if (res.stop_reason === 'refusal') return { error: 'refused' };
  if (res.stop_reason === 'max_tokens') return { error: 'too-long' };
  const text = (res.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  try { return tidy(JSON.parse(text)); } catch { return { error: 'bad-answer' }; }
}

const money = n => n == null ? '?' : '£' + Number(n).toFixed(2);
const tidEnd = t => String(t || '').replace(/\D/g, '').slice(-3);
export function summary(r){
  const bits = [], slips = r.slips || [];
  if (r.reading) {
    const d = r.reading, n = ['food', 'drinks', 'misc', 'netSales', 'total', 'subTotal', 'tipsDue'].filter(k => d[k] != null).length + (d.payments || []).length;
    bits.push(`Maitre'D reading${d.time ? ' from ' + d.time : ''} (${n} ${n === 1 ? 'line' : 'lines'})`);
  }
  if (r.earlier) bits.push(`the ${r.earlier.time ? r.earlier.time + ' ' : 'earlier '}reading`);
  if (slips.length) {
    const tids = [...new Set(slips.map(s => s.tid ? '…' + tidEnd(s.tid) : '?'))];
    bits.push(`${slips.length} card ${slips.length === 1 ? 'slip' : 'slips'}` + (slips.length > tids.length ? ` from ${tids.length} ${tids.length === 1 ? 'machine' : 'machines'}` : '') + ` (${tids.join(', ')})`);
  }
  return bits.length ? 'Read: ' + bits.join(' and ') : "Couldn't see a reading or a card slip in this photo";
}

// Told on the phone straight away, so the photo can be taken again there and then. The laptop still gets what was read
// (with a "check" mark on anything that doesn't add up), and a better photo afterwards replaces it.
const near = (a, b, by = 0.005) => Math.abs(a - b) <= by;
export function retake(r){
  const hold = 'Hold the phone straight over the paper and keep still. If it\'s dark, turn the flash on.';
  const slips = r.slips || [];
  if (!r.reading && !slips.length) return "Couldn't see a reading or a card slip. Take it again, closer.";
  if (r.sharp === false) return 'Some numbers are blurry or cut off. Take it again, closer. ' + hold;
  const tidOk = t => slips.some(s => s.sale != null && tidEnd(s.tid) === t);   // one readable report per strip is enough
  if (slips.some(s => s.sale == null && !(tidEnd(s.tid) && tidOk(tidEnd(s.tid))))) return "Couldn't read the sales on a card slip. Take it again, closer. " + hold;
  if (slips.some(s => !tidEnd(s.tid))) return "Couldn't read the TID number on a card slip. Take it again, closer. " + hold;
  const byTid = {};
  for (const s of slips.filter(s => s.sale != null)) {   // a strip's X REPORT and End of day receipt should say the same
    const t = tidEnd(s.tid), had = byTid[t];
    if (had && (!near(had.sale, s.sale) || (had.refund != null && s.refund != null && !near(had.refund, s.refund)))) return "The two reports on one card machine slip don't agree. Take it again. " + hold;
    byTid[t] = s;
  }
  for (const d of [r.reading, r.earlier]) {
    if (!d) continue;
    const pays = (d.payments || []).filter(p => p.amount != null), disc = (d.discounts || []).reduce((s, x) => s + Math.abs(x.amount || 0), 0);
    // GIFT CERTIFICATE and Staff Produce are always printed with a minus, card lines never: a missed minus isn't a bad photo.
    const signed = p => { const n = String(p.name || ''); return /gift\s*cert|staff\s*produce/i.test(n) ? -Math.abs(p.amount) : /^\W*cash\b/i.test(n) || !/visa|master|amex|american|spoonity|gift\s*card|ffline|paid\s*out/i.test(n) ? p.amount : Math.abs(p.amount); };
    const bad = (pays.length && d.subTotal != null && !near(pays.reduce((s, p) => s + signed(p), 0), d.subTotal))
      || (d.subTotal != null && d.tipsDue != null && d.total != null && !near(d.subTotal - Math.abs(d.tipsDue), d.total))
      || (d.food != null && d.drinks != null && d.total == null && d.netSales != null && !near(d.food + d.drinks + (d.misc || 0) - disc / 1.2, d.netSales, 0.05))   // TOTAL is the better check
      || (d.food != null && d.drinks != null && d.total != null && !near(d.food * 1.2 + d.drinks * 1.2 + (d.misc || 0) - disc, d.total, 1));
    if (bad) return "Some numbers on the reading don't add up. Take it again. " + hold;
  }
  return null;
}
