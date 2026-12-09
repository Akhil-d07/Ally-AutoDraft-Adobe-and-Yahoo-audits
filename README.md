## Setup (one-time)

1. **Clone this repo.**
2. Confirm **`lib/xlsx.full.min.js`** is present in the folder (it's the
   [SheetJS](https://sheetjs.com) library, used to read `reference-data.xlsx`
   in the browser). It's committed to the repo, so cloning is all that's
   needed — nothing to separately download.
3. In Chrome or Edge, go to **`chrome://extensions`**.
4. Toggle **Developer mode** on (top right).
5. Click **Load unpacked** and select this folder (the one containing
   `manifest.json`).
6. Click the toolbar icon — the tool opens as its own **floating window**
   (not a dropdown), so it stays open while you work on the auditor page in
   another tab or window. Clicking the icon again just refocuses the same
   window instead of opening a second one.

---

**A11y Auto Drafter** — created by **Akhil**
GitHub: https://github.com/Akhil-d07/Ally-AutoDraft-Adobe-and-Yahoo-audits

## What's new in 2.8.0

- **Screen Name auto-correct (all types).** On the Summary Update tab, *Fix the Screen Name from the Page field* is ticked by default. On Update, the Screen Name in the Summary **and** the "Screen Name:" line in Details are replaced with the Page name read from the auditor. A small in-tool popup warns you (OK / Keep original, or Turn off when you tick the box). Untick it and a mismatch is only reported.
- **Screenshots (Automation tab).** Click the paste area (or just press Ctrl+V on the tab) to add a screenshot; *Add another screenshot* for more. At **Log Issue** they are attached in the auditor and each one is named exactly the initial summary (the automation title, before the Accessibility wrapping), both the file name and the Name field. If an upload fails, the screenshots stay in the tool.
- **Severity follows reference-data.xlsx.** The Severity label is checked against the sheet (Type "Severity": Impact -> SeverityN_Accessibility), including Resize/Reflow (1.4.4, 1.4.10, 1.4.12). A difference is shown as an error and *Correct* changes it. Upload your own sheet on the Automation tab to change the source.
- **Fixed descriptions from a sheet.** Settings -> Data -> *Descriptions* (columns **Summary** and **Description**). The Description is matched on the initial summary and filled in; a match also ticks *Add a Description*. Edit, add, import and export in Settings. This replaces the old word-match / rewrite pattern and the Standard wording card.
- **Trailing colon in Remediation Recommendation** is detected more reliably (trailing spaces, non-breaking or zero-width characters, full-width colons, Windows line endings, no Resource Link after it).
- **Grammar section removed** (tab, Settings and the grammar files).
- **Cleaner UI:** *Get Data + Update* is the one main button; Settings is white-on-blue like the other controls and every Settings control fits the tool width.
- **Only one copy of the tool** (icon click or keyboard shortcut, side panel or window): a newer copy closes itself and the open one is brought to the front, including a copy that is minimized to the taskbar.

## What's new in 2.5.0

- **Grammar check always works.** Built-in rules (typos, repeated words, a/an, "does not announces", spacing, capitals) run on every Get Data with no setup. Chrome's AI is now an optional extra. Use "Words to never flag" for names and jargon.
- **Edit the Manual Results data in the tool.** On the Manual Results tab: *Edit this entry*, *Add new entry*, delete, and *Revert to original*. *Import / export / reset* takes an Excel or CSV (columns: `checkpoint`, `expected_results`, `actual_results`; a matching checkpoint is corrected, a new one is added) and exports everything to Excel. Your changes are saved on this computer and layered over the bundled `data.js`, so updating the extension never loses them.
- **Summary Update:** *Get Data + Update* in one click; a red/green *Sanity* banner; *Standard wording (Manual Results)* card for the checkpoint on the page, with a match %; *Quick setup* (Project + Device Type in one pick, remembered); optional *Issue queue* (paste page URLs; the tool opens each, loads it, and moves on when Sanity is clean).

## What's new in 2.6.0

- **Settings (gear button, top right):** Grammar on/off and "Words to never flag", Default setup (Project + Device Type used when the tool opens), and Data editors for **Manual Results** and **Automation issues** (edit, add, delete, revert, import/export Excel/CSV). The Quick setup row and the in-tab grammar options were moved here to keep the tabs clean.
- **One window only:** clicking the extension icon now always focuses the existing tool window (even after Chrome has put the extension to sleep) and only opens a new one when none exists.

## What's new in 2.7.0

- **Side panel (default):** the tool now opens docked beside the page and no longer drops behind Chrome when you click the auditor. Prefer the old floating window? Settings -> Where the tool opens.
- **Desktop Web Attachments check** now finds the attachments area from its "Attachments" label wherever it sits, and recognises the attached files on the real page.
- **Grammar:** built-in rule suggestions appear immediately; Chrome AI refines them in the background with a 2-minute limit and clear status (no more stuck "Downloading… 100%").
- **Clear for next issue** is on by default (Settings -> After each issue): after a clean Update the form is cleared for the next issue.
