// Voucher Desk inbox: hands what Claude read off a cash-up photo (photo.mjs) to the laptop doing the cash-up.
// The laptop's Cash-up page asks every few seconds, and each item is deleted the moment the laptop takes it.
// Nothing is kept: an item nobody takes is thrown away after an hour. Same passcode as sync (VD_PASSCODE).
// Production uses the "voucher-desk-inbox" store, deploy previews "voucher-desk-inbox-test".
//
//   POST /api/inbox?take=1   answers { items: [{ at, text }] } and deletes them   (the laptop)
import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: '/api/inbox' };

const KEEP_MS = 3600e3;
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

  return json({ error: 'take-only' }, 400);   // photos come in through /api/photo
};
