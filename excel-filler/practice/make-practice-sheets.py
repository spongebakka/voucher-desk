# Two made-up practice workbooks laid out the way Fill Excel looks for things (no real data).
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from datetime import date, timedelta
import os
OUT = os.path.dirname(os.path.abspath(__file__)) + '/'
WEEKS = [date(2026, 12, 13), date(2026, 12, 20), date(2026, 12, 27), date(2027, 1, 3)]
DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']
bold = Font(bold=True); grey = PatternFill('solid', fgColor='EEEEEE'); calc = PatternFill('solid', fgColor='FFF2CC')
tab = lambda d: d.strftime('%d.%m.%y')

LINES = [  # (label, kind) kind: in = typed, f = formula
  ('FOOD NET', 'in'), ('DRINKS NET', 'in'), ('WS1 DISCOUNT', 'in'), ('ITISON £50/£100 DISCOUNT', 'in'),
  ('GROSS TAKINGS', 'f'),
  ('CHARITY', 'in'), ('GIFT VOUCHER SALES', 'in'), ('STAFF PRODUCE', 'in'), ('DEPOSITS PAID', 'in'),
  ('PAID OUT', 'in'), ('ITISON REVENUE', 'in'),
  ('LESS PDQ 1 997', 'in'), ('LESS PDQ 2 610 HOST', 'in'), ('LESS PDQ 3 611', 'in'), ('LESS PDQ 4 612', 'in'), ('LESS PDQ 5 613', 'in'), ('LESS PDQ 6 614', 'in'),
  ('PDQ REFUNDS', 'in'), ('PDQ TIPS', 'in'), ('VOUCHERS COMPED', 'in'), ('GIFT VOUCHERS REDEEMED', 'in'), ('DEPOSIT REDEEMED', 'in'),
  ('WS1 DAILY SUB TOTAL', 'f'), ('WS1 CASH LODGEMENT', 'in'), ('WS1 OVERS UNDERS', 'f'),
  (None, None), ('AMEX', 'in'), ('COVERS', 'in'),
]
wb = openpyxl.Workbook(); wb.remove(wb.active)
for we in WEEKS:
    ws = wb.create_sheet(tab(we))
    ws['B1'] = 'PRACTICE TAKINGS (made-up) · WEEK ENDING ' + tab(we); ws['B1'].font = bold
    ws.column_dimensions['B'].width = 30
    mon = we - timedelta(days=6)
    for i, dname in enumerate(DAYS):
        c = ws.cell(row=3, column=3 + i, value=f"{dname} {(mon + timedelta(days=i)).strftime('%d/%m')}")
        c.font = bold; c.alignment = Alignment(horizontal='center'); ws.column_dimensions[c.column_letter].width = 13
    row = {}
    r = 5
    for label, kind in LINES:
        if label: ws.cell(row=r, column=2, value=label); row[label] = r
        r += 1
    for i in range(7):
        L = openpyxl.utils.get_column_letter(3 + i)
        R = lambda lab: f'{L}{row[lab]}'
        ws[R('GROSS TAKINGS')] = f"=ROUND({R('FOOD NET')}*1.2-{R('WS1 DISCOUNT')}-{R('ITISON £50/£100 DISCOUNT')}+{R('DRINKS NET')}*1.2,2)"
        pdq = '-'.join(R(f'LESS PDQ {n}' + s) for n, s in [(1, ' 997'), (2, ' 610 HOST'), (3, ' 611'), (4, ' 612'), (5, ' 613'), (6, ' 614')])
        ws[R('WS1 DAILY SUB TOTAL')] = (f"=ROUND({R('GROSS TAKINGS')}+{R('CHARITY')}+{R('GIFT VOUCHER SALES')}+{R('STAFF PRODUCE')}+{R('DEPOSITS PAID')}"
            f"-{R('PAID OUT')}-{R('ITISON REVENUE')}-{pdq}+{R('PDQ REFUNDS')}+{R('PDQ TIPS')}-{R('VOUCHERS COMPED')}-{R('GIFT VOUCHERS REDEEMED')}-{R('DEPOSIT REDEEMED')},2)")
        ws[R('WS1 OVERS UNDERS')] = f"=ROUND({R('WS1 DAILY SUB TOTAL')}-{R('WS1 CASH LODGEMENT')},2)"
        for lab in ('GROSS TAKINGS', 'WS1 DAILY SUB TOTAL', 'WS1 OVERS UNDERS'):
            ws[R(lab)].fill = calc; ws[R(lab)].number_format = '0.00'
    for lab in ('GROSS TAKINGS', 'WS1 DAILY SUB TOTAL', 'WS1 OVERS UNDERS'): ws.cell(row=row[lab], column=2).font = bold
wb.active = 1
wb.save(OUT + 'PRACTICE TAKINGS.xlsx')

wb = openpyxl.Workbook(); wb.remove(wb.active)
FULL = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY']
for we in WEEKS:
    ws = wb.create_sheet(tab(we))
    ws['B1'] = 'PRACTICE DAILY TIPS (made-up) · WEEK ENDING ' + tab(we); ws['B1'].font = bold
    ws['B2'] = 'CASH RATE'; ws['C2'] = 1
    ws.column_dimensions['B'].width = 16
    ws['C4'] = 'CASH'; ws['E4'] = 'CARD'; ws['G4'] = 'TOTAL'
    for c, t in zip('CDEF', ['AM', 'PM', 'AM', 'PM']): ws[f'{c}5'] = t
    for c in 'CDEFG': ws[f'{c}4'].font = bold; ws[f'{c}5'].font = bold; ws.column_dimensions[c].width = 11
    for i, d in enumerate(FULL):
        r = 6 + i; ws[f'B{r}'] = d; ws[f'G{r}'] = f'=SUM(C{r}:F{r})'; ws[f'G{r}'].fill = calc
wb.active = 1
wb.save(OUT + 'PRACTICE DAILY TIPS.xlsx')
print('ok')
