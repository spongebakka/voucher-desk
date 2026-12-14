// Voucher Desk inbox: hands the text of a photo from the iPhone to the laptop doing the cash-up.
// The iPhone's "Cash-up" shortcut reads each photo on the phone (Apple's own text reading) and sends only the text here.
// The laptop's Cash-up page asks every few seconds, and each text is deleted the moment the laptop takes it.
// Nothing is kept: a text nobody takes is thrown away after an hour. Same passcode as sync (VD_PASSCODE).
// Production uses the "voucher-desk-inbox" store, deploy previews "voucher-desk-inbox-test".
//
//   POST /api/inbox          body: the text, or JSON { "text": "…" }   (the iPhone)
//   POST /api/inbox?take=1   answers { items: [{ at, text }] } and deletes them   (the laptop)
import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: '/api/inbox' };

const MAX_TEXT = 20000, MAX_ITEMS = 40, KEEP_MS = 3600e3;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const digest = s => createHash('sha256').update(String(s)).digest();
const env = k => (globalThis.Netlify?.env?.get(k)) ?? process.env[k];

export default async (req, context) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const pass = env('VD_PASSCODE');
  if (!pass) return json({ error: 'not-set-up' }, 503);
  if (!timingSafeEqual(digest(req.headers.get('x-vd-passcode') || ''), digest(pass))) {
    await new Promise(r => setTimeout(r, 600));   // slows down guessing
    return json({ error: 'passcode' }, 401);
  }
  const production = context?.deploy?.context === 'production';
  const store = getStore({ name: production ? 'voucher-desk-inbox' : 'voucher-desk-inbox-test', consistency: 'strong' });
  const now = Date.now();

  if (new URL(req.url).searchParams.get('take')) {
    const { blobs } = await store.list();
    const items = [];
    for (const b of blobs.sort((x, y) => x.key.localeCompare(y.key))) {
      const at = parseInt(b.key, 10);
      const text = now - at < KEEP_MS ? await store.get(b.key) : null;
      await store.delete(b.key);
      if (text) items.push({ at, text });
    }
    return json({ ok: true, items });
  }

  let text = await req.text();
  if ((req.headers.get('content-type') || '').includes('json')) { try { text = JSON.parse(text).text; } catch { return json({ error: 'bad-json' }, 400); } }
  text = String(text || '').trim();
  if (!text) return json({ error: 'empty' }, 400);
  if (text.length > MAX_TEXT) return json({ error: 'too-long' }, 413);
  const { blobs } = await store.list();
  if (blobs.length >= MAX_ITEMS) return json({ error: 'full' }, 429);
  await store.set(`${String(now).padStart(15, '0')}-${Math.random().toString(36).slice(2, 8)}`, text);
  return json({ ok: true });
};
