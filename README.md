# Voucher Desk

A single page that replaces the paper checklist and the Excel sheet for itison vouchers.
It is just `index.html`, with no install or build step. The optional sync between laptops is one small Netlify function (`netlify/functions/sync.mjs`).

## Putting it on the host desk laptop
1. Open https://voucher-desk.netlify.app/ in Chrome and bookmark it. It updates about a minute after a change lands on `main`.
2. Go to Settings and add the staff names, the real deals with their till amounts, and the itison redemption page link.

Offline fallback: save `index.html` somewhere permanent and open it. That copy keeps its own separate log.

## Where the data lives
Each laptop keeps its own full copy in its browser (so it works offline). Updating the code doesn't touch it.

With **Settings → Sync laptops** connected, every work laptop shares one log, kept online in Netlify (Netlify Blobs, part of the same Netlify site), with a copy for each of the last 60 days. Without it, the log lives in that laptop's browser only, and clearing the browser data wipes it, so use **Settings → Download backup** weekly.

### Setting up sync (once)
1. In Netlify, open the voucher-desk site → **Project configuration** (called Site configuration on older screens) → **Environment variables** → **Add a variable**. Key: `VD_PASSCODE`. Value: a passcode of a few random words. Keep the default scopes and deploy contexts, and save.
2. Go to **Deploys** → **Trigger deploy** → **Deploy project** (or **Deploy site**), so the new setting is used.
3. On the laptop that has the log: **Settings → Sync laptops**, type the passcode, press **Connect this laptop**. Then do the same on each other laptop.

Deploy previews use a separate test store, so trying a change never touches the real log.
History → Download as spreadsheet gives managers a CSV that opens in Excel.

## How the end of shift check works
- Compares the logged total against the itison total on the Maitre'D end-of-day report.
- Optional: paste the itison Hub's redemptions list (select all, copy, paste). Every logged code is searched for in that text, whatever its layout, and any code that's missing gets flagged.

## Cash-up
The **Cash-up** tab is where the supervisor types the night's figures: the final Maitre'D reading, the six card machine slips and the tips. Voucher Desk does the sums the TAKINGS sheet does, checks them against its own itison and gift voucher records, and shows overs/unders as you type.
The Excel sheets stay the record and don't change. `excel-filler/` has a small Mac script that has Excel type the numbers into the open TAKINGS and DAILY TIPS files (see its README). Cash-ups are saved on that laptop only. They aren't synced or put in the backup file.

## Limits
- itison and Maitre'D don't offer public APIs, so nothing is pulled from them automatically. Ask the itison account manager about a CSV export or API.
- Without sync, one laptop only: a second device would have its own separate log. With sync, gift vouchers can only be sold while the laptop is online.
- A "night" runs from 5am to 5am, so a 1am close still counts as the night before.
