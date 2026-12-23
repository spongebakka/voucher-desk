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
  const tell = testing ? ((t, b) => { console.log(t + '\n'); return (b || ['OK']).slice(-1)[0]; }) : say;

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

  // 2. Find the week's tab in each open workbook. Tabs are named by the week-ending Sunday, typed by hand:
  // "13.12.26", "13.9.26", "1.03.26" and "18.01.26 " (with a space) all count, so the names are read as dates.
  const weekOf = n => {
    const m = String(n).trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/);
    if (!m) return null;
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3], t = Date.UTC(y, +m[2] - 1, +m[1]);
    return new Date(t).getUTCDate() === +m[1] ? t : null;
  };
  const target = weekOf(data.weekEnding);
  const kindOf = flat => flat.some(r => r[1] && /FOOD NET/.test(r[1])) ? 'takings'
    : flat.slice(0, 12).some(r => r.some(c => /CASH RATE/.test(c))) ? 'tips' : null;
  const readGrid = ws => ws.ranges['A1:Q70'].value().map(r => r.map(norm));
  const LABEL = { takings: 'TAKINGS', tips: 'DAILY TIPS' };
  const found = {};   // takings / tips: { wb, ws, grid, name } or, with no tab for this week yet, { wb, grid, from: last week's tab }
  for (const wb of Excel.workbooks()) {
    if (testing && argv[1] && !String(wb.name()).includes(argv[1])) continue;   // tests only touch the test copies
    let names; try { names = wb.worksheets.name(); } catch (e) { continue; }
    const weeks = names.map(n => ({ n, t: weekOf(n) })).filter(w => w.t != null).sort((a, b) => b.t - a.t);
    if (!weeks.length) continue;
    const here = weeks.find(w => w.t === target), before = weeks.find(w => w.t < target);
    const look = here || before || weeks[0];
    let ws, grid; try { ws = wb.worksheets.byName(look.n); grid = readGrid(ws); } catch (e) { continue; }
    const k = kindOf(grid);
    if (!k || (found[k] && (found[k].ws || !here))) continue;
    found[k] = here ? { wb, ws, grid, name: here.n } : { wb, grid, from: before ? { ws, name: before.n } : null };
  }
  if (!found.takings && !found.tips) {
    tell('Open the TAKINGS and DAILY TIPS files in Excel first, then press Fill Excel again.');
    return 'not open';
  }

  // 2b. No tab for this week yet: offer to make it from last week's, the way it's done by hand.
  const made = [], notes = [];
  const toMake = ['takings', 'tips'].filter(k => found[k] && !found[k].ws && found[k].from);
  if (toMake.length) {
    let ok = false;
    try {
      ok = tell(`There's no tab for the week ending ${data.weekEnding} yet.\n\nMake it from last week's?\n${toMake.map(k => `• ${LABEL[k]}: a copy of ${found[k].from.name.trim()}`).join('\n')}\n\n`
        + `It copies last week's tab, puts in this week's dates and empties last week's numbers. Formulas and staff names stay as they are.`, ['Not now', 'Make it']) === 'Make it';
    } catch (e) {}
    if (ok) for (const k of toMake) {
      try { found[k] = makeWeek(found[k], k); made.push(LABEL[k]); }
      catch (e) { notes.push(`Couldn't make the new tab in ${LABEL[k]} (${e.message || e}). Make it by hand, then press Fill Excel again.`); }
    }
  }
  if (made.length) {
    notes.unshift(`Made the tab ${data.weekEnding} in ${made.join(' and ')}.`);
    if (made.includes('DAILY TIPS')) notes.push('Check the staff list on the new tips tab: it\'s last week\'s.');
    const prev = found.tips && found.tips.from ? weekOf(found.tips.from.name) : null;
    if (made.includes('DAILY TIPS') && prev != null && new Date(prev).getUTCMonth() !== new Date(target).getUTCMonth()) {
      notes.push(`${new Date(prev).toLocaleString('en-GB', { month: 'long', timeZone: 'UTC' })} has finished: make its TRONC tab as usual.`);
    }
  }
  const takings = found.takings && found.takings.ws ? found.takings : null;
  const tips = found.tips && found.tips.ws ? found.tips : null;
  if (!takings && !tips) {
    tell(`There's no tab for the week ending ${data.weekEnding}, so nothing was filled.${notes.length ? '\n\n' + notes.join('\n') : ''}\n\nMake the week's tab, then press Fill Excel again.`);
    return 'no tab';
  }

  // Copies last week's tab, names it after this week, puts in the dates and clears what was typed.
  // Typed means a number, or a sum of numbers typed as a formula (=11+18.5). Formulas that use other cells stay.
  function makeWeek(e, k) {
    const wb = e.wb, src = e.from.ws, before = wb.worksheets.name();
    let err = null;
    for (const copy of [() => Excel.copyWorksheet(src, { after: src }), () => src.copyWorksheet({ after: src })]) {
      try { copy(); err = null; break; } catch (x) { err = x; }
    }
    const fresh = wb.worksheets.name().filter(n => !before.includes(n));
    if (fresh.length !== 1) throw err || new Error('Excel didn\'t make the copy');
    wb.worksheets.byName(fresh[0]).name = data.weekEnding;
    const ws = wb.worksheets.byName(data.weekEnding);   // found again by its new name
    const g = e.grid;
    const F = ws.ranges['A1:BZ150'].formula();
    const dayIx = t => ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].indexOf(String(t).slice(0, 3));
    const dateOf = i => { const d = new Date(target - (6 - i) * 864e5); return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()]; };
    const dates = [];   // [row, col, weekday]
    let start;
    if (k === 'takings') {
      const dayRow = g.findIndex((r, i) => i < 10 && r.filter((c, j) => j >= 2 && dayIx(c) >= 0).length >= 5);
      if (dayRow < 0) throw new Error('no day names at the top');
      start = dayRow + 2;   // the dates are on the row under the day names
      g[dayRow].forEach((c, j) => { if (j >= 2 && dayIx(c) >= 0) dates.push([dayRow + 1, j, dayIx(c)]); });
    } else {
      const head = g.findIndex(r => r.some(c => c === 'CASH') && r.some(c => c === 'CARD'));
      if (head < 0) throw new Error('no CASH and CARD headings');
      start = head + 1;
      const cashCol = g[head].indexOf('CASH'), seen = {};
      if (cashCol > 2) for (let r = head + 1; r < Math.min(head + 14, g.length); r++) {   // a date beside each day name, left of the tips
        const i = dayIx(g[r][1]);
        if (i >= 0 && !seen[i]) { seen[i] = 1; dates.push([r, 2, i]); }
      }
    }
    const typed = f => typeof f === 'number' || /^\s*-?£?[\d,]*\.?\d+%?\s*$/.test(f) || /^=[\d\s.+\-*/()]*\d[\d\s.+\-*/()]*$/.test(f);
    for (let r = start; r < F.length; r++) {
      let run = -1;
      for (let c = 2; c <= F[r].length; c++) {
        const t = c < F[r].length && typed(F[r][c]);
        if (t && run < 0) run = c;
        if (!t && run >= 0) {
          const addr = `${colName(run)}${r + 1}:${colName(c - 1)}${r + 1}`;
          try { Excel.clearContents(ws.ranges[addr]); } catch (x) { ws.ranges[addr].value = ''; }
          run = -1;
        }
      }
    }
    for (const [r, c, i] of dates) {
      const f = String(F[r][c] == null ? '' : F[r][c]);
      if (!f.trim() || /^=.*[A-Z]+\$?\d/i.test(f)) continue;   // no date there, or worked out from another date: leave it
      const [y, m, d] = dateOf(i), cell = ws.ranges[colName(c) + (r + 1)];
      try { cell.value = new Date(y, m, d); } catch (x) { cell.value = (Date.UTC(y, m, d) - Date.UTC(1899, 11, 30)) / 864e5; }
    }
    // "W.E 13.12.26" at the top (and any other heading with last week's date) → this week.
    for (let r = 0; r < start && r < F.length; r++) for (let c = 0; c < F[r].length; c++) {
      const f = F[r][c];
      if (typeof f !== 'string' || f.startsWith('=')) continue;
      const nf = f.replace(/\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g, x => weekOf(x) === weekOf(e.from.name) ? data.weekEnding : x);
      if (nf !== f) ws.ranges[colName(c) + (r + 1)].value = nf;
    }
    try { Excel.activateObject(ws); } catch (x) { try { ws.activate(); } catch (y) {} }
    return { wb, ws, grid: readGrid(ws), name: data.weekEnding, from: e.from };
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
  let msg = `${notes.length ? notes.join('\n') + '\n\n' : ''}Fill ${day.toLowerCase()} ${nice}?\n\n${where}\n\n${plan.length} empty ${plan.length === 1 ? 'cell' : 'cells'} to fill.${same ? `\n${same} ${same === 1 ? 'cell already says' : 'cells already say'} the same as Voucher Desk.` : ''}`;
  const why = k => found[k] ? `${LABEL[k]} has no tab for the week ending ${data.weekEnding}` : `The ${LABEL[k]} file isn't open`;
  if (!takings) msg += `\n\n${why('takings')}, so only tips will be filled.`;
  if (!tips) msg += `\n\n${why('tips')}, so only takings will be filled.`;
  if (missing.length) msg += `\n\nLines not found in the sheet: ${missing.join(', ')}.`;
  if (problems.length) msg += `\n\nLeft alone:\n• ${problems.slice(0, 12).join('\n• ')}${problems.length > 12 ? `\n• and ${problems.length - 12} more` : ''}`;
  if (!plan.length) { tell(msg.replace(/Fill .*?\?/, `Nothing to fill for ${nice}.`)); return 'nothing'; }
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
