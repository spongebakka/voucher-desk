// Voucher Desk → Excel filler (Mac).
// Takes the cash-up that Voucher Desk copied ("Save and fill Excel", or "Copy for the Excel filler") and has Excel type it into the
// TAKINGS and DAILY TIPS workbooks that are open, as if someone had typed it: numbers only, into empty cells only.
// It never touches a formula, never overwrites a number that's already there, and never saves:
// look it over, then save as usual (⌘S). Close without saving to undo.
//
// Run it from Shortcuts ("Run JavaScript for Mac Automation"), Script Editor, or for testing:
//   osascript -l JavaScript "Fill Excel.js" cash-up.json [part of the test workbooks' names]
// No restaurant data lives in this file: rows are found by the line names in column B.

function run(argv) {
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  const say = (text, buttons) => app.displayDialog(text, { withTitle: 'Fill Excel', buttons: buttons || ['OK'], defaultButton: (buttons || ['OK']).slice(-1)[0] }).buttonReturned;
  const testing = !!(argv && typeof argv[0] === 'string' && /\.json$/.test(argv[0]));   // osascript with a file; Shortcuts passes its own input
  const tell = testing ? (t => { console.log(t); return 'Fill'; }) : say;

  // 1. The cash-up from Voucher Desk.
  let data;
  try {
    const raw = testing ? app.read(Path(argv[0])) : app.theClipboard();
    data = JSON.parse(String(raw));
  } catch (e) { data = null; }
  if (!data || data.kind !== 'voucher-desk-cashup') {
    tell('Nothing to fill.\n\nIn Voucher Desk, open Cash-up and press "Save and fill Excel".');
    return 'no data';
  }

  const Excel = Application('Microsoft Excel');
  if (!Excel.running()) { tell('Open the TAKINGS and DAILY TIPS files in Excel first.'); return 'excel closed'; }

  const norm = s => String(s == null ? '' : s).toUpperCase().replace(/\s+/g, ' ').trim();
  const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const day = DAYS[data.weekday];
  const colName = n => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };   // 0 → A
  const nice = data.night.split('-').reverse().join('/');

  // 2. Find the week's tab in each open workbook.
  const books = Excel.workbooks();
  let takings = null, tips = null;
  for (const wb of books) {
    if (testing && argv[1] && !String(wb.name()).includes(argv[1])) continue;   // tests only touch the test copies
    let names; try { names = wb.worksheets.name(); } catch (e) { continue; }
    const name = names.find(n => String(n).trim() === data.weekEnding);
    if (!name) continue;
    const ws = wb.worksheets.byName(name);
    const grid = ws.ranges['A1:Q70'].value();
    const flat = grid.map(r => r.map(norm));
    if (flat.some(r => r[1] && /FOOD NET/.test(r[1]))) takings = { wb, ws, grid: flat, name };
    else if (flat.slice(0, 12).some(r => r.some(c => /CASH RATE/.test(c)))) tips = { wb, ws, grid: flat, name };
  }
  if (!takings && !tips) {
    tell(`Couldn't find the week ending ${data.weekEnding} in any open file.\n\nOpen the TAKINGS and DAILY TIPS files in Excel. If the week's tab isn't made yet, make it as usual first.`);
    return 'no tab';
  }

  const plan = [], problems = [], missing = [];
  let same = 0;   // cells that already hold Voucher Desk's number
  const cellNow = (ws, addr) => { const r = ws.ranges[addr]; return { formula: String(r.formula() == null ? '' : r.formula()), value: r.value() }; };
  const want = (book, addr, val, what) => {
    const now = cellNow(book.ws, addr);
    if (now.formula.startsWith('=')) { problems.push(`${what}: ${addr} has a formula, left alone`); return; }
    const empty = now.value === '' || now.value == null;
    if (!empty && Math.abs(Number(now.value) - val) < 0.005) { same++; return; }   // already there
    if (!empty) { problems.push(`${what}: ${addr} already says ${now.value}, Voucher Desk says ${val}`); return; }
    plan.push({ book, addr, val, what });
  };

  // 3. TAKINGS: one column per day, one row per line (found by its name in column B).
  let oversAddr = null;
  if (takings) {
    const g = takings.grid;
    let col = -1;
    for (let r = 0; r < 10 && col < 0; r++) for (let c = 2; c < 10; c++) if (g[r][c] && g[r][c].slice(0, 3) === day) { col = c; break; }
    if (col < 0) problems.push(`TAKINGS: couldn't find the ${day} column in ${takings.name}`);
    else {
      const RULES = {
        foodNet: /FOOD NET/, drinksNet: /DRINKS NET/, discount: /^WS ?1 DISCOUNT$/, itDisc: /^ITISON.*DISC/,
        charity: /CHARITY/, giftSold: /VOUCHER SALE/, staffProduce: /STAFF PRODUCE/, depositsPaid: /DEPOSITS? PAID/,
        paidOut: /PAID OUT/, itRev: /^ITISON( REVENUE)?$/, pdq1: /^LESS PDQ 1\b/, pdq2: /^LESS PDQ 2\b/, pdq3: /^LESS PDQ 3\b/,
        pdq4: /^LESS PDQ 4\b/, pdq5: /^LESS PDQ 5\b/, pdq6: /^LESS PDQ 6\b/, pdqRefund: /PDQ REFUND/, pdqTips: /^PDQ TIPS/,
        amex: /^AMEX/, comped: /VOUCHERS.*COMP/, giftRedeemed: /VOUCHERS REDEEMED/, depositRedeemed: /DEPOSIT REDEEMED/,
        cash: /CASH LODGEMENT/, covers: /^COVERS/
      };
      const rowOf = re => g.findIndex(r => re.test(r[1]));
      for (const [k, val] of Object.entries(data.values)) {
        if (!RULES[k] || val == null || val === 0) continue;
        const r = rowOf(RULES[k]);
        if (r < 0) { missing.push(k); continue; }
        want(takings, colName(col) + (r + 1), val, 'TAKINGS ' + g[r][1].toLowerCase());
      }
      const o = rowOf(/OVERS UNDERS/);
      if (o >= 0) {
        oversAddr = colName(col) + (o + 1);
        // It should be a formula (sub total less cash lodgement less closing cash). Once one went missing in a copy.
        if (!cellNow(takings.ws, oversAddr).formula.startsWith('=')) { problems.push(`TAKINGS overs unders: ${oversAddr} has no formula. It may have been deleted, so the sheet won't work out the overs`); oversAddr = null; }
      }
    }
  }

  // 4. DAILY TIPS: one row per day; cash AM, cash PM, card AM, card PM side by side under the CASH / CARD headings.
  if (tips) {
    const g = tips.grid;
    const head = g.findIndex(r => r.some(c => c === 'CASH') && r.some(c => c === 'CARD'));
    const cashCol = head < 0 ? -1 : g[head].indexOf('CASH'), cardCol = head < 0 ? -1 : g[head].indexOf('CARD');
    const sub = head < 0 ? [] : g[head + 1];
    const ok = cashCol > 0 && cardCol === cashCol + 2 && /^AM/.test(sub[cashCol]) && /^PM/.test(sub[cashCol + 1]) && /^AM/.test(sub[cardCol]) && /^PM/.test(sub[cardCol + 1]);
    const row = g.findIndex((r, i) => i > head && r[1] && r[1].slice(0, 3) === day);
    if (!ok || row < 0) problems.push(`DAILY TIPS: couldn't find the ${day} row or the cash/card columns in ${tips.name}`);
    else {
      const t = data.tips;
      [['amCash', 0, 'cash AM'], ['pmCash', 1, 'cash PM'], ['amCard', 2, 'card AM'], ['pmCard', 3, 'card PM']].forEach(([k, i, what]) => {
        if (t[k] != null && t[k] !== 0) want(tips, colName(cashCol + i) + (row + 1), t[k], 'TIPS ' + what);
      });
    }
  }

  // 5. Check with the person, then fill.
  const where = [takings && `TAKINGS, tab ${takings.name}`, tips && `DAILY TIPS, tab ${tips.name}`].filter(Boolean).join('\n');
  let msg = `Fill ${day.toLowerCase()} ${nice}?\n\n${where}\n\n${plan.length} empty ${plan.length === 1 ? 'cell' : 'cells'} to fill.${same ? `\n${same} ${same === 1 ? 'cell already says' : 'cells already say'} the same as Voucher Desk.` : ''}`;
  if (!takings) msg += '\n\nThe TAKINGS file isn\'t open, so only tips will be filled.';
  if (!tips) msg += '\n\nThe DAILY TIPS file isn\'t open, so only takings will be filled.';
  if (missing.length) msg += `\n\nLines not found in the sheet: ${missing.join(', ')}.`;
  if (problems.length) msg += `\n\nLeft alone:\n• ${problems.slice(0, 12).join('\n• ')}${problems.length > 12 ? `\n• and ${problems.length - 12} more` : ''}`;
  if (!plan.length) { tell(msg.replace(/^Fill .*?\?/, `Nothing to fill for ${nice}.`)); return 'nothing'; }
  try { if (tell(msg, ['Cancel', 'Fill']) !== 'Fill') return 'cancelled'; } catch (e) { return 'cancelled'; }

  for (const p of plan) p.book.ws.ranges[p.addr].value = p.val;

  // 6. Excel's own overs/unders should match Voucher Desk's.
  let after = `Filled ${plan.length} ${plan.length === 1 ? 'cell' : 'cells'}. Nothing is saved yet: look it over, then save as usual (⌘S).`;
  if (oversAddr && data.sheetOvers != null) {
    // Excel may not have worked the formulas out yet straight after the typing: ask it to, then give it a moment.
    try { Excel.calculate(); } catch (e) {}
    let v = NaN;
    for (let i = 0; i < 8; i++) { delay(0.5); v = Number(takings.ws.ranges[oversAddr].value()); if (Math.abs(v - data.sheetOvers) < 0.005) break; }
    after += Math.abs(v - data.sheetOvers) < 0.005
      ? `\n\nOvers/unders on the sheet: ${v.toFixed(2)}. Matches Voucher Desk.`
      : `\n\nCareful: the sheet's overs/unders (${oversAddr}) is ${v.toFixed(2)} but Voucher Desk worked out ${data.sheetOvers.toFixed(2)}. Something on the sheet is different. Check before saving.`;
  }
  tell(after);
  return 'filled ' + plan.length;
}
