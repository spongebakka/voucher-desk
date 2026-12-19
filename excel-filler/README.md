# Fill Excel (Mac)

Types the night's cash-up from Voucher Desk into the TAKINGS and DAILY TIPS spreadsheets, so nobody types it twice.
Excel does the typing itself, so the files stay exactly as they are: numbers go into empty cells only, formulas are never touched, and nothing is saved until you save.

## Setting it up (once per laptop)

1. Open the **Shortcuts** app. Go to **Shortcuts → Settings → Advanced** and tick **Allow Running Scripts**.
2. Press **+** to make a new shortcut. Name it **Fill Excel**.
3. Search the actions for **Run JavaScript for Mac Automation** and add it.
4. Delete the example code in the box. Open `Fill Excel.js` from this folder, copy all of it and paste it in.
5. Open the shortcut's details (the **i** button) and check **Show in Spotlight** is on. Optional: **Add Keyboard Shortcut** (e.g. ⌃⌥⌘F). Some Macs also offer **Pin in Menu Bar** there; newer ones don't.
6. Close the window. It saves itself.

The first time it runs, the Mac asks whether Shortcuts may control Microsoft Excel. Press **OK**.

When `Fill Excel.js` changes, paste the new version into the shortcut's code box (⌘A, then paste).

If Shortcuts isn't allowed on the laptop, use **Script Editor**:
1. Make a new script and set the language to **JavaScript** (top left).
2. Paste in `Fill Excel.js`.
3. Use **File → Export…**, set File Format to **Application**, and save it as **Fill Excel** on the Desktop.

## Every night

1. Open the TAKINGS and DAILY TIPS files in Excel as usual.
2. In Voucher Desk, finish the **Cash-up** page and press **Save and fill Excel**. It saves, copies the numbers and starts the **Fill Excel** shortcut. The first time, Chrome asks to open Shortcuts: tick **Always allow** and press **Open**. (The shortcut must be called exactly **Fill Excel**.)
3. If nothing starts: press **⌘ Space**, type **Fill Excel** and press **Enter**. The numbers are already copied.
4. New week and nobody has made its tab yet? It asks **Make it from last week's?** Press **Make it**. It copies last week's tab, names it after this Sunday, puts in the new dates and empties last week's numbers (formulas stay). Check the staff list on the new tips tab. The month's TRONC tab is still made by hand.
5. It says which tabs and how many cells it will fill, and anything it left alone. Press **Fill**.
6. It checks that the sheet's own overs/unders matches Voucher Desk's. Look over the sheet, then save as usual (⌘S).

## What it will never do

- Write over a number that's already there. It lists those cells and leaves them alone.
- Touch a cell with a formula. (When it makes a new week's tab, it empties only what was typed: numbers and hand sums like `=11+18.5`.)
- Save the file. If anything looks wrong, close the file without saving.
- Run on its own. It only runs when you start it, and only with what you copied from Voucher Desk.

## How it finds the cells

- **The tab:** the week-ending date, like `13.12.26`. Names typed a bit differently still count (`13.9.26`, `1.03.26`, a space at the end).
- **TAKINGS:** the day's column comes from the day names at the top (MON, TUES…). Each line is found by its name in column B, like "LESS PDQ 4" or "AMEX". A new row won't confuse it.
- **DAILY TIPS:** the day's row comes from the day names in column B. Cash AM, cash PM, card AM and card PM go under the CASH and CARD headings.

## Testing a change to it

Only ever on copies of the files, never the real ones:

```
osascript -l JavaScript "Fill Excel.js" cash-up.json -test
```

The second argument limits it to open workbooks whose name contains that text, such as `takings-test.xlsx` and `tips-test.xlsx`. Without the clipboard, `cash-up.json` is what "Copy for the Excel filler" would have copied.

## Practice sheets

`practice/PRACTICE TAKINGS.xlsx` and `practice/PRACTICE DAILY TIPS.xlsx` are made-up workbooks laid out the way Fill Excel looks for things (the real layout with made-up names and numbers: the same line names in column B, the sheet's own sums as formulas, a staff hours grid on the tips sheet). The last tab is 13.12.26, so a cash-up for any later night shows the "Make it from last week's?" step. Use them to try Fill Excel on any Mac without the real files. `practice/make-practice-sheets.py` rebuilds them (`pip install openpyxl`). They hold no real data.
