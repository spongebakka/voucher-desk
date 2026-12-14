// Voucher Desk photo reader: a phone sends a photo of the Maitre'D reading or a card machine slip,
// Claude reads the numbers off it, and what it read goes into the inbox for the laptop doing the cash-up (see inbox.mjs).
// The photo itself is never stored: it is sent to Claude, read, and forgotten. Only the numbers wait in the inbox,
// and the laptop deletes them the moment it takes them (or after an hour).
// Needs two environment variables in Netlify: VD_PASSCODE (same as sync) and ANTHROPIC_API_KEY.
// Without ANTHROPIC_API_KEY it answers "no-key" and nothing is sent anywhere.
// A phone gets in with the key from the laptop's QR code (x-vd-pair, see pair.mjs), or the sync passcode.
//
//   POST /api/photo   body: the photo (image/jpeg, png or webp), header x-vd-pair or x-vd-passcode
//                     answers { ok, kind: 'reading' | 'slip' | 'other', summary, retake (why to take it again, or null) }
import Anthropic from '@anthropic-ai/sdk';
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

const nullable = t => ({ anyOf: [t, { type: 'null' }] });
const num = nullable({ type: 'number' });
export const SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['kind', 'sharp', 'reading', 'slip', 'note'],
  properties: {
    kind: { type: 'string', enum: ['reading', 'slip', 'other'] },
    sharp: { type: 'boolean' },
    reading: nullable({
      type: 'object', additionalProperties: false,
      required: ['food', 'drinks', 'misc', 'netSales', 'discounts', 'total', 'payments', 'subTotal', 'tipsDue'],
      properties: {
        food: num, drinks: num, misc: num, netSales: num,
        discounts: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'amount'], properties: { name: { type: 'string' }, amount: { type: 'number' } } } },
        total: num,
        payments: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'amount'], properties: { name: { type: 'string' }, amount: { type: 'number' } } } },
        subTotal: num, tipsDue: num
      }
    }),
    slip: nullable({
      type: 'object', additionalProperties: false,
      required: ['machine', 'sale', 'refund'],
      properties: { machine: nullable({ type: 'string' }), sale: num, refund: num }
    }),
    note: { type: 'string' }
  }
};

export const PROMPT = `This is a photo taken at a restaurant's end-of-day cash-up. Read the numbers exactly as printed. Never work a number out, round it or guess it: if a line is cut off, blurred or not in the photo, give null (or leave it out of a list).

It is one of:
1. "reading": the till's (Maitre'D) end-of-day report, a long paper strip. It may show only part of the strip.
   - food, drinks, misc: the department totals near the top ("Food", "Drinks", "Misc"), not item lines.
   - netSales: NET SALES.
   - discounts: each discount line printed between VAT and the first TOTAL (e.g. "Staff 25%"), with its amount as a positive number.
   - total: the first TOTAL.
   - payments: every line between that TOTAL and SUB-TOTAL, in printed order (Visa, Mastercard, Amex, Spoonity Gift Card, Offline Card, PAID OUT #1, PAID OUT #2, Staff Produce Paid In, GIFT CERTIFICATE, Cash, or others). Give the name as printed, without the count in front of it. A minus printed before or after the amount ("144.00-") means the amount is negative.
   - subTotal: SUB-TOTAL. tipsDue: TIPS DUE, as a positive number.
   Ignore NET DEPOSIT, CUSTOMERS, counts, and anything after the second TOTAL.
2. "slip": a card machine (PayFacto) end-of-day slip.
   - machine: any terminal number, device name or ID printed on it, as printed.
   - sale: the SALE amount under the totals (all sales, including tips). refund: the REFUND amount (0 if printed as 0, null if not shown).
3. "other": anything else.

Fill "reading" only for a reading and "slip" only for a slip; the other is null.
"sharp": false if any number you would need is blurred, too dark, glared or cut off at the edge, so that you aren't sure of every digit; true otherwise. A photo showing only part of the reading can still be sharp.
In "note", say in a few plain words anything you were unsure of (or "").`;

export default async (req, context) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const pass = env('VD_PASSCODE'), key = env('ANTHROPIC_API_KEY');
  if (!pass) return json({ error: 'not-set-up' }, 503);
  const pair = req.headers.get('x-vd-pair');
  if (pair ? !(await pairOk(context, pair)) : !timingSafeEqual(digest(req.headers.get('x-vd-passcode') || ''), digest(pass))) {
    await new Promise(r => setTimeout(r, 600));   // slows down guessing
    return json({ error: pair ? 'pair' : 'passcode' }, 401);
  }
  if (!key) return json({ error: 'no-key' }, 503);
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
  try { read = await readPhoto(new Anthropic({ apiKey: key, timeout: 25e3, maxRetries: 0 }), photo, type); }
  catch (e) { return json({ error: 'read', why: String(e?.status || e?.message || e).slice(0, 120) }, 502); }
  if (read.error) return json(read, 502);

  const now = Date.now();
  await store.set(`${String(now).padStart(15, '0')}-${Math.random().toString(36).slice(2, 8)}`, JSON.stringify({ kind: 'vd-photo', v: 1, read }));
  return json({ ok: true, kind: read.kind, summary: summary(read), retake: retake(read) });
};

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
  try { return JSON.parse(text); } catch { return { error: 'bad-answer' }; }
}

const money = n => n == null ? '?' : '£' + Number(n).toFixed(2);
export function summary(r){
  if (r.kind === 'slip' && r.slip) return `Card slip${r.slip.machine ? ' ' + r.slip.machine : ''}: sales ${money(r.slip.sale)}`;
  if (r.kind === 'reading' && r.reading) {
    const n = ['food', 'drinks', 'misc', 'netSales', 'total', 'subTotal', 'tipsDue'].filter(k => r.reading[k] != null).length + r.reading.payments.length;
    return `Maitre'D reading: ${n} lines read`;
  }
  return "Couldn't see a reading or a card slip in this photo";
}

// Told on the phone straight away, so the photo can be taken again there and then. The laptop still gets what was read
// (with a "check" mark on anything that doesn't add up), and a better photo afterwards replaces it.
const near = (a, b, by = 0.005) => Math.abs(a - b) <= by;
export function retake(r){
  const hold = 'Hold the phone straight over the paper and keep still. If it\'s dark, turn the flash on.';
  if (r.kind === 'other') return "Couldn't see a reading or a card slip. Take it again, closer.";
  if (r.sharp === false) return 'Some numbers are blurry or cut off. Take it again. ' + hold;
  if (r.kind === 'slip' && r.slip && r.slip.sale == null) return "Couldn't read the sales on this slip. Take it again. " + hold;
  const d = r.kind === 'reading' && r.reading;
  if (d) {
    const pays = (d.payments || []).filter(p => p.amount != null), disc = (d.discounts || []).reduce((s, x) => s + Math.abs(x.amount || 0), 0);
    const bad = (pays.length && d.subTotal != null && !near(pays.reduce((s, p) => s + p.amount, 0), d.subTotal))
      || (d.subTotal != null && d.tipsDue != null && d.total != null && !near(d.subTotal - Math.abs(d.tipsDue), d.total))
      || (d.food != null && d.drinks != null && d.netSales != null && !near(d.food + d.drinks + (d.misc || 0), d.netSales))
      || (d.food != null && d.drinks != null && d.total != null && !near(d.food * 1.2 + d.drinks * 1.2 + (d.misc || 0) - disc, d.total, 1));
    if (bad) return "Some numbers don't add up. Take it again. " + hold;
  }
  return null;
}
