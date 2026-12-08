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

## Grammar check (Summary Update tab)

After **Get Data**, the Summary title, the Description (when its box is ticked) and the sentences in
**Steps to reproduce**, **Expected results** and **Actual results** are checked
with Chrome's built-in, on-device AI. No API key, and the text never leaves the computer.
Suggestions show the changed words; nothing is applied until you click **Apply** (or **Apply all**).
Step numbers and element bullets ("- Search button") are never sent or changed.
Applied fixes are written to the page when you click **Update**.

* Needs a recent Chrome with built-in AI available. If it isn't, the tool says so and works as before.
* The model is a few GB and is downloaded once, only when you click **Check again**
  (Get Data never starts the download itself).
* Quoted text, numbers, URLs and names like TalkBack/NVDA are protected: a correction that changes them is discarded.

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
