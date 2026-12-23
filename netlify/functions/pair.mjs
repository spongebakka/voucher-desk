// Voucher Desk phone link: the laptop doing the cash-up asks for a QR code, and any phone that scans it can send
// cash-up photos for the next 12 hours, with no passcode, app or shortcut on the phone.
// The QR code holds a link to /photo with a random key after the # (so it never reaches a server log). That key can only
// send photos to be read (photo.mjs); it can't read or change anything. Only a hash of it is stored, with its end time.
// Production uses the "voucher-desk-pair" store, deploy previews "voucher-desk-pair-test".
//
//   POST /api/pair   header x-vd-passcode (the laptop's sync passcode)
//                    answers { ok, url, until, svg (the QR code), reader (false until a reading key is set: ANTHROPIC_API_KEY or GEMINI_API_KEY) }
import { getStore } from '@netlify/blobs';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';

export const config = { path: '/api/pair' };

export const LASTS_MS = 12 * 3600e3;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const digest = s => createHash('sha256').update(String(s)).digest();
const env = k => (globalThis.Netlify?.env?.get(k)) ?? process.env[k];
export const pairStore = context => getStore({ name: context?.deploy?.context === 'production' ? 'voucher-desk-pair' : 'voucher-desk-pair-test', consistency: 'strong' });
export const pairKey = token => 'p/' + createHash('sha256').update(String(token)).digest('hex');

// Is this phone's key one the laptop made, and still in date?
export async function pairOk(context, token){
  if (!token || token.length < 20 || token.length > 64) return false;
  const p = await pairStore(context).get(pairKey(token), { type: 'json' }).catch(() => null);
  return !!(p && p.until > Date.now());
}

export default async (req, context) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const pass = env('VD_PASSCODE');
  if (!pass) return json({ error: 'not-set-up' }, 503);
  if (!timingSafeEqual(digest(req.headers.get('x-vd-passcode') || ''), digest(pass))) {
    await new Promise(r => setTimeout(r, 600));   // slows down guessing
    return json({ error: 'passcode' }, 401);
  }
  const store = pairStore(context), now = Date.now();
  // Old keys are no use: clear them out.
  const { blobs } = await store.list({ prefix: 'p/' });
  for (const b of blobs) { const p = await store.get(b.key, { type: 'json' }).catch(() => null); if (!p || p.until <= now) await store.delete(b.key); }

  const token = randomBytes(18).toString('base64url');
  const until = now + LASTS_MS;
  await store.setJSON(pairKey(token), { until });
  const url = `${new URL(req.url).origin}/photo#t=${token}`;
  const svg = await QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' });
  return json({ ok: true, url, until, svg, reader: !!(env('ANTHROPIC_API_KEY') || env('GEMINI_API_KEY')) });
};
