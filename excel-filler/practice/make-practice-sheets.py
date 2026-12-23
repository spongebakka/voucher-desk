# Two made-up practice workbooks laid out like the real TAKINGS and DAILY TIPS files (no real data: made-up names and numbers).
# The last tab is the week ending 13.12.26, so a cash-up for a later night makes Fill Excel offer to make the new week's tab.
import openpyxl, random
from openpyxl.styles import Font, PatternFill
from openpyxl.utils import get_column_letter as L
from datetime import date, timedelta
import os
OUT = os.path.dirname(os.path.abspath(__file__)) + '/'
random.seed(7)
WEEKS = [(date(2026, 11, 29), '29.11.26'), (date(2026, 12, 6), '6.12.26 '), (date(2026, 12, 13), '13.12.26')]   # hand-typed names, like the real files
bold = Font(bold=True); calc = PatternFill('solid', fgColor='FFF2CC')
DAYCOLS = 'CDEFGHI'
money = lambda lo, hi: round(random.uniform(lo, hi), 2)

# ---------- TAKINGS ----------
# (row, label, typed numbers for a filled day or None)
T = [
  (6, 'WS 1 FOOD NET', lambda: money(1500, 4500)), (7, 'WS 1 DRINKS NET', lambda: money(600, 1800)),
  (9, 'WS 1 DISCOUNT NET', None), (11, 'WS 1 NET', None), (13, 'WS 1 VAT', None),
  (15, 'WS 1 Discount', lambda: f'={money(5, 20)}+{money(5, 30)}'), (16, 'ITISON 50 & 100 voucher Discount', lambda: f'=150+{money(50, 400)}'),
  (17, 'WS 1 FOOD GROSS', None), (18, 'WS 1 DRINKS GROSS', None), (20, 'WS 1 GROSS TAKINGS', None),
  (22, 'Charity £1', None), (23, 'ADD IN-HOUSE VOUCHER SALE', lambda: random.choice([None, 50, 100, 150])),
  (24, 'STAFF PRODUCE PAID IN', None), (25, 'ADD DEPOSITS PAID', None), (26, 'LESS PAID OUT WS1', lambda: random.choice([None, 12.5, 40])),
  (27, 'ITISON REVENUE', lambda: money(100, 400)),
  (28, 'LESS PDQ 1 997', lambda: money(800, 2000)), (29, 'LESS PDQ 2 610 HOST', lambda: money(50, 300)), (30, 'LESS PDQ 3 611', lambda: money(300, 900)),
  (31, 'LESS PDQ 4 612', lambda: money(800, 1800)), (32, 'LESS PDQ 5 613', lambda: money(900, 2500)), (33, 'LESS PDQ 6 614', lambda: money(100, 400)),
  (34, 'PDQ REFUND', None), (35, 'PDQ TIPS', lambda: money(150, 450)), (36, 'AMEX', lambda: money(200, 1200)),
  (37, 'LESS VOUCHERS INHOUSE/ Comped', None), (38, 'LESS VOUCHERS REDEEMED', None), (39, 'LESS DEPOSIT REDEEMED', None),
  (41, 'WS1 DAILY SUB TOTAL', None), (42, 'WS1 CASH LODGEMENT', lambda: money(100, 600)), (43, 'WS1 OVERS UNDERS', None),
  (44, 'WS1 CLOSING CASH', None), (46, 'COVERS', lambda: random.randint(60, 220)), (47, 'AV SPEND', None), (50, 'BAR WASTAGE RECORD', None),
]
SUMS = {9: '={c}15+{c}16/1.2', 11: '=SUM({c}6:{c}7)-{c}9', 13: '={c}20-{c}11', 17: '={c}6*1.2-{c}15-{c}16', 18: '={c}7*1.2', 20: '={c}17+{c}18',
        41: '={c}4+{c}20+{c}22+{c}23+{c}24+{c}25-{c}26-{c}27-{c}28-{c}29-{c}30-{c}31-{c}32-{c}33+{c}34+{c}35-{c}37-{c}38-{c}39',
        43: '={c}41-{c}42-{c}44', 47: '=IFERROR({c}20/{c}46,"")'}
wb = openpyxl.Workbook(); wb.remove(wb.active)
for we, name in WEEKS:
    ws = wb.create_sheet(name)
    ws.column_dimensions['B'].width = 34
    for i, (c, d) in enumerate(zip(DAYCOLS, ['MON', 'TUES', 'WED', 'THU', 'FRI', 'SAT', 'SUN'])):
        ws[f'{c}2'] = d; ws[f'{c}2'].font = bold
        ws[f'{c}3'] = we - timedelta(days=6 - i); ws[f'{c}3'].number_format = 'dd/mm/yy'
        ws.column_dimensions[c].width = 12
    ws['K2'] = 'TOTAL'; ws['K2'].font = bold
    for row, label, typed in T:
        ws[f'B{row}'] = label
        for c in DAYCOLS:
            if row in SUMS:
                ws[f'{c}{row}'] = SUMS[row].format(c=c); ws[f'{c}{row}'].fill = calc
            elif typed and c != 'C':   # Mondays shut
                v = typed()
                if v is not None: ws[f'{c}{row}'] = v
        ws[f'K{row}'] = f'=SUM(C{row}:I{row})' if row != 47 else '=IFERROR(K20/K46,"")'
        if row in SUMS: ws[f'B{row}'].font = bold
