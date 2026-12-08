// Voucher Desk sync: keeps one shared copy of the log so every work laptop sees the same vouchers.
// Each laptop still keeps its own copy (localStorage) and sends its changes here every few seconds.
//
// Records are keyed "v:<voucher id>", "g:<gift id>", "c:<night>" (end of shift checks) and "s:<setting>".
// The newest change to a record wins. Gift voucher codes are handed out here, so two laptops can never give
// out the same one. Stored with Netlify Blobs: production in the "voucher-desk" store, deploy previews in
// "voucher-desk-test", so testing never touches the real log. A copy is kept per day for 60 days.
//
// Needs the VD_PASSCODE environment variable (Netlify → Site configuration → Environment variables).
// Without it, nothing is read or written.
import { getStore } from '@netlify/blobs';
import { createHash, timingSafeEqual } from 'node:crypto';

export const config = { path: '/api/sync' };

const KEY_RE = /^[vgcs]:[A-Za-z0-9_.:\-]{1,100}$/;
const MAX_CHANGES = 1000, PAGE = 2000, HOLD_MS = 24 * 3600e3, SNAP_DAYS = 60;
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
  let body;
  try { body = await req.json(); } catch { return json({ error: 'bad-json' }, 400); }
  const since = Math.max(0, parseInt(body.since, 10) || 0);
  const changes = Array.isArray(body.changes) ? body.changes : [];
  if (changes.length > MAX_CHANGES) return json({ error: 'too-many' }, 413);
  for (const c of changes) if (!c || typeof c.k !== 'string' || !KEY_RE.test(c.k)) return json({ error: 'bad-key' }, 400);
  const release = (Array.isArray(body.release) ? body.release : []).map(n => parseInt(n, 10)).filter(n => n > 0);
  const alloc = !!body.alloc;

  const production = context?.deploy?.context === 'production';
  const store = getStore({ name: production ? 'voucher-desk' : 'voucher-desk-test', consistency: 'strong' });
  const serverNow = Date.now();

  // Nothing to send and nothing new: answer from the tiny "head" record, without reading the whole log.
  if (!changes.length && !alloc && !release.length) {
    const head = await store.get('head', { type: 'json' });
    const rev = head?.rev || 0;
    if (body.probe) {
      const all = await store.get('all', { type: 'json' });
      return json({ ok: true, rev, records: all ? Object.keys(all.recs).length : 0, serverNow });
    }
    if (since === rev) return json({ ok: true, rev, recs: [], serverNow });
    if (since > rev) return json({ ok: true, reset: true, rev, serverNow });
  }

  // Merge the changes into the log. Retried if another laptop saved at the same moment.
  const offset = Number.isFinite(+body.now) ? serverNow - +body.now : 0;   // corrects for a laptop clock that's off
  let claimed = null;   // a gift code claimed on an earlier attempt is kept, not wasted
  for (let attempt = 0; attempt < 8; attempt++) {
    const got = await store.getWithMetadata('all', { type: 'json' });
    const doc = got?.data || { rev: 0, recs: {}, holds: {}, snapDay: '' };
    if (!doc.holds) doc.holds = {};
    if (since > doc.rev) return json({ ok: true, reset: true, rev: doc.rev, serverNow });
    const before = got?.data ? JSON.stringify(got.data) : null;
    let giftCode = null, giftError = null, wrote = false;
    const freed = [...release];
    if (changes.length || alloc || release.length) {
      const rev = doc.rev + 1;
      for (const c of changes) {
        const t = (+c.t || 0) > 1 ? +c.t + offset : (+c.t || 0);   // t ≤ 1 marks a laptop's first upload: never beats what's here
        const cur = doc.recs[c.k];
        if (!cur || t > cur.t) {
          doc.recs[c.k] = c.d ? { t, r: rev, d: 1 } : { t, r: rev, v: c.v };
          if (c.k.startsWith('g:') && c.v && c.v.code) delete doc.holds[parseInt(c.v.code, 10)];
          // A gift voucher deleted for good (a test one, or "Cancel – not sold") frees its code again.
          if (c.k.startsWith('g:') && c.d && cur && cur.v && cur.v.code) freed.push(parseInt(cur.v.code, 10));
        } else cur.r = rev;   // an older change lost: send the winning copy back to everyone
      }
      for (const n of release) delete doc.holds[n];
      for (const n of freed) if (n > 0) await store.delete(`giftcode/${n}`);
      for (const [n, until] of Object.entries(doc.holds)) if (until < serverNow) delete doc.holds[n];
      if (alloc) {
        // Codes only come from the batches the provider has activated (setting "giftBatches"), used in the order they were
        // added. Within a batch, the first unused code after the highest one given out from it (or held for a laptop that's
        // selling one right now): gaps below that are never filled, as old records may have missing codes.
        const batches = (Array.isArray(doc.recs['s:giftBatches']?.v) ? doc.recs['s:giftBatches'].v : [])
          .map(b => ({ from: parseInt(b.from, 10), to: parseInt(b.to, 10), at: +b.at || 0 })).filter(b => b.from > 0 && b.to >= b.from)
          .sort((a, b) => a.at - b.at || a.from - b.from);
        const used = new Set(Object.keys(doc.holds).map(Number));
        for (const [k, x] of Object.entries(doc.recs)) if (k.startsWith('g:') && !x.d && x.v) used.add(parseInt(x.v.code, 10));
        const topOf = b => { let top = b.from - 1; for (const n of used) if (n >= b.from && n <= b.to && n > top) top = n; return top; };
        if (claimed) giftCode = claimed;
        else if (!batches.length) giftError = 'no-batch';
        else {
          // Belt and braces: each code is also claimed in its own record, which can only be created once.
          search: for (const b of batches) for (let n = topOf(b) + 1; n <= b.to; n++) {
            if (used.has(n)) continue;
            if ((await store.setJSON(`giftcode/${n}`, { at: serverNow }, { onlyIfNew: true })).modified) { giftCode = n; break search; }
          }
          if (!giftCode) giftError = 'no-codes';
          claimed = giftCode;
        }
        if (giftCode) doc.holds[giftCode] = serverNow + HOLD_MS;
      }
      doc.rev = rev;
      // A copy of the log as it was at the start of each day, kept for 60 days.
      const today = new Date(serverNow).toISOString().slice(0, 10);
      const newDay = doc.snapDay !== today;
      doc.snapDay = today;
      const res = got ? await store.setJSON('all', doc, { onlyIfMatch: got.etag }) : await store.setJSON('all', doc, { onlyIfNew: true });
      if (!res.modified) { await new Promise(r => setTimeout(r, 50 + Math.random() * 200)); continue; }
      wrote = true;
      await store.setJSON('head', { rev: doc.rev });
      if (newDay && before) {
        await store.set(`snap/${today}`, before);
        const old = new Date(serverNow - SNAP_DAYS * 864e5).toISOString().slice(0, 10);
        const { blobs } = await store.list({ prefix: 'snap/' });
        for (const b of blobs) if (b.key.slice(5) < old) await store.delete(b.key);
      }
    }
    // Everything changed since this laptop last asked, a page at a time (whole revisions only).
    const out = Object.entries(doc.recs).filter(([, x]) => x.r > since).sort((a, b) => a[1].r - b[1].r);
    let n = 0, upTo = since, more = false;
    for (let i = 0; i < out.length; i++) {
      if (n >= PAGE && out[i][1].r !== out[i - 1][1].r) { more = true; break; }
      n++; upTo = out[i][1].r;
    }
    const recs = out.slice(0, n).map(([k, x]) => x.d ? { k, t: x.t, d: 1 } : { k, t: x.t, v: x.v });
    return json({ ok: true, rev: more ? upTo : doc.rev, more, recs, giftCode: giftCode && String(giftCode), giftError, wrote, serverNow });
  }
  return json({ error: 'busy' }, 503);
};