wb.active = len(WEEKS) - 1
wb.save(OUT + 'PRACTICE TAKINGS.xlsx')

# ---------- DAILY TIPS ----------
STAFF = ['STAFF A', 'STAFF B', 'STAFF C', 'STAFF D', 'STAFF E', 'STAFF F', 'STAFF G', 'STAFF H']
FULL = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']
SHORT = ['mon', 'tues', 'wed', 'thurs', 'fri', 'sat', 'sun']
FIRST, LAST = 21, 21 + len(STAFF) - 1
wb = openpyxl.Workbook(); wb.remove(wb.active)
for n, (we, name) in enumerate(WEEKS):
    ws = wb.create_sheet(name)
    ws['B2'] = 'PRACTICE RESTAURANT (made-up)'; ws['B2'].font = bold
    ws['G2'] = 'W.E ' + name.strip(); ws['G2'].font = bold
    ws['J3'] = 'NOTES'; ws['K3'] = '**REMEMBER when adding a new person, drag the formulas down again'
    for a, t in {'D7': 'CASH', 'F7': 'CARD', 'I7': 'TOTAL', 'K7': 'AM', 'O7': 'PM'}.items(): ws[a] = t; ws[a].font = bold
    for a, t in zip('DEFGHJKLNOP', ['AM', 'PM', 'AM', 'PM', 'total card', 'HOURS', 'CASH RATE', 'CARD RATE', 'HOURS', 'CASH RATE', 'CARD RATE']): ws[f'{a}8'] = t
    blocks = [3 + 8 * i for i in range(7)]   # each day: AM hours, cash, card, PM hours, cash, card
    for i in range(7):
        r = 9 + i; s = blocks[i]
        ws[f'B{r}'] = SHORT[i]
        ws[f'C{r}'] = we - timedelta(days=6 - i); ws[f'C{r}'].number_format = 'd-mmm'
        if i:   # Mondays shut
            for c in 'DEFG': ws[f'{c}{r}'] = money(10, 120) if c in 'DE' else money(30, 250)
        ws[f'H{r}'] = f'=F{r}+G{r}'; ws[f'I{r}'] = f'=D{r}+E{r}+F{r}+G{r}'
        ws[f'J{r}'] = f'=SUM({L(s)}{FIRST}:{L(s)}{LAST})'; ws[f'N{r}'] = f'=SUM({L(s + 3)}{FIRST}:{L(s + 3)}{LAST})'
        ws[f'K{r}'] = f'=IFERROR(D{r}/J{r},0)'; ws[f'L{r}'] = f'=IFERROR(F{r}/J{r},0)'
        ws[f'O{r}'] = f'=IFERROR(E{r}/N{r},0)'; ws[f'P{r}'] = f'=IFERROR(G{r}/N{r},0)'
        ws[f'{L(s)}18'] = FULL[i]; ws[f'{L(s)}18'].font = bold
        ws[f'{L(s)}19'] = 'AM'; ws[f'{L(s + 3)}19'] = 'PM'
        for k, t in enumerate(['HOURS', 'CASH', 'CARD', 'HOURS', 'CASH', 'CARD']): ws[f'{L(s + k)}20'] = t
        for j in range(len(STAFF)):
            rr = FIRST + j
            if i: ws[f'{L(s - 1)}{rr}'] = f'=B{rr}'
            if i and random.random() < 0.6: ws[f'{L(s)}{rr}'] = random.choice([4, 5, 5.25, 6, 7])
            if i and random.random() < 0.6: ws[f'{L(s + 3)}{rr}'] = random.choice([4, 5, 5.25, 6, 7, 8])
            ws[f'{L(s + 1)}{rr}'] = f'=$K${r}*{L(s)}{rr}'; ws[f'{L(s + 2)}{rr}'] = f'=$L${r}*{L(s)}{rr}'
            ws[f'{L(s + 4)}{rr}'] = f'=$O${r}*{L(s + 3)}{rr}'; ws[f'{L(s + 5)}{rr}'] = f'=$P${r}*{L(s + 3)}{rr}'
    for j, who in enumerate(STAFF): ws[f'B{FIRST + j}'] = who
    ws['BK20'] = 'TRONC TOTALS'; ws['BL20'] = 'CASH'; ws['BM20'] = '=G2'
    for j in range(len(STAFF)):
        rr = FIRST + j
        ws[f'BK{rr}'] = f'=B{rr}'
        ws[f'BL{rr}'] = '=' + '+'.join(f'{L(s + 1)}{rr}+{L(s + 4)}{rr}' for s in blocks)
        ws[f'BM{rr}'] = '=' + '+'.join(f'{L(s + 2)}{rr}+{L(s + 5)}{rr}' for s in blocks)
    ws.column_dimensions['B'].width = 30
    if name == '29.11.26':   # a month's TRONC tab that points at its weeks, made by hand (Fill Excel leaves these alone)
        t = wb.create_sheet("NOV'26 TRONC")
        t['A1'] = 'NOVEMBER TRONC (made-up)'; t['A1'].font = bold
        t['C3'] = 'W.E 29.11.26'
        for j in range(len(STAFF)):
            t[f'A{4 + j}'] = f"='29.11.26'!BK{FIRST + j}"; t[f'B{4 + j}'] = f"='29.11.26'!BL{FIRST + j}"
wb.active = len(wb.sheetnames) - 1
wb.save(OUT + 'PRACTICE DAILY TIPS.xlsx')
print('ok')
