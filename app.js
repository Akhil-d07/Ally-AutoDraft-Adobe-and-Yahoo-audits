// Adobe Data Shortcut — browser version
// Reads from APP_DATA (see data.js). No build step, no network calls.

(function () {
  "use strict";

  const state = {
    mode: "DATA", // DATA | TEMPLATE
  };

  const els = {};

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    els.tabs = document.querySelectorAll(".tab-btn");
    els.content = document.getElementById("content");

    // Tabs follow the WAI-ARIA tabs pattern: roving tabindex, aria-selected,
    // arrow keys / Home / End move between tabs.
    const tabList = Array.from(els.tabs);
    function activateTab(btn, moveFocus) {
      state.mode = btn.dataset.mode;
      const sb = document.getElementById("settings-btn");
      if (sb) sb.removeAttribute("aria-current");
      const hb0 = document.getElementById("help-btn");
      if (hb0) hb0.removeAttribute("aria-current");
      tabList.forEach((b) => {
        const on = b === btn;
        b.classList.toggle("active", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
        b.tabIndex = on ? 0 : -1;
      });
      els.content.setAttribute("aria-labelledby", btn.id);
      if (moveFocus) btn.focus();
      render();
    }
    const settingsBtn = document.getElementById("settings-btn");
    let modeBeforeSettings = "DATA";
    if (settingsBtn) {
      settingsBtn.addEventListener("click", () => {
        if (state.mode !== "SETTINGS") modeBeforeSettings = state.mode;
        state.mode = "SETTINGS";
        tabList.forEach((b, i) => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
          b.tabIndex = i === 0 ? 0 : -1;
        });
        settingsBtn.setAttribute("aria-current", "page");
        const hb1 = document.getElementById("help-btn");
        if (hb1) hb1.removeAttribute("aria-current");
        els.content.setAttribute("aria-labelledby", "settings-btn");
        render();
      });
    }
    const helpBtn = document.getElementById("help-btn");
    let modeBeforeHelp = "DATA";
    if (helpBtn) {
      helpBtn.addEventListener("click", () => {
        if (state.mode !== "HELP") modeBeforeHelp = state.mode;
        state.mode = "HELP";
        tabList.forEach((b, i) => {
          b.classList.remove("active");
          b.setAttribute("aria-selected", "false");
          b.tabIndex = i === 0 ? 0 : -1;
        });
        if (settingsBtn) settingsBtn.removeAttribute("aria-current");
        helpBtn.setAttribute("aria-current", "page");
        els.content.setAttribute("aria-labelledby", "help-btn");
        render();
      });
    }
    els.leaveHelp = () => {
      if (modeBeforeHelp === "SETTINGS" && settingsBtn) { settingsBtn.click(); return; }
      const back = tabList.find((b) => b.dataset.mode === modeBeforeHelp) || tabList[0];
      activateTab(back, false);
    };
    els.leaveSettings = () => {
      const back = tabList.find((b) => b.dataset.mode === modeBeforeSettings) || tabList[0];
      activateTab(back, false);
    };
    tabList.forEach((btn, i) => {
      btn.addEventListener("click", () => activateTab(btn, false));
      btn.addEventListener("keydown", (e) => {
        let next = null;
        if (e.key === "ArrowRight") next = tabList[(i + 1) % tabList.length];
        else if (e.key === "ArrowLeft") next = tabList[(i - 1 + tabList.length) % tabList.length];
        else if (e.key === "Home") next = tabList[0];
        else if (e.key === "End") next = tabList[tabList.length - 1];
        if (next) {
          e.preventDefault();
          activateTab(next, true);
        }
      });
    });

    // Version comes from the manifest (single source of truth).
    const versionEl = document.getElementById("app-version");
    if (versionEl && typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getManifest) {
      versionEl.textContent = "v" + chrome.runtime.getManifest().version;
    }
    refreshCounter();

    render();
    loadFolderSheet()
      .catch(() => {})
      .then(() => Promise.all([loadTableEdits("DATA"), loadTableEdits("AUTOMATION"), loadTableEdits("DESCRIPTIONS")]))
      .then(() => { if (state.mode === "DATA") render(); })
      .catch(() => {});
    storageGet("defaultSetup").then(async (d) => {
      if (d && d.device && d.project) {
        await storageSet("deviceTypeSelection", d.device);
        await storageSet("summaryProjectChoice", d.project);
      }
      return ensureDeviceTypeLoaded();
    }).then((loaded) => {
      if (loaded !== "Desktop Web") render();
    });
  }

  // Pulls the value on the line right after a "Screen Name:" header out of an
  // already-written Details block (used by the Summary Update tab, which works
  // off manually-authored issues rather than sheet/live-page lookups).
  function extractScreenNameFromDetails(text) {
    const lines = String(text || "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim().toLowerCase() === "screen name:") {
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].trim()) return lines[j].trim();
        }
      }
    }
    return "";
  }

  // Replaces the value under "Screen Name:" in Details with `name`. Returns { text, changed, old }.
  function replaceScreenNameInDetails(text, name) {
    const lines = String(text || "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim().toLowerCase() === "screen name:") {
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].trim()) {
            const old = lines[j].trim();
            if (old === name) return { text: String(text || ""), changed: false, old };
            const indent = lines[j].match(/^\s*/)[0];
            lines[j] = indent + name;
            return { text: lines.join("\n"), changed: true, old };
          }
        }
      }
    }
    return { text: String(text || ""), changed: false, old: "" };
  }

  // Small in-tool popup (not a browser alert). Closes on a button or Escape.
  // buttons: [{ label, onClick }]; the first button is focused.
  let activePopup = null;
  function showToolPopup({ title, message, buttons }) {
    if (activePopup) activePopup.close();
    const box = document.createElement("div");
    box.className = "tool-popup";
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-label", title);
    const h = document.createElement("div");
    h.className = "tool-popup-title";
    h.textContent = title;
    const m = document.createElement("div");
    m.className = "tool-popup-text";
    m.textContent = message;
    const row = document.createElement("div");
    row.className = "controls-row";
    const previouslyFocused = document.activeElement;
    const close = () => {
      document.removeEventListener("keydown", onKey, true);
      box.remove();
      activePopup = null;
      if (previouslyFocused && previouslyFocused.focus) previouslyFocused.focus();
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(); }
    };
    (buttons || [{ label: "OK" }]).forEach((b, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = i === 0 ? "action-btn" : "copy-btn";
      btn.textContent = b.label;
      btn.addEventListener("click", () => { close(); if (b.onClick) b.onClick(); });
      row.appendChild(btn);
    });
    box.appendChild(h);
    box.appendChild(m);
    box.appendChild(row);
    document.body.appendChild(box);
    document.addEventListener("keydown", onKey, true);
    const first = row.querySelector("button");
    if (first) first.focus();
    activePopup = { close };
    return activePopup;
  }

  function render() {
    backupListeners.length = 0; // Restore buttons from the previous render are gone
    els.content.innerHTML = "";
    if (state.mode === "DATA") renderListMode("DATA");
    else if (state.mode === "TEMPLATE") renderTemplateMode();
    else if (state.mode === "SUMMARY_UPDATE") renderSummaryUpdateMode();
    else if (state.mode === "CSV_SANITY") renderCsvSanityMode();
    else if (state.mode === "JIRA_STATUS") renderJiraStatusMode();
    else if (state.mode === "SETTINGS") renderSettingsMode();
    else if (state.mode === "HELP") renderHelpMode();
  }

  // ---------- Manual mode (list + lookup) ----------

  // ---------- Editable data: Manual Results + Automation issues ----------
  //
  // data.js holds the bundled rows. Anything the user adds / corrects / deletes is kept
  // separately (chrome.storage.local) and layered on top, so a new version of the tool
  // never wipes personal changes:
  //   { added: [row...], edited: { "<id>": {fields...} }, deleted: ["<id>"] }
  const DATA_TABLES = {
    DATA: {
      key: "checkpoint",
      storageKey: "manualDataEdits",
      title: "Manual Results",
      exportName: "manual-results.xlsx",
      fields: [
        { key: "checkpoint", label: "Checkpoint", placeholder: "e.g. 1.4.3 - Text contrast is insufficient" },
        { key: "expected_results", label: "Expected Results", multiline: true },
        { key: "actual_results", label: "Actual Results", multiline: true },
      ],
      aliases: { title: "checkpoint", expected: "expected_results", expectedresult: "expected_results", actual: "actual_results", actualresult: "actual_results" },
    },
    AUTOMATION: {
      key: "automation_title",
      storageKey: "automationDataEdits",
      title: "Automation issues",
      exportName: "automation-issues.xlsx",
      fields: [
        { key: "automation_title", label: "Automation title (as shown on the audit page)", placeholder: "e.g. Buttons must have discernible text" },
        { key: "modified_alternative", label: "Modified title" },
        { key: "expected_results", label: "Expected Results", multiline: true },
        { key: "actual_results", label: "Actual Results", multiline: true },
        { key: "recommendation_to_fix", label: "Remediation Recommendation", multiline: true },
      ],
      aliases: { title: "automation_title", modified: "modified_alternative", modifiedtitle: "modified_alternative", expected: "expected_results", expectedresult: "expected_results", actual: "actual_results", actualresult: "actual_results", recommendation: "recommendation_to_fix", remediation: "recommendation_to_fix" },
    },
  };
  DATA_TABLES.DESCRIPTIONS = {
    key: "summary",
    storageKey: "descriptionDataEdits",
    title: "Descriptions",
    exportName: "descriptions.xlsx",
    fields: [
      { key: "summary", label: "Summary (the initial summary on the page)" },
      { key: "description", label: "Description", multiline: true },
    ],
    aliases: { initialsummary: "summary", title: "summary" },
  };
  let universalFlash = "";
  const tableState = {};
  function tstate(name) {
    if (!tableState[name]) {
      tableState[name] = { bundled: JSON.parse(JSON.stringify(APP_DATA[name])), edits: { added: [], edited: {}, deleted: [] }, selected: null, flash: "" };
    }
    return tableState[name];
  }

  function applyTableEdits(name, edits) {
    const st = tstate(name);
    st.edits = { added: (edits && edits.added) || [], edited: (edits && edits.edited) || {}, deleted: (edits && edits.deleted) || [] };
    const gone = new Set(st.edits.deleted.map(String));
    const rows = st.bundled.filter((r) => !gone.has(String(r.id))).map((r) => (st.edits.edited[r.id] ? { ...r, ...st.edits.edited[r.id], id: r.id } : r));
    APP_DATA[name] = rows.concat(st.edits.added);
  }
  // ---- The sheet file kept in the extension folder -------------------------------------------
  // Put "a11y-drafter-sheet.xlsx" (tabs: Manual Results, Automation, Descriptions) next to
  // manifest.json. It is read every time the tool opens and becomes the base data. When the file
  // has changed since last time, the old per-row edits are dropped (the file is the master) and
  // only descriptions/entries you added that are not in the file yet are kept.
  const FOLDER_SHEET = "a11y-drafter-sheet.xlsx";
  const fnv = (u8) => { let h = 2166136261; for (let i = 0; i < u8.length; i++) { h ^= u8[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16) + ":" + u8.length; };
  async function loadFolderSheet() {
    if (typeof XLSX === "undefined" || typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.getURL) return;
    let buf;
    try {
      const res = await fetch(chrome.runtime.getURL(FOLDER_SHEET), { cache: "no-store" });
      if (!res.ok) return;
      buf = await res.arrayBuffer();
    } catch (e) { return; }
    let wb;
    try { wb = XLSX.read(buf, { type: "array" }); } catch (e) { return; }
    const hash = fnv(new Uint8Array(buf));
    const prev = await storageGet("folderSheetHash");
    const changed = !prev || prev.hash !== hash;
    for (const sheetName of wb.SheetNames) {
      const name = tableForSheetName(sheetName);
      if (!name) continue;
      const cfg = DATA_TABLES[name];
      const seen = new Set();
      const rows = [];
      tableRowsFromSheet(name, XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: "" })).forEach((r) => {
        const k = normCheckpoint(r[cfg.key]);
        if (!k || seen.has(k)) return;
        seen.add(k);
        const o = { id: rows.length + 1 };
        cfg.fields.forEach((f) => { o[f.key] = r[f.key] != null ? String(r[f.key]) : ""; });
        rows.push(o);
      });
      if (!rows.length) continue;
      APP_DATA[name] = rows;
      delete tableState[name]; // tstate() re-copies the new base
      if (changed) {
        const e = (await storageGet(cfg.storageKey)) || {};
        const keep = (e.added || []).filter((r) => !seen.has(normCheckpoint(r[cfg.key])));
        const base = rows.length;
        await storageSet(cfg.storageKey, { added: keep.map((r, i) => ({ ...r, id: base + 1 + i })), edited: {}, deleted: [] });
      }
    }
    if (changed) await storageSet("folderSheetHash", { hash, when: new Date().toLocaleString() });
  }

  // ---- Linking the sheet file so that saves go straight into it ------------------------------
  // Chrome lets you pick a file once; the tool remembers it and writes to it afterwards without
  // asking again (Chrome may ask to "allow editing" once per browser session).
  const HANDLE_DB = "a11yDrafterHandles";
  function handleDb() {
    return new Promise((resolve, reject) => {
      const rq = indexedDB.open(HANDLE_DB, 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore("h");
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => reject(rq.error);
    });
  }
  async function getLinkedHandle() {
    if (window.__a11yHandleStore) return window.__a11yHandleStore.get(); // test seam
    try {
      const db = await handleDb();
      return await new Promise((resolve) => { const r = db.transaction("h").objectStore("h").get("sheet"); r.onsuccess = () => resolve(r.result || null); r.onerror = () => resolve(null); });
    } catch (e) { return null; }
  }
  async function setLinkedHandle(handle) {
    if (window.__a11yHandleStore) return window.__a11yHandleStore.set(handle); // test seam
    const db = await handleDb();
    await new Promise((resolve, reject) => { const tx = db.transaction("h", "readwrite"); if (handle) tx.objectStore("h").put(handle, "sheet"); else tx.objectStore("h").delete("sheet"); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }
  async function linkSheetFile() {
    if (typeof window.showOpenFilePicker !== "function") throw new Error("This browser cannot link a file.");
    const [handle] = await window.showOpenFilePicker({ multiple: false, types: [{ description: "Excel sheet", accept: { "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": [".xlsx"] } }] });
    if ((await handle.requestPermission({ mode: "readwrite" })) !== "granted") throw new Error("Editing was not allowed.");
    await setLinkedHandle(handle);
    return handle;
  }
  // Writes the current sheets into the linked file. Returns { ok, message }.
  async function writeLinkedSheet() {
    const handle = await getLinkedHandle();
    if (!handle) return { ok: false, linked: false };
    try {
      if ((await handle.queryPermission({ mode: "readwrite" })) !== "granted" && (await handle.requestPermission({ mode: "readwrite" })) !== "granted") {
        return { ok: false, linked: true, message: "Chrome did not allow editing the sheet file." };
      }
      const w = await handle.createWritable();
      await w.write(new Blob([exportUniversalWorkbook()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      await w.close();
      return { ok: true, linked: true, name: handle.name };
    } catch (e) {
      return { ok: false, linked: true, message: e.message };
    }
  }

  async function loadTableEdits(name) {
    tstate(name);
    applyTableEdits(name, await storageGet(DATA_TABLES[name].storageKey));
  }
  let lastWriteResult = { ok: false, linked: false };
  async function saveTableEdits(name, edits) {
    await storageSet(DATA_TABLES[name].storageKey, edits);
    applyTableEdits(name, edits);
    // If a sheet file is linked, the change goes straight into it (no dialog).
    lastWriteResult = await writeLinkedSheet();
  }
  function writeNote() {
    const w = lastWriteResult;
    if (w.ok) return ` Saved into ${w.name}.`;
    if (!w.linked) return " Saved in the tool. Link your sheet file in Settings \u2192 Data \u2192 Shared sheet to save into it as well.";
    return ` Saved in the tool, but the sheet file was not updated: ${w.message || "unknown error"}.`;
  }
  const normCheckpoint = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();
  const nextTableId = (name, extraAdded) => {
    const st = tstate(name);
    return st.bundled.concat(extraAdded || st.edits.added).reduce((m, r) => Math.max(m, Number(r.id) || 0), 0) + 1;
  };

  // Spreadsheet headers are matched loosely: "Expected Results", "expected_results", "Title", ...
  function tableRowsFromSheet(name, rows) {
    const cfg = DATA_TABLES[name];
    const letters = (h) => String(h).toLowerCase().replace(/[^a-z]/g, "");
    const keyOf = (h) => {
      const k = letters(h);
      const f = cfg.fields.find((x) => letters(x.key) === k || letters(x.label) === k);
      return f ? f.key : cfg.aliases[k] || null;
    };
    return rows
      .map((r) => {
        const out = {};
        Object.keys(r).forEach((h) => {
          const k = keyOf(h);
          if (k) out[k] = String(r[h] == null ? "" : r[h]);
        });
        return out;
      })
      .filter((r) => r[cfg.key] && r[cfg.key].trim());
  }

  // Merges imported rows by their title: same title -> corrected, new title -> added.
  function mergeTableRows(name, importedRows) {
    const cfg = DATA_TABLES[name];
    const edits = JSON.parse(JSON.stringify(tstate(name).edits));
    let added = 0, updated = 0, unchanged = 0;
    importedRows.forEach((row) => {
      const hit = APP_DATA[name].find((r) => normCheckpoint(r[cfg.key]) === normCheckpoint(row[cfg.key]));
      const next = {};
      cfg.fields.forEach((f) => { next[f.key] = row[f.key] != null ? row[f.key] : hit ? hit[f.key] || "" : ""; });
      next[cfg.key] = next[cfg.key].trim();
      if (hit) {
        if (cfg.fields.every((f) => (hit[f.key] || "") === next[f.key])) { unchanged++; return; }
        const ai = edits.added.findIndex((r) => String(r.id) === String(hit.id));
        if (ai !== -1) edits.added[ai] = { ...edits.added[ai], ...next };
        else edits.edited[hit.id] = next;
        updated++;
      } else {
        edits.added.push({ id: nextTableId(name, edits.added), ...next });
        added++;
      }
    });
    return { edits, added, updated, unchanged };
  }

  // Replace mode: the table becomes exactly the imported rows (rows missing from the file are
  // removed). Stored as edits on top of the bundled rows, same as everything else.
  function replaceTableRows(name, importedRows) {
    const cfg = DATA_TABLES[name];
    const st = tstate(name);
    const edits = { added: [], edited: {}, deleted: [] };
    const seen = new Set();
    const used = new Set();
    let added = 0, updated = 0, unchanged = 0;
    importedRows.forEach((row) => {
      const k = normCheckpoint(row[cfg.key]);
      if (!k || seen.has(k)) return; // later duplicates of the same title are ignored
      seen.add(k);
      const hit = st.bundled.find((r) => !used.has(String(r.id)) && normCheckpoint(r[cfg.key]) === k);
      const next = {};
      cfg.fields.forEach((f) => { next[f.key] = row[f.key] != null ? String(row[f.key]) : ""; });
      next[cfg.key] = next[cfg.key].trim();
      if (hit) {
        used.add(String(hit.id));
        if (cfg.fields.every((f) => (hit[f.key] || "") === next[f.key])) unchanged++;
        else { edits.edited[hit.id] = next; updated++; }
      } else {
        edits.added.push({ id: nextTableId(name, edits.added), ...next });
        added++;
      }
    });
    st.bundled.forEach((r) => { if (!used.has(String(r.id))) edits.deleted.push(r.id); });
    return { edits, added, updated, unchanged, removed: edits.deleted.length };
  }

  // One workbook, three tabs. A tab is recognised by its name: "Manual Results", "Automation",
  // "Descriptions" (case and spaces don't matter; "Manual", "Automation issues", ... also work).
  const UNIVERSAL_TABS = { DATA: "Manual Results", AUTOMATION: "Automation", DESCRIPTIONS: "Descriptions" };
  function tableForSheetName(sheetName) {
    const t = String(sheetName || "").toLowerCase().replace(/[^a-z]/g, "");
    if (t.indexOf("manual") !== -1) return "DATA";
    if (t.indexOf("automation") !== -1 || t.indexOf("automated") !== -1) return "AUTOMATION";
    if (t.indexOf("description") !== -1) return "DESCRIPTIONS";
    return null;
  }
  function exportUniversalWorkbook() {
    const wb = XLSX.utils.book_new();
    Object.keys(UNIVERSAL_TABS).forEach((name) => {
      const cfg = DATA_TABLES[name];
      const data = APP_DATA[name].map((r) => { const o = {}; cfg.fields.forEach((f) => { o[f.key] = r[f.key] || ""; }); return o; });
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data, { header: cfg.fields.map((f) => f.key) }), UNIVERSAL_TABS[name]);
    });
    return XLSX.write(wb, { bookType: "xlsx", type: "array" });
  }
  // Reads the workbook and applies every recognised tab. Returns one result line per tab.
  async function importUniversalWorkbook(buf, replace) {
    const wb = XLSX.read(buf, { type: "array" });
    const results = [];
    for (const sheetName of wb.SheetNames) {
      const name = tableForSheetName(sheetName);
      if (!name) { results.push({ sheet: sheetName, skipped: true }); continue; }
      const imported = tableRowsFromSheet(name, XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: "" }));
      if (!imported.length) { results.push({ sheet: sheetName, table: name, empty: true }); continue; }
      const m = replace ? replaceTableRows(name, imported) : mergeTableRows(name, imported);
      await saveTableEdits(name, m.edits);
      results.push({ sheet: sheetName, table: name, ...m });
    }
    return results;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function renderListMode(tableName) {
    const rows = APP_DATA[tableName];
    const titleKey = "checkpoint";

    const selectorRow = document.createElement("div");
    selectorRow.className = "selector-row";

    const labelEl = document.createElement("label");
    labelEl.textContent = "Select Checkpoint";
    labelEl.setAttribute("for", "row-select");

    const select = document.createElement("select");
    select.id = "row-select";

    const sorted = [...rows].sort((a, b) => String(a[titleKey]).localeCompare(String(b[titleKey])));
    sorted.forEach((row) => {
      const opt = document.createElement("option");
      opt.value = row.id;
      opt.textContent = row[titleKey];
      select.appendChild(opt);
    });

    const countBadge = document.createElement("div");
    countBadge.className = "count-badge";
    const e = tstate(tableName).edits;
    const customCount = e.added.length + Object.keys(e.edited).length + e.deleted.length;
    countBadge.textContent = `${rows.length} entries` + (customCount ? ` (${customCount} changed by you)` : "");

    selectorRow.appendChild(labelEl);
    selectorRow.appendChild(select);
    selectorRow.appendChild(countBadge);
    els.content.appendChild(selectorRow);

    const fieldsWrap = document.createElement("div");
    fieldsWrap.id = "fields-wrap";
    els.content.appendChild(fieldsWrap);

    select.addEventListener("change", () => {
      tstate(tableName).selected = select.value;
      renderFields(rows.find((r) => String(r.id) === select.value), fieldsWrap);
    });

    if (sorted.length) {
      const sel = tstate(tableName).selected;
      const keep = sel && sorted.find((r) => String(r.id) === String(sel));
      const first = keep || sorted[0];
      select.value = first.id;
      renderFields(rows.find((r) => String(r.id) === String(first.id)), fieldsWrap);
    } else {
      fieldsWrap.innerHTML = '<div class="empty-state">No entries found.</div>';
    }
  }

  // The editor for one table (Settings page): pick an entry, edit / add / delete it,
  // import / export / reset. `redraw()` re-renders the Settings page after a change.
  function buildDataEditor(name, redraw) {
    const cfg = DATA_TABLES[name];
    const st = tstate(name);
    const wrap = document.createElement("details");
    wrap.className = "data-editor";
    wrap.open = st.selected !== null || !!st.flash;
    const sum = document.createElement("summary");
    sum.textContent = `${cfg.title} data (${APP_DATA[name].length} entries)`;
    wrap.appendChild(sum);

    const mk = (text) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "copy-btn";
      b.textContent = text;
      return b;
    };

    const pickRow = document.createElement("div");
    pickRow.className = "inline-row";
    const pickLabel = document.createElement("label");
    pickLabel.textContent = "Entry:";
    pickLabel.className = "aligned-label-col";
    const pick = document.createElement("select");
    pick.className = "inline-select";
    pick.id = `edit-pick-${name}`;
    pickLabel.setAttribute("for", pick.id);
    [...APP_DATA[name]].sort((a, b) => String(a[cfg.key]).localeCompare(String(b[cfg.key]))).forEach((r) => {
      const o = document.createElement("option");
      o.value = r.id;
      o.textContent = String(r[cfg.key]).slice(0, 90);
      pick.appendChild(o);
    });
    if (st.selected !== null && APP_DATA[name].some((r) => String(r.id) === String(st.selected))) pick.value = st.selected;
    pickRow.appendChild(pickLabel);
    pickRow.appendChild(pick);
    wrap.appendChild(pickRow);

    const bar = document.createElement("div");
    bar.className = "controls-row";
    const editBtn = mk("Edit this entry");
    const addBtn = mk("Add new entry");
    bar.appendChild(editBtn);
    bar.appendChild(addBtn);
    wrap.appendChild(bar);

    const status = document.createElement("div");
    status.className = "count-badge";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    wrap.appendChild(status);
    if (st.flash) { setStatus(status, st.flash, false); st.flash = ""; }

    const formWrap = document.createElement("div");
    wrap.appendChild(formWrap);
    const changed = (id) => { st.selected = id != null ? String(id) : null; redraw(); };

    function openForm(row) {
      formWrap.innerHTML = "";
      const card = document.createElement("div");
      card.className = "manual-form";
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", row ? `Edit ${cfg.title} entry` : `Add a ${cfg.title} entry`);
      const inputs = {};
      cfg.fields.forEach((f) => {
        const l = document.createElement("label");
        l.className = "manual-field";
        const sp = document.createElement("span");
        sp.textContent = f.label;
        const el = document.createElement(f.multiline ? "textarea" : "input");
        if (!f.multiline) el.type = "text";
        if (f.placeholder) el.placeholder = f.placeholder;
        el.value = row ? row[f.key] || "" : "";
        l.appendChild(sp);
        l.appendChild(el);
        card.appendChild(l);
        inputs[f.key] = el;
      });
      const btns = document.createElement("div");
      btns.className = "controls-row";
      const save = mk("Save");
      const cancel = mk("Cancel");
      btns.appendChild(save);
      btns.appendChild(cancel);
      let del = null, revert = null;
      if (row) {
        const isAdded = st.edits.added.some((r) => String(r.id) === String(row.id));
        del = mk(isAdded ? "Delete" : "Delete (hide)");
        btns.appendChild(del);
        if (!isAdded && st.edits.edited[row.id]) { revert = mk("Revert to original"); btns.appendChild(revert); }
      }
      card.appendChild(btns);
      formWrap.appendChild(card);
      inputs[cfg.key].focus();

      cancel.addEventListener("click", () => { formWrap.innerHTML = ""; editBtn.focus(); });
      save.addEventListener("click", async () => {
        const values = {};
        cfg.fields.forEach((f) => { values[f.key] = inputs[f.key].value; });
        values[cfg.key] = values[cfg.key].trim();
        if (!values[cfg.key]) { setStatus(status, `${cfg.fields[0].label} can't be empty.`, true); inputs[cfg.key].focus(); return; }
        const dup = APP_DATA[name].find((r) => normCheckpoint(r[cfg.key]) === normCheckpoint(values[cfg.key]) && (!row || String(r.id) !== String(row.id)));
        if (dup) { setStatus(status, "Another entry already has this exact title — edit that one instead.", true); inputs[cfg.key].focus(); return; }
        const edits = JSON.parse(JSON.stringify(st.edits));
        let id;
        if (!row) {
          id = nextTableId(name);
          edits.added.push({ id, ...values });
        } else {
          id = row.id;
          const ai = edits.added.findIndex((r) => String(r.id) === String(row.id));
          if (ai !== -1) edits.added[ai] = { id, ...values };
          else edits.edited[id] = values;
        }
        await saveTableEdits(name, edits);
        st.flash = row ? "Saved." : "Entry added.";
        changed(id);
      });
      if (del) {
        let armed = false;
        del.addEventListener("click", async () => {
          if (!armed) { armed = true; del.textContent = "Click again to confirm"; return; }
          const edits = JSON.parse(JSON.stringify(st.edits));
          const ai = edits.added.findIndex((r) => String(r.id) === String(row.id));
          if (ai !== -1) edits.added.splice(ai, 1);
          else {
            delete edits.edited[row.id];
            if (edits.deleted.map(String).indexOf(String(row.id)) === -1) edits.deleted.push(row.id);
          }
          await saveTableEdits(name, edits);
          st.flash = "Entry deleted.";
          changed(null);
          st.selected = null;
        });
      }
      if (revert) {
        revert.addEventListener("click", async () => {
          const edits = JSON.parse(JSON.stringify(st.edits));
          delete edits.edited[row.id];
          await saveTableEdits(name, edits);
          st.flash = "Reverted to the original.";
          changed(row.id);
        });
      }
    }
    editBtn.addEventListener("click", () => {
      const row = APP_DATA[name].find((r) => String(r.id) === pick.value);
      if (!row) { setStatus(status, "Pick an entry first.", true); return; }
      openForm(row);
    });
    addBtn.addEventListener("click", () => openForm(null));

    const tools = document.createElement("details");
    tools.className = "mini-details";
    const tsum = document.createElement("summary");
    tsum.textContent = "Import / export / reset";
    tools.appendChild(tsum);
    const toolRow = document.createElement("div");
    toolRow.className = "controls-row";
    tools.appendChild(toolRow);

    const exportBtn = mk("Export to Excel");
    exportBtn.addEventListener("click", () => {
      if (typeof XLSX === "undefined") { setStatus(status, "Excel library not loaded.", true); return; }
      const data = APP_DATA[name].map((r) => { const o = {}; cfg.fields.forEach((f) => { o[f.key] = r[f.key] || ""; }); return o; });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data), cfg.title.slice(0, 30));
      const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
      downloadBlob(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), cfg.exportName);
      setStatus(status, `Exported ${data.length} entries. Edit the file in Excel, then use Import to bring the changes back.`, false);
    });
    const importLabel = document.createElement("label");
    importLabel.className = "upload-btn";
    importLabel.textContent = "Import Excel / CSV";
    const importInput = document.createElement("input");
    importInput.type = "file";
    importInput.accept = ".xlsx,.xls,.csv";
    importInput.style.display = "none";
    importLabel.appendChild(importInput);
    importInput.addEventListener("change", async () => {
      const file = importInput.files && importInput.files[0];
      importInput.value = "";
      if (!file) return;
      try {
        if (typeof XLSX === "undefined") throw new Error("Excel library not loaded.");
        const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
        const imported = tableRowsFromSheet(name, XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" }));
        if (!imported.length) throw new Error(`No rows found. The first sheet needs a "${cfg.key}" column.`);
        const m = mergeTableRows(name, imported);
        await saveTableEdits(name, m.edits);
        st.flash = `Imported: ${m.added} added, ${m.updated} corrected, ${m.unchanged} unchanged.`;
        changed(null);
      } catch (err) {
        setStatus(status, "Import failed: " + err.message, true);
      }
    });
    const resetBtn = mk("Reset all my changes");
    let armed = false;
    resetBtn.addEventListener("click", async () => {
      if (!armed) { armed = true; resetBtn.textContent = "Click again to confirm"; return; }
      await saveTableEdits(name, { added: [], edited: {}, deleted: [] });
      st.flash = "All your changes were removed.";
      changed(null);
    });
    toolRow.appendChild(exportBtn);
    toolRow.appendChild(importLabel);
    toolRow.appendChild(resetBtn);
    wrap.appendChild(tools);
    return wrap;
  }

  function renderFields(row, container) {
    container.innerHTML = "";
    if (!row) {
      container.innerHTML = '<div class="empty-state">No data for this selection.</div>';
      return;
    }

    const fieldDefs = [
      { key: "expected_results", label: "Expected Results" },
      { key: "actual_results", label: "Actual Results" },
    ];

    fieldDefs.forEach((def) => {
      container.appendChild(buildFieldBlock(def.label, row[def.key] || ""));
    });
  }

  function buildFieldBlock(label, value) {
    const block = document.createElement("div");
    block.className = "field-block";

    const header = document.createElement("div");
    header.className = "field-header";

    const span = document.createElement("span");
    span.textContent = label;

    const copyBtn = document.createElement("button");
    copyBtn.className = "copy-btn";
    copyBtn.type = "button";
    copyBtn.textContent = "Copy";
    copyBtn.setAttribute("aria-label", `Copy ${label}`);

    header.appendChild(span);
    header.appendChild(copyBtn);

    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.spellcheck = false;
    textarea.setAttribute("aria-label", label);

    copyBtn.addEventListener("click", () => copyToClipboard(textarea.value, copyBtn));

    block.appendChild(header);
    block.appendChild(textarea);
    return block;
  }

  // ---------- Live page extraction (used from the Template tab's Get Data button) ----------

  // Maps keys from the auditor-page extraction (see pageExtractor) onto Template
  // form field keys. summary/impact/defaultSummaryFlag have no obvious home in
  // the Template fields, so they're extracted but intentionally left unmapped.
  // Expected/Actual Results are handled separately via findAutomationMatch().
  // recommendation is deliberately NOT mapped here anymore — Remediation
  // Recommendation now comes from the Automation sheet match's
  // recommendation_to_fix column instead of the live page's #notes field
  // (same reasoning as Expected/Actual Results: the sheet is the source of
  // truth once reviewed, not whatever's currently typed on the page).
  // checkpoint is also NOT mapped to wcagSc — the live Checkpoint dropdown
  // shows Deque's internal granular numbering (e.g. "1.1.1.a Alternative
  // Text (Active Images)"), not the official WCAG SC title. wcagSc is filled
  // separately in enrichFromReference() using the WCAG-JIRA sheet row's Key
  // column instead (e.g. "1.1.1 Non-text Content (Level A)").
  const EXTRACTED_TO_TEMPLATE_MAP = {
    sourceCode: "codeSnippet",
    pageName: "screenName",
  };

  function findAutomationMatch(summaryText) {
    if (!summaryText) return null;
    const norm = (s) => String(s || "").trim().toLowerCase();
    // Sheet titles are often prefixed with a WCAG SC code (e.g. "1.4.3 - " or
    // "1.3.1 f - "), but the live page's Summary field usually isn't — strip
    // that prefix before comparing so both forms match.
    const stripScPrefix = (s) => norm(s).replace(/^\d+(?:\.\d+)*\s*[a-z]?\s*-\s*/, "");
    const target = norm(summaryText);
    return (
      APP_DATA.AUTOMATION.find((row) => {
        const title = norm(row.automation_title);
        return title === target || stripScPrefix(row.automation_title) === target;
      }) || null
    );
  }

  // Runs chrome.scripting.executeScript against the active tab and returns
  // the extracted field values from pageExtractor().
  async function extractFromActivePage() {
    if (!(typeof chrome !== "undefined" && chrome.scripting && chrome.tabs)) {
      throw new Error("Live page reading is only available in the browser extension.");
    }
    const tab = await getTargetTab();
    if (!tab || !tab.id) {
      throw new Error("No active browser tab found \u2014 click on the auditor page, then try again.");
    }

    const results = await injectInPage(tab.id, pageExtractor);
    return results && results[0] ? results[0].result : null;
  }

  // The tool now runs in its own floating window, so "the active tab" means
  // the active tab of the last-focused *normal* browser window (i.e. the
  // auditor's window) rather than this tool window itself.
  async function getTargetTab() {
    try {
      const win = await chrome.windows.getLastFocused({ windowTypes: ["normal"], populate: true });
      const activeTab = win && win.tabs ? win.tabs.find((t) => t.active) : null;
      if (activeTab) return activeTab;
    } catch (e) {
      /* fall through to the query below */
    }
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return tab || null;
  }

  // ---------- Page selectors: the ONE place they live ----------
  //
  // If the auditor page's layout changes, fix it HERE. Every read from / write
  // to the page goes through page-helpers.js (injected before each call),
  // which uses these CSS selectors in order, then — for fields that have one —
  // the visible label text as a best-effort fallback.
  const PAGE_SELECTORS = {
    selectors: {
      summary: ["#summary"],
      details: ["#details"],
      checkpoint: ["#combobox"],
      severity: ["#severity-select"],
      pageField: ["#issue-form > div.modal-content > div:nth-child(12) > div"],
      defaultSummary: ["#default-summary"],
      customDescription: ["#custom-description"],
      notes: ["#notes"],
      // The standard description text on the issue form (Description panel).
      descText: [
        "#issue-form > div.modal-content > fieldset > div.pure-g > div.desc-text.pure-u-3-5",
        "#issue-form div.desc-text",
      ],
      // id looks like issue_elements[<uuid>][source] — the uuid changes per issue.
      sourceCode: ['[id^="issue_elements["][id$="][source]"]'],
    },
    // Visible label text(s) tried when the selectors above find nothing.
    labels: { pageField: ["Page", "Page Name", "Screen Name"] },
    attachments: {
      fieldset: "#issue-more-info > fieldset",
      web: "#issue-more-info > fieldset > div:nth-child(6)",
      native: "#issue-more-info > fieldset > div:nth-child(7)",
      // Each attached file has a thumbnail block with a Name field (id like this).
      files: '[id^="ws-assure-generated-"], .thumb-cage, input.filename, img.image-preview',
    },
  };

  // Drop-in for chrome.scripting.executeScript on the auditor tab: injects
  // page-helpers.js first, then runs `func` with (...args, PAGE_SELECTORS) and
  // returns the usual results array.
  async function injectInPage(tabId, func, args) {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["page-helpers.js"] });
    return chrome.scripting.executeScript({
      target: { tabId },
      func,
      args: [...(args || []), PAGE_SELECTORS],
    });
  }

  // ---------- Undo (Restore previous) + "updated today" counter ----------
  //
  // Before this tool overwrites Summary/Details it saves what was there. Repeat
  // Updates on the SAME issue keep the original: if the page still holds what
  // this tool last wrote, nothing new is saved (and it isn't counted again).
  const BACKUP_KEY = "updateBackup";
  const STATS_KEY = "sessionStats";
  let lastWrittenState = null; // { summary, details } as last written by this tool (trimmed)
  const backupListeners = []; // refresh callbacks for the Restore buttons currently on screen

  function notifyBackupChanged() {
    backupListeners.forEach((fn) => fn());
  }

  function noteWritten(summary, details) {
    lastWrittenState = { summary: String(summary || "").trim(), details: String(details || "").trim() };
  }

  async function backupBeforeWrite(tabId) {
    const res = await injectInPage(tabId, summaryUpdateExtractor);
    const cur = res && res[0] ? res[0].result : null;
    if (!cur) return { isNewIssue: true };
    const same = !!lastWrittenState && cur.summary === lastWrittenState.summary && cur.details === lastWrittenState.details;
    if (same) return { isNewIssue: false };
    await storageSet(BACKUP_KEY, { summary: cur.summary, details: cur.details, at: Date.now() });
    notifyBackupChanged();
    return { isNewIssue: true };
  }

  // "Restore previous" button; onResult(text, isError) reports back to the tab's status line.
  function buildRestoreButton(onResult) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "copy-btn";
    btn.textContent = "Restore previous";
    btn.disabled = true;

    async function refresh() {
      const saved = await storageGet(BACKUP_KEY);
      btn.disabled = !saved;
      btn.title = saved
        ? `Put back the Summary and Details from before the last update (saved ${new Date(saved.at).toLocaleTimeString()}).`
        : "Nothing to restore yet \u2014 available after an Update or Log Issue.";
    }
    backupListeners.push(refresh);
    refresh();

    btn.addEventListener("click", async () => {
      try {
        const saved = await storageGet(BACKUP_KEY);
        if (!saved) return;
        const tab = await getTargetTab();
        if (!tab || !tab.id) throw new Error("No active browser tab found.");
        const res = await injectInPage(tab.id, pageWriter, [saved.summary, saved.details]);
        const out = res && res[0] ? res[0].result : null;
        const ok = !!(out && out.summaryOk && out.detailsOk);
        lastWrittenState = null;
        onResult(
          ok
            ? "Restored the previous Summary and Details on the page. Click Get Data to reload them here."
            : "Couldn't restore \u2014 the Summary or Details field wasn't found on the page.",
          !ok
        );
      } catch (err) {
        onResult("Error restoring: " + err.message, true);
      }
    });
    return btn;
  }

  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  async function refreshCounter() {
    const el = document.getElementById("issue-counter");
    if (!el) return;
    const st = await storageGet(STATS_KEY);
    const n = st && st.date === todayKey() ? st.count : 0;
    el.textContent = `Updated today: ${n}`;
    el.title = `Issues updated today: ${n} (resets at midnight; repeat updates of the same issue count once).`;
  }

  async function bumpTodayCount() {
    const st = await storageGet(STATS_KEY);
    const count = st && st.date === todayKey() ? st.count + 1 : 1;
    await storageSet(STATS_KEY, { date: todayKey(), count });
    refreshCounter();
  }

  // Injected into the auditor page via chrome.scripting.executeScript.
  // Must be fully self-contained — no references to outer-scope variables.
  function pageExtractor(S) {
    const H = window.__A11Y_DRAFTER__; // page-helpers.js, injected just before this runs
    const getVal = (key) => H.val(S, key);
    return {
      summary: getVal("summary"),
      checkpoint: getVal("checkpoint"),
      pageName: getVal("pageField"),
      defaultSummaryFlag: getVal("defaultSummary"),
      description: getVal("customDescription"),
      descText: getVal("descText"), // standard description text from the issue form
      impact: getVal("severity"),
      sourceCode: getVal("sourceCode"),
      recommendation: getVal("notes"),
    };
  }

  // Injected into the auditor page via chrome.scripting.executeScript to write
  // values back in. Must be fully self-contained — no references to outer-scope
  // variables. Uses the native property setter (bypassing React's overridden
  // setter) so frameworks that track input via onChange actually notice the change.
  // Injected into the auditor page: attaches screenshots one at a time and names each one.
  // Self-contained (it runs in the page, not in the popup).
  // files: [{ name, type, dataUrl }]; nameValue: exact text for every Name field.
  // Main route (the one proven to work on the auditor): fire a "paste" event carrying the image on
  // the screenshot drop area (#screenshotUpload-1), wait for the new thumbnail, then rename the
  // newest one (highest ws-assure-generated-N id). Fallbacks if that area or route is missing:
  // a file <input>, the Upload button, a drop on the Attachments area.
  async function pageUploader(files, nameValue, S) {
    const H = window.__A11Y_DRAFTER__;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const group = (H && H.attachments && H.attachments(S, false)) || document;
    const NAME_SEL = '[id^="ws-assure-generated-"]';
    const nameEls = () => Array.prototype.slice.call(document.querySelectorAll(NAME_SEL));
    const newestNameEl = () => {
      let best = null, hi = -1;
      nameEls().forEach((el) => {
        const n = parseInt(el.id.replace("ws-assure-generated-", ""), 10);
        if (!isNaN(n) && n > hi) { hi = n; best = el; }
      });
      return best;
    };
    const setNative = (el, v) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(el, v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    async function waitCount(n, ms) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        if (nameEls().length >= n) return true;
        await sleep(150);
      }
      return nameEls().length >= n;
    }
    // Drop area: the id the auditor uses first, then the usual containers.
    async function findDropArea() {
      const end = Date.now() + 4000;
      let el = null;
      while (Date.now() < end) {
        el = document.querySelector("#screenshotUpload-1") || document.querySelector('[id^="screenshotUpload"]');
        if (el) return el;
        await sleep(250);
      }
      return group.querySelector(".screenshot-cage") || group.querySelector(".screenshot-container") || null;
    }
    const give = (input, file) => {
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
    };
    function viaPaste(area, file) {
      const dt = new DataTransfer();
      dt.items.add(file);
      area.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt }));
      return true;
    }
    function triggerButton() {
      const ok = (c) => /upload|attach|add|browse/i.test((c.getAttribute("aria-label") || "") + " " + (c.textContent || ""))
        && !/delete|remove/i.test((c.getAttribute("aria-label") || "") + " " + (c.className || ""));
      const real = Array.prototype.slice.call(group.querySelectorAll("button, [role=button], a")).find(ok);
      if (real) return real;
      return Array.prototype.slice.call(group.querySelectorAll("label[for]")).find(ok) || null;
    }
    async function viaHook(file) {
      const proto = HTMLInputElement.prototype;
      const orig = proto.click;
      let captured = null;
      proto.click = function () {
        if (this.type === "file") { captured = this; return; }
        return orig.apply(this, arguments);
      };
      try {
        const btn = triggerButton();
        if (!btn) return false;
        btn.click();
        for (let i = 0; i < 10 && !captured; i++) await sleep(150);
        if (!captured) return false;
        give(captured, file);
        return true;
      } finally {
        proto.click = orig;
      }
    }
    function viaDrop(area, file) {
      const dt = new DataTransfer();
      dt.items.add(file);
      ["dragenter", "dragover", "drop"].forEach((t) => area.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt })));
      return true;
    }

    const area = await findDropArea();
    const methods = [];
    let attached = 0, named = 0;
    for (const f of files) {
      const blob = await (await fetch(f.dataUrl)).blob();
      const file = new File([blob], f.name, { type: f.type || blob.type || "image/png" });
      const target = nameEls().length + 1;
      let method = "";
      if (area) { viaPaste(area, file); method = "paste"; await sleep(600); }
      let arrived = area ? await waitCount(target, 6000) : false;
      if (!arrived) {
        const input = group.querySelector('input[type="file"]') || document.querySelector('input[type="file"]');
        if (input) { give(input, file); method += (method ? " + " : "") + "file input"; arrived = await waitCount(target, 6000); }
      }
      if (!arrived && (await viaHook(file))) { method += (method ? " + " : "") + "upload button"; arrived = await waitCount(target, 6000); }
      if (!arrived && (area || group)) { viaDrop(area || group, file); method += (method ? " + " : "") + "drop"; arrived = await waitCount(target, 5000); }
      methods.push(method);
      if (arrived) {
        attached++;
        await sleep(300);
        const el = newestNameEl();
        if (el) { setNative(el, nameValue); named++; }
      }
    }
    return { requested: files.length, attached, named, methods };
  }

  function pageWriter(summaryText, detailsText, S) {
    const H = window.__A11Y_DRAFTER__;
    return {
      summaryOk: H.setValue(S, "summary", summaryText),
      detailsOk: H.setValue(S, "details", detailsText),
    };
  }

  // Injected via chrome.scripting.executeScript for the Summary Update tab.
  // Reads the live Summary + Page fields plus the already-written Details text
  // (as opposed to pageExtractor, which reads the individual issue-authoring
  // fields for a fresh Get Data). Self-contained, same constraint as above.
  function summaryUpdateExtractor(S) {
    const H = window.__A11Y_DRAFTER__;
    const getVal = (key) => H.val(S, key);
    return {
      summary: getVal("summary"),
      pageField: getVal("pageField"),
      details: getVal("details"),
      checkpoint: getVal("checkpoint"),
      impact: getVal("severity"),
      descText: getVal("descText"),
    };
  }

  // ---------- Storage helpers (chrome.storage.local in the extension, localStorage on the web) ----------

  function storageSet(key, value) {
    return new Promise((resolve) => {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ [key]: value }, resolve);
      } else {
        localStorage.setItem(key, JSON.stringify(value));
        resolve();
      }
    });
  }

  function storageGet(key) {
    return new Promise((resolve) => {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get([key], (res) => resolve(res[key] || null));
      } else {
        const raw = localStorage.getItem(key);
        resolve(raw ? JSON.parse(raw) : null);
      }
    });
  }

  function storageRemove(key) {
    return new Promise((resolve) => {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        chrome.storage.local.remove([key], resolve);
      } else {
        localStorage.removeItem(key);
        resolve();
      }
    });
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function refreshExcelStatus(statusEl) {
    const stored = await storageGet("automationExcel");
    statusEl.textContent = stored ? `Stored: ${stored.name}` : "No excel file stored.";
  }

  // ---------- Reference data ----------
  //
  // Two possible sources, in priority order:
  //   1. The file uploaded via the "Upload Excel" button (stored in chrome.storage
  //      as "automationExcel") — this is what gets used if present, so re-uploading
  //      a changed file and clicking Get Data picks it up immediately.
  //   2. The bundled reference sheet ("reference-data.xlsx" or
  //      "referencedata.xlsx" — both are checked), as a fallback if nothing's
  //      been uploaded yet.
  //
  // Sheet columns: Type | Key | Label | Info1 | Info2. Rows are grouped by Type.
  // Types currently used:
  //   WCAG-JIRA               Key=SC title              Label=WCAG_x.x.x-ShortName (for Labels field line 1)
  //   WCAG-AffectedPopulations Key=SC title              Label=affected user population text
  //   Severity                Key=severity name          Label=SeverityN_Accessibility (for Labels field line 2)
  //   Context                 Key=OS/Browser/AT          Label=name, Info1=version
  //   Environment             Key=Platform URL/Auth State Label=default value
  //   Screen name             single row, value in Key column
  // Other types present in the sheet (Product, Customer, AccessibilityAudit,
  // Steps to reproduce, Digital Asset Type) aren't wired to any Template field yet.

  let referenceDataPromise = null;
  let referenceLoadError = null;

  // Call this whenever the uploaded file changes (uploaded or removed) so the
  // next Get Data re-reads from scratch instead of using a stale cached parse.
  function invalidateReferenceDataCache() {
    referenceDataPromise = null;
    referenceLoadError = null;
  }

  function dataUrlToUint8Array(dataUrl) {
    const base64 = dataUrl.split(",")[1] || "";
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function loadReferenceData() {
    if (referenceDataPromise) return referenceDataPromise;
    referenceDataPromise = (async () => {
      if (typeof XLSX === "undefined") {
        referenceLoadError = "xlsx.full.min.js not loaded (check extension/lib/xlsx.full.min.js exists and popup.html references it)";
        return null;
      }
      try {
        const uploaded = await storageGet("automationExcel");
        let buf;
        let source;

        if (uploaded && uploaded.dataUrl) {
          buf = dataUrlToUint8Array(uploaded.dataUrl);
          source = `uploaded file "${uploaded.name}"`;
        } else {
          if (!(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL)) {
            referenceLoadError = "chrome.runtime unavailable (not running as an extension)";
            return null;
          }
          // Tried in order — the bundled filename has changed between
          // versions of this project, so both are checked rather than
          // hardcoding one and silently failing on a 404 if it's the other.
          const candidateNames = ["reference-data.xlsx", "referencedata.xlsx"];
          let resp = null;
          let loadedName = null;
          for (const name of candidateNames) {
            const candidateUrl = chrome.runtime.getURL(name);
            const candidateResp = await fetch(candidateUrl);
            if (candidateResp.ok) {
              resp = candidateResp;
              loadedName = name;
              break;
            }
          }
          if (!resp) {
            referenceLoadError = `Bundled reference sheet not found \u2014 checked for ${candidateNames.join(
              " and "
            )} at the extension root.`;
            return null;
          }
          buf = await resp.arrayBuffer();
          source = `bundled ${loadedName}`;
        }

        const workbook = XLSX.read(buf, { type: "array" });
        const sheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
        const grouped = groupReferenceRows(rows);
        grouped.__source = source;
        return grouped;
      } catch (err) {
        referenceLoadError = "Error parsing reference file: " + err.message;
        console.warn("Reference data failed to load:", err);
        return null;
      }
    })();
    return referenceDataPromise;
  }

  // rows[0] is the header (Type, Key, Label, Info1, Info2); groups the rest by trimmed Type.
  function groupReferenceRows(rows) {
    const byType = {};
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      const type = String(r[0] || "").trim();
      if (!type) continue;
      if (!byType[type]) byType[type] = [];
      byType[type].push({
        key: String(r[1] !== undefined ? r[1] : "").trim(),
        label: String(r[2] !== undefined ? r[2] : "").trim(),
        info1: String(r[3] !== undefined ? r[3] : "").trim(),
        info2: String(r[4] !== undefined ? r[4] : "").trim(),
      });
    }
    return byType;
  }

  function extractScCode(text) {
    const m = String(text || "").match(/(\d+\.\d+\.\d+)/);
    return m ? m[1] : null;
  }

  function lookupByScCode(byType, typeName, scText) {
    const code = extractScCode(scText);
    if (!code) return null;
    const list = byType[typeName] || [];
    return list.find((row) => extractScCode(row.key) === code) || null;
  }

  function lookupByKey(byType, typeName, keyText) {
    const norm = String(keyText || "").trim().toLowerCase();
    if (!norm) return null;
    const list = byType[typeName] || [];
    return list.find((row) => row.key.toLowerCase() === norm) || null;
  }

  // Fills Affected User Population, Labels, OS, Browser, Authentication State, and
  // Platform URL in the Template form using the reference sheet, keyed off the
  // pulled Checkpoint/Impact. Returns { applied, notes } — notes explain misses.
  async function enrichFromReference(form, pageData) {
    const byType = await loadReferenceData();
    if (!byType) {
      return { applied: [], notes: [`Reference data unavailable \u2014 ${referenceLoadError || "unknown reason"}`] };
    }

    const applied = [];
    const notes = [`reference source: ${byType.__source || "unknown"}`];
    const scCode = extractScCode(pageData.checkpoint);

    const popRow = lookupByScCode(byType, "WCAG-AffectedPopulations", pageData.checkpoint);
    const affectedInput = form.querySelector('[data-key="affectedUsers"]');
    if (popRow && affectedInput) {
      affectedInput.value = popRow.label;
      applied.push("affectedUsers");
    } else if (affectedInput) {
      notes.push(`no WCAG-AffectedPopulations row for SC ${scCode || "(none found in Checkpoint text)"}`);
    }

    const wcagRow = lookupByScCode(byType, "WCAG-JIRA", pageData.checkpoint);
    const severityRow = lookupByKey(byType, "Severity", pageData.impact);
    const labelLines = [];
    if (wcagRow) labelLines.push(wcagRow.label);
    else notes.push(`no WCAG-JIRA row for SC ${scCode || "(none found in Checkpoint text)"}`);
    if (severityRow) labelLines.push(severityRow.label);
    else notes.push(`no Severity row matching Impact "${pageData.impact || ""}"`);
    const labelsInput = form.querySelector('[data-key="labels"]');
    if (labelLines.length && labelsInput) {
      labelsInput.value = labelLines.map((l, i) => `${i + 1}. ${l}`).join("\n");
      applied.push("labels");
    }

    // Applicable WCAG Success Criterion: the official SC title (e.g. "1.1.1
    // Non-text Content (Level A)") — this is the WCAG-JIRA row's Key column,
    // NOT the live Checkpoint dropdown's Deque-internal numbering/wording.
    const wcagScInput = form.querySelector('[data-key="wcagSc"]');
    if (wcagRow && wcagScInput) {
      wcagScInput.value = wcagRow.key;
      applied.push("wcagSc");
    } else if (wcagScInput) {
      notes.push(`wcagSc left blank \u2014 no WCAG-JIRA row for SC ${scCode || "(none found in Checkpoint text)"}`);
    }

    const osRow = lookupByKey(byType, "Context", "OS");
    const osInput = form.querySelector('[data-key="os"]');
    if (osRow && osInput) {
      osInput.value = osRow.info1 ? `${osRow.label} (Version: ${osRow.info1})` : osRow.label;
      applied.push("os");
    }

    const browserRow = lookupByKey(byType, "Context", "Browser");
    const browserInput = form.querySelector('[data-key="browser"]');
    if (browserRow && browserInput) {
      browserInput.value = browserRow.info1
        ? `${browserRow.label} (Version: ${browserRow.info1})`
        : browserRow.label;
      applied.push("browser");
    }

    const authRow = lookupByKey(byType, "Environment", "Authentication State");
    const authInput = form.querySelector('[data-key="authState"]');
    if (authRow && authInput) {
      authInput.value = authRow.label;
      applied.push("authState (default)");
    }

    const urlRow = lookupByKey(byType, "Environment", "Platform URL");
    const urlInput = form.querySelector('[data-key="platformUrl"]');
    if (urlRow && urlInput) {
      urlInput.value = urlRow.label;
      applied.push("platformUrl (default)");
    }

    // "Screen name" is a single-row type (the value lives in the Key column
    // itself, not matched against anything) — takes over from whatever the
    // live page's Page Name selector produced.
    const screenNameRow = (byType["Screen name"] || [])[0];
    const screenNameInput = form.querySelector('[data-key="screenName"]');
    if (screenNameRow && screenNameInput) {
      screenNameInput.value = screenNameRow.key;
      applied.push("screenName (from reference sheet)");
    } else if (screenNameInput && !screenNameInput.value) {
      notes.push("no Screen name row found in reference sheet");
    }

    return { applied, notes };
  }

  // ---------- Device Type / Native app context helpers ----------
  //
  // Device Type is a shared selection (persisted via chrome.storage) shown on
  // both the Automation Template tab and the Summary Update tab. It filters
  // which report format is needed:
  //   Desktop Web / Android Web / iOS Web -> existing Web-audit behavior
  //   Android Native / iOS Native          -> no automation exists; Environment/
  //                                           Context comes from a manually
  //                                           filled + locked "Native App
  //                                           Context" block instead of the
  //                                           Excel-driven Platform URL/OS/Browser
  //                                           fields.

  const DEVICE_TYPES = ["Desktop Web", "Android Web", "iOS Web", "Android Native", "iOS Native"];
  const NATIVE_DEVICE_TYPES = ["Android Native", "iOS Native"];
  // Automation only ever runs against Web audits — there's no automation
  // tooling for native apps — so its Device Type dropdown omits the Native
  // options entirely rather than offering them and then blocking on them.
  // The Summary Update (manual) tab keeps all 5, since native issues are
  // authored manually there.
  const WEB_DEVICE_TYPES = ["Desktop Web", "Android Web", "iOS Web"];

  function isNativeDeviceType(deviceType) {
    return NATIVE_DEVICE_TYPES.indexOf(deviceType) !== -1;
  }

  let currentDeviceType = "Desktop Web";
  let deviceTypeLoaded = false;

  async function ensureDeviceTypeLoaded() {
    if (deviceTypeLoaded) return currentDeviceType;
    const stored = await storageGet("deviceTypeSelection");
    if (stored && DEVICE_TYPES.indexOf(stored) !== -1) currentDeviceType = stored;
    deviceTypeLoaded = true;
    return currentDeviceType;
  }

  function setDeviceType(value) {
    currentDeviceType = value;
    storageSet("deviceTypeSelection", value);
  }

  // Builds the shared "Device Type:" selector row used by both the Automation
  // Template tab and the Summary Update tab — label and dropdown sit on a
  // single line rather than stacked. optionsOverride restricts which Device
  // Types are offered (used by the Automation tab to hide Native options).
  function buildDeviceTypeRow(onChange, optionsOverride) {
    const options = optionsOverride || DEVICE_TYPES;
    const row = document.createElement("div");
    row.className = "inline-row";

    const label = document.createElement("label");
    label.className = "aligned-label-col";
    label.textContent = "Device Type:";
    label.setAttribute("for", "device-type-select");

    const select = document.createElement("select");
    select.id = "device-type-select";
    select.className = "inline-select";
    options.forEach((dt) => {
      const opt = document.createElement("option");
      opt.value = dt;
      opt.textContent = dt;
      if (dt === currentDeviceType) opt.selected = true;
      select.appendChild(opt);
    });

    select.addEventListener("change", () => {
      setDeviceType(select.value);
      onChange(select.value);
    });

    row.appendChild(label);
    row.appendChild(select);
    return row;
  }

  // Storage key for the pasted + locked Native App Context block, kept
  // separate per Device Type (Android Native vs iOS Native have different
  // devices/app versions/etc.). New key: the old per-field format is not reused.
  function nativeContextStorageKeyFor(deviceType) {
    return `nativeContextText:${deviceType}`;
  }

  // Locates the combined "Environment:" ... "Context:" region of Details, up
  // to (but excluding) "Steps to reproduce:". Web and Native reports both keep
  // Environment+Context contiguous, so one section covers both headers.
  function locateEnvironmentContextSection(text) {
    const str = String(text || "");
    const startMatch = str.match(/environment:/i);
    if (!startMatch) return null;
    const sectionStart = startMatch.index;
    const afterHeader = str.slice(sectionStart);
    const endMatch = afterHeader.match(/\n\s*steps to reproduce:/i);
    const sectionEnd = endMatch ? sectionStart + endMatch.index : str.length;
    return { sectionStart, sectionEnd, content: str.slice(sectionStart, sectionEnd) };
  }

  // Replaces the Environment+Context region (using offsets from
  // locateEnvironmentContextSection) with newBlock, normalizing spacing.
  function spliceEnvironmentContextIntoDetails(fullText, loc, newBlock) {
    const before = fullText.slice(0, loc.sectionStart).replace(/\s+$/, "");
    const after = fullText.slice(loc.sectionEnd).replace(/^\s+/, "");
    const prefix = before ? before + "\n\n" : "";
    return `${prefix}${newBlock}\n\n${after}`;
  }

  // ==== NATIVE HELPERS START ====
  //
  // Native (Android / iOS) report helpers used by the Summary Update tab.
  //
  // The user pastes ONE "Environment & Context" block per Device Type and
  // locks it. Everything in that block is used exactly as pasted, except the
  // last "<Device> using ..." line, which changes with the issue type:
  //   Application      -> "Android Phone using the Adobe Premiere application"
  //   Screen reader    -> "Android Phone using TalkBack screen reader"
  //   Color contrast   -> "Android Phone using the Deque Color Contrast Analyzer tool"
  // (iOS: "iPhone" / "VoiceOver".) The application name comes from the
  // pasted "Testing Application:" line, so switching products only means
  // updating the locked block.

  const NATIVE_TOOL_LABELS = {
    app: "Application",
    screenReader: "Screen reader",
    contrast: "Color Contrast Analyzer",
  };

  function nativeDevicePhrase(deviceType) {
    return deviceType === "iOS Native" ? "iPhone" : "Android Phone";
  }

  function nativeScreenReaderName(deviceType) {
    return deviceType === "iOS Native" ? "VoiceOver" : "TalkBack";
  }

  function buildNativeToolLine(deviceType, variant, appName) {
    const device = nativeDevicePhrase(deviceType);
    if (variant === "screenReader") return `${device} using ${nativeScreenReaderName(deviceType)} screen reader`;
    if (variant === "contrast") return `${device} using the Deque Color Contrast Analyzer tool`;
    return appName ? `${device} using the ${appName} application` : `${device} using the application`;
  }

  // Splits the pasted block into trimmed lines and finds the pieces we care
  // about. toolIdx is the LAST non-empty line after "Context:" when it is an
  // unlabeled line (no "Label:" prefix) — that is the line that gets
  // regenerated; -1 means there isn't one yet and it will be appended.
  function parseNativeContextTemplate(text) {
    const lines = String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.replace(/\s+$/, ""));
    while (lines.length && !lines[0].trim()) lines.shift();
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();

    const appLine = lines.find((l) => /^\s*testing application\s*:/i.test(l));
    const appName = appLine ? appLine.replace(/^\s*testing application\s*:\s*/i, "").trim() : "";
    const hasEnvironment = lines.some((l) => /^\s*environment\s*:\s*$/i.test(l));
    const contextIdx = lines.findIndex((l) => /^\s*context\s*:\s*$/i.test(l));

    let toolIdx = -1;
    if (contextIdx !== -1 && lines.length - 1 > contextIdx) {
      const last = lines[lines.length - 1].trim();
      if (last && !/^[^:]{1,40}:/.test(last)) toolIdx = lines.length - 1;
    }
    return { lines, appName, hasEnvironment, hasContext: contextIdx !== -1, contextIdx, toolIdx };
  }

  function buildNativeEnvironmentContextFromTemplate(templateText, deviceType, variant) {
    const parsed = parseNativeContextTemplate(templateText);
    if (!parsed.lines.length) return "";
    const lines = parsed.lines.slice();
    const toolLine = buildNativeToolLine(deviceType, variant, parsed.appName);
    if (parsed.toolIdx !== -1) lines[parsed.toolIdx] = toolLine;
    else lines.push(toolLine);
    return lines.join("\n");
  }

  // The part of Details that describes what the tester did / saw (Steps,
  // Expected, Actual) — used to guess the issue type. Context and Remediation
  // are left out on purpose so a leftover tool line can't bias the guess.
  function nativeIssueBodyText(details) {
    const str = String(details || "");
    const start = str.search(/steps to reproduce\s*:/i);
    if (start === -1) return "";
    const rest = str.slice(start);
    const end = rest.search(/affected user population\s*:/i);
    return end === -1 ? rest : rest.slice(0, end);
  }

  function detectNativeToolVariant(ctx) {
    const sc = extractScCode(ctx.checkpoint);
    if (sc === "1.4.3" || sc === "1.4.6" || sc === "1.4.11") return "contrast";
    const blob = `${ctx.checkpoint || ""} ${ctx.title || ""} ${ctx.pageDesc || ""} ${nativeIssueBodyText(ctx.details)}`.toLowerCase();
    if (/contrast/.test(blob)) return "contrast";
    if (/talkback|voiceover|screen reader|announce|swipe/.test(blob)) return "screenReader";
    return "app";
  }

  // ---- Section headings & spacing ----

  const NATIVE_HEADERS = [
    "description",
    "environment",
    "context",
    "steps to reproduce",
    "expected results",
    "actual results",
    "affected user population",
    "applicable wcag success criterion",
    "code snippet",
    "remediation recommendation",
    "resource link",
    "reference link",
    "references",
    "screen name",
    "labels",
  ];

  // A heading is a line that is ONLY "<known heading>:" — so a sentence that
  // merely contains one of these words is never mistaken for a heading.
  function isNativeHeaderLine(line) {
    const t = String(line || "").trim();
    if (!t.endsWith(":")) return false;
    return NATIVE_HEADERS.indexOf(t.slice(0, -1).trim().toLowerCase()) !== -1;
  }

  // Exactly one blank line BEFORE every heading, none right AFTER it, and no
  // trailing spaces. Blank lines inside a section (e.g. between remediation
  // techniques) are left alone.
  function normalizeNativeSectionSpacing(text) {
    const src = String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .map((l) => l.replace(/[ \t]+$/, ""));
    const out = [];
    for (let i = 0; i < src.length; i++) {
      const line = src[i];
      if (isNativeHeaderLine(line)) {
        while (out.length && out[out.length - 1].trim() === "") out.pop();
        if (out.length) out.push("");
        out.push(line.trim());
        while (i + 1 < src.length && src[i + 1].trim() === "") i++;
        continue;
      }
      out.push(line);
    }
    while (out.length && out[0].trim() === "") out.shift();
    while (out.length && out[out.length - 1].trim() === "") out.pop();
    return out.join("\n");
  }

  // Native audits have no code snippet, so the whole "Code Snippet:" section
  // (heading + whatever sits under it, up to the next heading) is dropped.
  function removeCodeSnippetSection(text) {
    const out = [];
    let skipping = false;
    String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .forEach((line) => {
        if (/^\s*code snippet\s*:/i.test(line)) {
          skipping = true;
          return;
        }
        if (skipping && isNativeHeaderLine(line)) skipping = false;
        if (!skipping) out.push(line);
      });
    return out.join("\n");
  }

  function hasCodeSnippetSection(text) {
    return /^\s*code snippet\s*:/im.test(String(text || ""));
  }

  // "Description:" is only recognised at the very top of Details, ending where
  // "Environment:" begins.
  function locateDescriptionSection(text) {
    const str = String(text || "");
    const head = str.match(/^\s*description\s*:[ \t]*/i);
    if (!head) return null;
    const afterHead = str.slice(head[0].length);
    const envMatch = afterHead.match(/(^|\n)[ \t]*environment\s*:/i);
    if (!envMatch) return null;
    return {
      sectionEnd: head[0].length + envMatch.index + envMatch[1].length,
      content: afterHead.slice(0, envMatch.index).trim(),
    };
  }

  function stripDescriptionSection(text) {
    const loc = locateDescriptionSection(text);
    return loc ? String(text).slice(loc.sectionEnd) : String(text || "");
  }

  function insertDescriptionSection(text, description) {
    const d = String(description || "").trim();
    if (!d) return String(text || "");
    return normalizeNativeSectionSpacing(`Description:\n${d}\n\n${stripDescriptionSection(text).replace(/^\s+/, "")}`);
  }

  // Builds the final Details for a native issue: Description on top, the
  // locked Environment/Context block, no Code Snippet, uniform spacing.
  // Safe to run repeatedly on its own output.
  function assembleNativeDetails({ details, envContextBlock, description }) {
    // description === null means "no Description wanted": leave whatever is there alone.
    let t = description === null ? String(details || "") : stripDescriptionSection(details);
    const block = String(envContextBlock || "").trim();
    if (block) {
      const loc = locateEnvironmentContextSection(t);
      t = loc ? spliceEnvironmentContextIntoDetails(t, loc, block) : `${block}\n\n${t.replace(/^\s+/, "")}`;
    }
    t = removeCodeSnippetSection(t);
    const d = String(description || "").trim();
    if (d) t = `Description:\n${d}\n\n${t.replace(/^\s+/, "")}`;
    return normalizeNativeSectionSpacing(t);
  }

  // ==== NATIVE HELPERS END ====

  // ==== DESCRIPTION PANEL START ====
  //
  // Optional "Description:" section that sits above "Environment:" in the
  // issue Details. One reusable panel, used by the Summary Update tab (every
  // Device Type) and the Automation Template tab.
  //
  // The text comes from the fixed Description sheet (Settings -> Data ->
  // Descriptions): the row whose Summary equals the issue's initial Summary.

  // Description on top of an existing Details text (replacing any Description
  // already there). Spacing elsewhere is left exactly as it was.
  function prependDescription(text, description) {
    const d = String(description || "").trim();
    if (!d) return String(text || "");
    return `Description:\n${d}\n\n${stripDescriptionSection(text).replace(/^\s+/, "")}`;
  }

  // Summaries are compared ignoring case, punctuation and extra spaces.
  function normalizeSummaryKey(t) {
    return String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }

  // The sheet row for an initial Summary (several spellings can be tried, e.g. the
  // raw page Summary, then the same text with the "[Accessibility] - ..." wrapping removed).
  // Returns { row, filled } where `row` is null when the Summary isn't in the sheet.
  function findDescriptionRow(candidates) {
    const rows = (typeof APP_DATA !== "undefined" && APP_DATA.DESCRIPTIONS) || [];
    let blank = null;
    for (const c of candidates) {
      const n = normalizeSummaryKey(c);
      if (!n) continue;
      const row = rows.find((r) => normalizeSummaryKey(r.summary) === n);
      if (row && String(row.description || "").trim()) return { row, filled: true };
      if (row && !blank) blank = row;
    }
    return { row: blank, filled: false };
  }

  // getTitle(): kept for callers; onChange(): called whenever the Description text / checkbox changes
  // (the Automation tab uses it to keep its output preview in sync).
  // Returned API: { el, load, reset, isEnabled, getText, setText, useStorageKey, syncOutput }.
  function buildDescriptionPanel({ getTitle, onChange }) {
    let enabled = false;
    let storageKey = null;
    let source = null; // { key: [initial summaries to look up], existing }
    let lastAuto = ""; // last auto-filled value (so a repeat Get Data won't overwrite the user's edits)
    let matchedText = null; // sheet text for the current issue (null = no filled row)
    const notify = () => {
      if (onChange) onChange();
    };

    const el = document.createElement("div");
    el.className = "errors-section";

    const toggle = document.createElement("label");
    toggle.className = "desc-toggle";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    toggle.appendChild(checkbox);
    toggle.appendChild(document.createTextNode("Add a Description"));
    el.appendChild(toggle);

    const body = document.createElement("div");
    body.className = "desc-body";
    body.style.display = "none";
    el.appendChild(body);

    const status = document.createElement("div");
    status.className = "count-badge";
    status.setAttribute("role", "status");
    body.appendChild(status);

    const block = buildFieldBlock("Description (goes above Environment)", "");
    block.style.marginTop = "6px";
    const textarea = block.querySelector("textarea");
    textarea.setAttribute("aria-label", "Description (goes above Environment)");
    body.appendChild(block);

    // Adds the typed text to the sheet under this issue's initial Summary.
    const saveBtn = document.createElement("button");
    saveBtn.className = "copy-btn";
    saveBtn.type = "button";
    saveBtn.textContent = "Save to description sheet";
    saveBtn.style.display = "none";
    body.appendChild(saveBtn);

    function applyEnabledUi() {
      checkbox.checked = enabled;
      body.style.display = enabled ? "" : "none";
    }

    function refreshSaveBtn() {
      const text = textarea.value.trim();
      const key = source && source.key && source.key[0];
      saveBtn.style.display = key && text && text !== matchedText ? "" : "none";
    }

    function render() {
      if (!source) return;
      const found = findDescriptionRow(source.key || []);
      const keepUser = !!textarea.value.trim() && textarea.value !== lastAuto;
      matchedText = found.filled ? String(found.row.description).trim() : null;
      if (found.filled) {
        if (!keepUser) {
          textarea.value = matchedText;
          lastAuto = matchedText;
        }
        // A matching row means the Description is wanted: tick the box for this issue.
        enabled = true;
        applyEnabledUi();
        setStatus(status, "Filled in from the description sheet.", false);
      } else {
        if (!keepUser) {
          textarea.value = source.existing || "";
          lastAuto = textarea.value;
        }
        setStatus(
          status,
          found.row
            ? "This Summary is in the description sheet but its Description is blank — type it here and save it, or fill it in Settings."
            : "No row for this Summary in the description sheet — type the Description here and save it, or add it in Settings.",
          true
        );
      }
      refreshSaveBtn();
      notify();
    }

    checkbox.addEventListener("change", () => {
      enabled = checkbox.checked;
      if (storageKey) storageSet(storageKey, { enabled });
      applyEnabledUi();
      notify();
    });

    textarea.addEventListener("input", () => {
      refreshSaveBtn();
      notify();
    });

    saveBtn.addEventListener("click", async () => {
      const key = source && source.key && source.key.find((k) => String(k || "").trim());
      const text = textarea.value.trim();
      if (!key || !text) return;
      try {
        const m = mergeTableRows("DESCRIPTIONS", [{ summary: String(key).trim(), description: text }]);
        await saveTableEdits("DESCRIPTIONS", m.edits);
        matchedText = text;
        lastAuto = text;
        refreshSaveBtn();
        setStatus(status, "Saved to the description sheet \u2014 it will be filled in automatically next time." + writeNote(), !lastWriteResult.ok && lastWriteResult.linked);
      } catch (err) {
        setStatus(status, "Couldn't save: " + err.message, true);
      }
    });

    setStatus(status, "Click Get Data to look up the Description.", false);

    return {
      el,
      syncOutput: null, // set by the Automation tab
      isEnabled: () => enabled,
      getText: () => textarea.value.trim(),
      setText(v) {
        textarea.value = String(v || "");
        refreshSaveBtn();
        notify();
      },
      load(src) {
        source = src;
        render();
      },
      reset() {
        source = null;
        lastAuto = "";
        matchedText = null;
        textarea.value = "";
        saveBtn.style.display = "none";
        setStatus(status, "Click Get Data to look up the Description.", false);
      },
      // Loads (or defaults) the checkbox state saved under `key`.
      async useStorageKey(key, defaultEnabled) {
        storageKey = key;
        const saved = await storageGet(key);
        enabled = saved && typeof saved.enabled === "boolean" ? saved.enabled : !!defaultEnabled;
        applyEnabledUi();
        notify();
      },
    };
  }

  // ==== DESCRIPTION PANEL END ====

  // Auto-fix applied on Update/Log Issue: within the Steps to Reproduce
  // section only, turns 'quoted text' into "quoted text" (single quotes used
  // where double quotes were intended).
  function fixSingleQuotesInSteps(fullText) {
    const loc = locateStepsSection(fullText);
    if (!loc) return fullText;
    const fixedContent = loc.content.replace(/'([^'\n]+)'/g, '"$1"');
    return fullText.slice(0, loc.sectionStart) + fixedContent + fullText.slice(loc.sectionEnd);
  }

  // ---------- Template mode ----------

  // Narrows text down to just the Steps to Reproduce section (between the
  // "Steps to reproduce:" header and the next "Expected results:"/"Actual
  // results:" header) when those headers are present. If neither header is
  // found — e.g. when called with just the isolated Steps field value, which
  // has no headers of its own — the whole input is used as-is, so this stays
  // backward compatible with that call site.
  function scopeToStepsSection(text) {
    const str = String(text || "");
    const startMatch = str.match(/steps to reproduce:/i);
    if (!startMatch) return str;

    const afterStart = str.slice(startMatch.index + startMatch[0].length);
    const endMatch = afterStart.match(/\n\s*(expected results|actual results):/i);
    return endMatch ? afterStart.slice(0, endMatch.index) : afterStart;
  }

  // Same boundary logic as scopeToStepsSection, but returns character offsets
  // into the original text (content only, header excluded) so a corrected
  // version can be spliced back in without disturbing anything else.
  function locateStepsSection(text) {
    const str = String(text || "");
    const startMatch = str.match(/steps to reproduce:/i);
    if (!startMatch) return null;
    const sectionStart = startMatch.index + startMatch[0].length;
    const afterHeader = str.slice(sectionStart);
    const endMatch = afterHeader.match(/\n\s*(expected results|actual results):/i);
    const sectionEnd = endMatch ? sectionStart + endMatch.index : str.length;
    return { sectionStart, sectionEnd, content: str.slice(sectionStart, sectionEnd) };
  }

  // Pulls the leading step markers (e.g. "1", "2", but also malformed ones
  // like "" for a blank/missing marker or "a"/"b" for stray letters) out of
  // the Steps to Reproduce section, in the order they appear. Kept as raw
  // strings (not parsed as integers) specifically so malformed markers show
  // up as-is in the displayed sequence rather than silently vanishing.
  function extractStepNumbers(text) {
    const markers = [];
    scopeToStepsSection(text)
      .split("\n")
      .forEach((line) => {
        const m = line.match(/^\s*([a-zA-Z0-9]*)\s*\./);
        if (m) markers.push(m[1]);
      });
    return markers;
  }

  // Checks that step markers form a clean 1,2,3,... sequence with no gaps,
  // duplicates, blanks, or stray letters. Returns the actual sequence either
  // way, for display (e.g. "1,2,3,4,4,5,6" for a duplicate, "1,2,3,5,6" for a
  // gap, "1,2,,4,5,6" for a blank marker, "1,2,3,4,a,b,7,8" for stray letters).
  function checkStepSequence(markers) {
    for (let i = 0; i < markers.length; i++) {
      if (markers[i] !== String(i + 1)) return { ok: false, markers };
    }
    return { ok: markers.length > 0, markers };
  }

  // Renumbers the Steps to Reproduce section sequentially starting at
  // startAt (default 1), fixing duplicates, gaps, blank markers, and stray
  // letters alike, while leaving "- Element" bullet lines and everything
  // outside Steps untouched. Used with startAt=2 when Step 1 doesn't open the
  // URL — see checkStepOneOpensUrl — so the existing steps shift down and
  // leave slot 1 free for the user to add the missing "Open the URL..." step.
  function fixStepsNumberingInDetails(fullText, startAt) {
    const loc = locateStepsSection(fullText);
    if (!loc) return fullText;

    let counter = (startAt || 1) - 1;
    const fixedContent = loc.content
      .split("\n")
      .map((line) => {
        const m = line.match(/^(\s*)([a-zA-Z0-9]*)(\s*\.\s*)(.*)$/);
        if (!m) return line;
        counter += 1;
        return `${m[1]}${counter}${m[3]}${m[4]}`;
      })
      .join("\n");

    return fullText.slice(0, loc.sectionStart) + fixedContent + fullText.slice(loc.sectionEnd);
  }

  // Generic section locator: finds startRegex's header, returns offsets/content
  // up to whichever endRegex in the list appears first (or end of text).
  function locateSection(text, startRegex, endRegexList) {
    const str = String(text || "");
    const startMatch = str.match(startRegex);
    if (!startMatch) return null;
    const sectionStart = startMatch.index + startMatch[0].length;
    const afterHeader = str.slice(sectionStart);
    let endIdx = afterHeader.length;
    endRegexList.forEach((re) => {
      const m = afterHeader.match(re);
      if (m && m.index < endIdx) endIdx = m.index;
    });
    const sectionEnd = sectionStart + endIdx;
    return { sectionStart, sectionEnd, content: str.slice(sectionStart, sectionEnd) };
  }

  // The Remediation Recommendation section actually ends at "Resource Link:"
  // / "Reference Link:" when either is present (falls back to "Screen Name:"
  // for reports that don't have a Resource/Reference Link section at all).
  function locateRemediationSection(text) {
    return locateSection(text, /remediation\s+recommendation\s*[:\uFF1A\uFE55]/i, [
      /\r?\n\s*(resource\s+link|reference\s+link)s?\s*[:\uFF1A\uFE55]/i,
      /\r?\n\s*screen\s+name\s*[:\uFF1A\uFE55]/i,
    ]);
  }

  // True when a line ends in a colon (ASCII, full-width or small colon), ignoring any
  // trailing whitespace, NBSP, zero-width characters, or a stray "\r".
  function lineEndsWithColon(line) {
    const t = String(line || "").replace(/[\s\u00A0\u200B-\u200D\u2060\uFEFF]+$/, "");
    return t.length > 0 && /[:\uFF1A\uFE55\u0589\u05C3\u2236]$/.test(t);
  }

  // Flags any line within Remediation Recommendation that ends with ":" and
  // has nothing else after it. Checked per-line (also the header line itself,
  // "Remediation Recommendation:" followed by text on the same line is fine,
  // but a trailing colon on that text is flagged), since an earlier line can be
  // broken even if later lines have real content. Missing section end (no
  // Resource/Screen Name line) is handled: the section runs to the end of text.
  function checkRemediationTrailingColon(text) {
    const loc = locateRemediationSection(text);
    if (!loc) return { ok: true, sectionFound: false, badLines: [] };
    const badLines = [];
    loc.content.split(/\r?\n/).forEach((line) => {
      if (lineEndsWithColon(line)) badLines.push(line.replace(/[\s\u00A0\u200B-\u200D\u2060\uFEFF]+$/, ""));
    });
    return { ok: badLines.length === 0, sectionFound: true, badLines };
  }

  // Fixes every dangling trailing ":" line by turning it into ":-".
  function fixRemediationTrailingColon(fullText) {
    const loc = locateRemediationSection(fullText);
    if (!loc) return fullText;
    const fixedContent = loc.content
      .split("\n")
      .map((line) => {
        if (!lineEndsWithColon(line)) return line;
        const cr = /\r$/.test(line) ? "\r" : "";
        const trimmed = line.replace(/[\s\u00A0\u200B-\u200D\u2060\uFEFF]+$/, "");
        return trimmed.replace(/[\uFF1A\uFE55\u0589\u05C3\u2236]$/, ":") + "-" + cr;
      })
      .join("\n");
    return fullText.slice(0, loc.sectionStart) + fixedContent + fullText.slice(loc.sectionEnd);
  }

  // Pulls "- Element" bullet lines out of the Steps to Reproduce section only
  // (see scopeToStepsSection) — deliberately NOT the whole text, since other
  // sections like Remediation Recommendation can also contain "- " lines
  // (e.g. resource link lists) that would otherwise be misread as elements.
  function extractElementsFromText(text) {
    const elements = [];
    scopeToStepsSection(text)
      .split("\n")
      .forEach((line) => {
        const m = line.match(/^\s*-\s*(.+)$/);
        if (m) elements.push(m[1].trim());
      });
    return elements;
  }

  // 0 elements -> literal placeholder. 1-2 -> comma-joined. 3+ -> first two + "......"
  function formatElementsSummary(elements) {
    if (!elements.length) return "Issue elements";
    if (elements.length <= 2) return elements.join(", ");
    return `${elements[0]}, ${elements[1]}......`;
  }

  // If a Summary already looks like it's in the expected wrapped format
  // ("Accessibility - Title - Screen (Elements)" for Adobe, without the
  // prefix for Yahoo), extracts its pieces. Returns null if it doesn't look
  // wrapped at all (e.g. a plain freeform title never touched by this tool).
  // Hoisted to top level so both the Summary Update tab and the Sanity engine
  // can use it.
  function parseWrappedSummary(summaryText) {
    const str = String(summaryText || "").trim();
    const m = str.match(/^(.*)\(([^()]*)\)\s*$/);
    if (!m) return null;
    const rest = m[1].trim();
    const elementsRaw = m[2].trim();
    const lastDash = rest.lastIndexOf(" - ");
    if (lastDash === -1) return null;
    const screenName = rest.slice(lastDash + 3).trim();
    let modifiedTitle = rest.slice(0, lastDash).trim();
    let hasAccessibilityPrefix = false;
    if (/^\[?Accessibility\]?\s*-\s*/i.test(modifiedTitle)) {
      hasAccessibilityPrefix = true;
      modifiedTitle = modifiedTitle.replace(/^\[?Accessibility\]?\s*-\s*/i, "").trim();
    }
    return { modifiedTitle, screenName, elementsRaw, hasAccessibilityPrefix };
  }

  function escapeRegExp(str) {
    return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  // Same shape as parseWrappedSummary, but checks for the combined base+custom
  // prefix ("[Accessibility][Custom]" for Adobe, "[Custom]" alone for Yahoo)
  // instead of the normal "[Accessibility] -"/no-prefix convention. Used when
  // a tab's "Custom prefix?" toggle is enabled+locked — Sanity and the
  // Update/Log Issue builders then check ONLY this pattern.
  function parseWrappedSummaryCustom(summaryText, customPrefix, project) {
    const str = String(summaryText || "").trim();
    const m = str.match(/^(.*)\(([^()]*)\)\s*$/);
    if (!m) return null;
    const rest = m[1].trim();
    const elementsRaw = m[2].trim();
    const lastDash = rest.lastIndexOf(" - ");
    if (lastDash === -1) return null;
    const screenName = rest.slice(lastDash + 3).trim();
    const titlePart = rest.slice(0, lastDash).trim();
    const basePrefix = project === "yahoo" ? "" : "[Accessibility]";
    const expectedPrefix = `${basePrefix}[${customPrefix}]`;
    const prefixRegex = new RegExp("^" + escapeRegExp(expectedPrefix) + "\\s*-\\s*", "i");
    const hasPrefix = prefixRegex.test(titlePart);
    const modifiedTitle = hasPrefix ? titlePart.replace(prefixRegex, "").trim() : titlePart;
    return { modifiedTitle, screenName, elementsRaw, hasPrefix };
  }

  // Whether a parsed summary's prefix presence matches what the current
  // project expects (Adobe -> has "Accessibility - ", Yahoo -> doesn't).
  function wrappedFormatMatchesProject(wrapped, project) {
    if (!wrapped) return false;
    const expectsPrefix = project !== "yahoo";
    return wrapped.hasAccessibilityPrefix === expectsPrefix;
  }

  // Safety net against double-wrapping: if `text` already looks like a fully
  // wrapped "Prefix - Title - Screen (Elements)" summary (matching either a
  // custom prefix, if one is active, or the normal Adobe/Yahoo convention),
  // returns just the inner title so it isn't wrapped a second time. Returns
  // `text` unchanged if it doesn't look wrapped at all.
  function unwrapIfAlreadyWrapped(text, customPrefix, project) {
    if (customPrefix) {
      const wrappedCustom = parseWrappedSummaryCustom(text, customPrefix, project);
      if (wrappedCustom) return wrappedCustom.modifiedTitle;
    }
    const wrapped = parseWrappedSummary(text);
    return wrapped ? wrapped.modifiedTitle : text;
  }

  // ---------- Sanity engine ----------
  //
  // Runs once, ~1 second after Update/Log Issue writes to the live page (the
  // delay gives the page's own state a moment to settle before we read
  // anything back off it, e.g. the screenshot upload widget or the Impact
  // select). All checks that can be derived purely from the Summary/Details
  // text we just wrote are pure functions below; the two that need the live
  // page (screenshot presence, Impact value, Checkpoint value) are read via
  // sanityPageExtractor(), injected the same way as the other page readers.

  // Injected into the auditor page. Self-contained — no outer-scope refs.
  function sanityPageExtractor(native, S) {
    const H = window.__A11Y_DRAFTER__;

    // Attachments: Web keeps it at div:nth-child(6), Native at nth-child(7)
    // (see PAGE_SELECTORS.attachments). A file counts when it has one of the
    // generated edit fields; for Native, attachment names differ per file, so
    // any image or real file link inside the area also counts.
    const container = H.attachments(S, !!native);
    let hasAttachment = false;
    if (container) {
      if (container.querySelectorAll(S.attachments.files).length > 0) {
        hasAttachment = true;
      } else if (native) {
        const images = container.querySelectorAll("img");
        const links = Array.from(container.querySelectorAll("a[href]")).filter((a) => {
          const h = (a.getAttribute("href") || "").trim();
          return h && h !== "#" && !/^javascript:/i.test(h);
        });
        hasAttachment = images.length > 0 || links.length > 0;
      }
    }
    return {
      severity: H.val(S, "severity"),
      checkpoint: H.val(S, "checkpoint"),
      screenshotFound: !!container,
      hasScreenshot: hasAttachment,
    };
  }

  // Extracts the raw value after "Authentication State:" (same line, per the
  // templates). Returns null if the header isn't found at all, "" if found
  // but empty, otherwise the cleaned value — the caller decides what counts
  // as valid.
  function extractAuthenticationState(detailsText) {
    const m = String(detailsText || "").match(/authentication\s*state\s*:\s*(.*)/i);
    if (!m) return null;
    // Strip non-breaking spaces and other invisible whitespace that can slip
    // in via copy/paste and would otherwise defeat a plain .trim() check.
    return m[1].replace(/[\u00A0\u200B\uFEFF]/g, " ").trim();
  }

  // Authentication State must be exactly "Logged In" or "Logged Out"
  // (case-insensitive) — flag if absent or any other value.
  function checkAuthenticationState(detailsText) {
    const raw = extractAuthenticationState(detailsText);
    if (raw === null) {
      return {
        ok: false,
        detail: 'No "Authentication State:" line found.',
        suggestedText: 'Authentication State: "Logged In" or "Logged Out"',
      };
    }
    const norm = raw.toLowerCase();
    if (norm === "logged in" || norm === "logged out") {
      return { ok: true, detail: "" };
    }
    return {
      ok: false,
      detail: raw
        ? `Authentication State is "${raw}" \u2014 must be "Logged In" or "Logged Out".`
        : "Authentication State line is empty.",
      // No deterministic single correct value here (either state could be the
      // real one) — needsInput renders an editable field instead of a fixed
      // one-click fix, so the user picks/types the actual value themselves.
      needsInput: {
        target: "details",
        apply: (text, other, userValue) => replaceAuthenticationStateLine(text, userValue),
      },
      inputDefault: "Logged In",
      inputPlaceholder: 'Type "Logged In" or "Logged Out"',
    };
  }

  // Replaces (or, if the header is entirely missing, leaves untouched) the
  // "Authentication State:" line with the user-provided value.
  function replaceAuthenticationStateLine(detailsText, newValue) {
    const str = String(detailsText || "");
    if (!/authentication\s*state\s*:/i.test(str)) return str;
    return str.replace(/authentication\s*state\s*:\s*.*/i, `Authentication State: ${String(newValue || "").trim()}`);
  }

  // Determines Screen Reader / Keyboard / Other from the Context section's
  // tool line. Shared by the consistency check below and by the auto-insert
  // logic that fills in a missing Step 1.
  function determineIssueTypeFromContext(detailsText) {
    const parsedContext = parseContextFromDetails(detailsText);
    const blob = (parsedContext && parsedContext.tool ? parsedContext.tool : "").toLowerCase();
    if (/nvda|screen reader|assistive technology/.test(blob)) return "Screen Reader";
    if (/keyboard/.test(blob)) return "Keyboard";
    return "Other";
  }

  // Checks Step 1 of Steps to Reproduce for consistency with the issue type
  // determined from Context.
  function checkStepsIssueTypeConsistency(detailsText) {
    const issueType = determineIssueTypeFromContext(detailsText);

    const stepLines = scopeToStepsSection(detailsText)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[a-zA-Z0-9]*\s*\./.test(l));
    const firstStepText = stepLines.length ? stepLines[0].replace(/^[a-zA-Z0-9]*\s*\.\s*/, "").trim() : "";
    const mentionsTurnOnScreenReader = /turn\s+on\s+(the\s+)?screen\s*reader/i.test(firstStepText);

    if (issueType === "Screen Reader") {
      return {
        ok: mentionsTurnOnScreenReader,
        detail: mentionsTurnOnScreenReader
          ? ""
          : `Context indicates Screen Reader testing, but Step 1 ("${firstStepText || "(empty)"}") doesn't mention turning on the screen reader.`,
      };
    }
    return {
      ok: !mentionsTurnOnScreenReader,
      detail: !mentionsTurnOnScreenReader
        ? ""
        : `Context indicates ${issueType} testing, but Step 1 mentions turning on the screen reader.`,
    };
  }

  // Collapses all whitespace runs to single spaces, drops a single trailing
  // period, and lowercases — so wording is compared exactly while spacing
  // and trailing-punctuation differences are ignored.
  function normalizeSpacing(text) {
    return String(text || "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\.$/, "")
      .toLowerCase();
  }

  // ---- Desktop Web: "Chrome on Windows" tool line ----
  //
  // Reflow (1.4.10), Resize Text (1.4.4) and Text Spacing (1.4.12) are tested
  // with plain browser zoom, no assistive technology, so the last (unlabeled)
  // line of Context must read just "Chrome on Windows". It is left alone for
  // every other checkpoint.
  const BROWSER_ONLY_SC_CODES = ["1.4.10", "1.4.4", "1.4.12"];
  const BROWSER_ONLY_TOOL_LINE = "Chrome on Windows";

  function isBrowserOnlyCheckpoint(checkpointText) {
    return BROWSER_ONLY_SC_CODES.indexOf(extractScCode(checkpointText)) !== -1;
  }

  // Whether the Desktop Web / Adobe rule above applies to this issue.
  function usesBrowserOnlyToolLine(deviceType, project, checkpointText) {
    return deviceType === "Desktop Web" && project !== "yahoo" && isBrowserOnlyCheckpoint(checkpointText);
  }

  // The unlabeled last line of Context (""  when there isn't one — e.g. the
  // section ends on "Assistive Technology: NVDA ..." or has no lines at all).
  function readContextToolLine(detailsText) {
    const parsed = parseContextFromDetails(detailsText);
    if (!parsed) return "";
    const lines = String(detailsText).slice(parsed.sectionStart, parsed.sectionEnd).replace(/\s+$/, "").split("\n");
    const last = (lines[lines.length - 1] || "").trim();
    return lines.length > 1 && last && !/^[^:]{1,40}:/.test(last) ? last : "";
  }

  // Sets that last line to "Chrome on Windows": replaces an existing unlabeled
  // last line, or adds one when the line is missing. Nothing else in Details
  // (including the Assistive Technology line) is touched.
  function setBrowserOnlyToolLine(detailsText) {
    const str = String(detailsText || "");
    const parsed = parseContextFromDetails(str);
    if (!parsed) return { text: str, changed: false, found: false };
    const section = str.slice(parsed.sectionStart, parsed.sectionEnd);
    const trailing = (section.match(/\s*$/) || [""])[0];
    const lines = section.slice(0, section.length - trailing.length).split("\n");
    const last = (lines[lines.length - 1] || "").trim();
    const hasToolLine = lines.length > 1 && last && !/^[^:]{1,40}:/.test(last);
    if (hasToolLine && last === BROWSER_ONLY_TOOL_LINE) return { text: str, changed: false, found: true };
    if (hasToolLine) lines[lines.length - 1] = BROWSER_ONLY_TOOL_LINE;
    else lines.push(BROWSER_ONLY_TOOL_LINE);
    const text = str.slice(0, parsed.sectionStart) + lines.join("\n") + trailing + str.slice(parsed.sectionEnd);
    return { text, changed: true, found: true };
  }

  // Determines the exact Step 1 wording an issue is required to have:
  //   - Reflow (1.4.10) / Resize Text (1.4.4) / Text Spacing (1.4.12): tested
  //     via plain browser zoom, not AT — Step 1 must be "Open the chrome
  //     browser".
  //   - Issues with AT (Screen Reader): Step 1 must be "Turn on the screen
  //     reader and open the above-mentioned URL."
  //   - Everything else (Keyboard/no AT): Step 1 must be "Open the
  //     above-mentioned URL."
  function determineStepOneRequirement(detailsText, checkpointText) {
    if (isBrowserOnlyCheckpoint(checkpointText)) {
      return { category: "browser-only", expectedText: "Open the chrome browser." };
    }
    const issueType = determineIssueTypeFromContext(detailsText);
    if (issueType === "Screen Reader") {
      return { category: "screen-reader", expectedText: "Turn on the screen reader and open the above-mentioned URL." };
    }
    return { category: "no-at", expectedText: "Open the above-mentioned URL." };
  }

  // Step 1 of Steps to Reproduce must match the required wording exactly
  // (spacing/trailing-punctuation differences ignored) for the issue's
  // checkpoint/issue type — see determineStepOneRequirement.
  function checkStepOneOpensUrl(detailsText, checkpointText) {
    const requirement = determineStepOneRequirement(detailsText, checkpointText);
    const stepLines = scopeToStepsSection(detailsText)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[a-zA-Z0-9]*\s*\./.test(l));
    const firstStepText = stepLines.length ? stepLines[0].replace(/^[a-zA-Z0-9]*\s*\.\s*/, "").trim() : "";

    const ok = normalizeSpacing(firstStepText) === normalizeSpacing(requirement.expectedText);
    return {
      ok,
      detail: ok
        ? ""
        : `Step 1 should be "${requirement.expectedText}" but is "${firstStepText || "(empty)"}".`,
      requirement,
    };
  }

  // If Step 1 doesn't match the required wording (per checkStepOneOpensUrl),
  // inserts the correct "1. ..." line ahead of the existing steps. Caller is
  // expected to renumber afterward (fixStepsNumberingInDetails) since this
  // just prepends "1." and leaves the old lines' markers as-is.
  function autoInsertStepOneIfMissing(fullText, checkpointText) {
    const check = checkStepOneOpensUrl(fullText, checkpointText);
    if (check.ok) return { changed: false, text: fullText, issueType: null, stepText: null };

    const loc = locateStepsSection(fullText);
    if (!loc) return { changed: false, text: fullText, issueType: null, stepText: null };

    const stepText = check.requirement.expectedText;
    const lines = loc.content.split("\n");
    const firstStepLineIndex = lines.findIndex((l) => /^\s*[a-zA-Z0-9]*\s*\./.test(l));

    let newContent;
    if (firstStepLineIndex === -1) {
      // No numbered step lines exist at all yet — insert a brand new Step 1,
      // preserving any leading blank line right after the "Steps to
      // reproduce:" header.
      const leadingMatch = loc.content.match(/^\n+/);
      const leading = leadingMatch ? leadingMatch[0] : "";
      const rest = loc.content.slice(leading.length);
      newContent = `${leading}1. ${stepText}\n${rest}`;
    } else {
      // A Step 1 already exists but has the wrong wording — replace its text
      // in place (keeping whatever marker/indentation it already had; the
      // numbering pass afterward renumbers everything anyway) rather than
      // inserting a new line ahead of it, which would leave the old wrong
      // line behind as Step 2 and compound with every click.
      const line = lines[firstStepLineIndex];
      const markerMatch = line.match(/^(\s*)([a-zA-Z0-9]*)(\s*\.\s*)/);
      const leadingWs = markerMatch ? markerMatch[1] : "";
      const marker = markerMatch ? markerMatch[2] || "1" : "1";
      const sep = markerMatch ? markerMatch[3] : ". ";
      lines[firstStepLineIndex] = `${leadingWs}${marker}${sep}${stepText}`;
      newContent = lines.join("\n");
    }

    return {
      changed: true,
      text: fullText.slice(0, loc.sectionStart) + newContent + fullText.slice(loc.sectionEnd),
      issueType: check.requirement.category,
      stepText,
    };
  }

  // Resource Link is optional — only flagged if present under the wrong label.
  function checkResourceLinkLabel(detailsText) {
    const match = String(detailsText || "").match(/^\s*(resource link|reference link|references)\s*:/im);
    if (!match) return { ok: true, detail: "" };
    if (match[1].toLowerCase() === "references") {
      return {
        ok: false,
        detail: 'Found a "References:" section \u2014 label should be "Resource Link:" instead.',
        suggestedText: "Resource Link:",
        fix: { target: "details", apply: (text) => text.replace(/references\s*:/i, "Resource Link:") },
      };
    }
    return { ok: true, detail: "" };
  }

  // Resource Link's own convention (corrected from an earlier version of this
  // check): bullets start immediately after "Resource Link:" with no blank
  // line, but there SHOULD be exactly one blank line between the last bullet
  // and "Screen Name:" — matching the single-blank-line convention every
  // other section transition in the report already uses.
  function checkResourceLinkSpacing(detailsText) {
    const str = String(detailsText || "");
    if (!/resource link:/i.test(str)) return { ok: true, detail: "" };

    const problems = [];
    if (/resource link:[ \t]*\n([ \t]*\n)+/i.test(str)) {
      problems.push('blank line right after "Resource Link:" (bullets should start immediately)');
    }

    const screenGapMatch = str.match(/\n([ \t]*\n)*(?=[ \t]*screen name:)/i);
    if (screenGapMatch) {
      const newlineCount = (screenGapMatch[0].match(/\n/g) || []).length;
      if (newlineCount !== 2) {
        problems.push(
          newlineCount < 2
            ? "missing the blank line between the last Resource Link URL and Screen Name:"
            : "extra blank line(s) between the last Resource Link URL and Screen Name: (should be exactly one)"
        );
      }
    }

    if (!problems.length) return { ok: true, detail: "" };
    return {
      ok: false,
      detail: `Resource Link spacing: ${problems.join("; ")}.`,
      suggestedText: "(no blank line after \"Resource Link:\"; exactly one blank line before \"Screen Name:\")",
      fix: {
        target: "details",
        apply: (text) => {
          let t = String(text || "");
          t = t.replace(/(resource link:)[ \t]*\n([ \t]*\n)+/i, "$1\n");
          t = t.replace(/\n([ \t]*\n)*(?=[ \t]*screen name:)/i, "\n\n");
          return t;
        },
      },
    };
  }

  // Accepts either dot- or underscore-separated numbers after "WCAG" (e.g.
  // "WCAG_1.4.3-..." or "WCAG_1_4_3-...") and always normalizes the captured
  // number to dot-separated, so a difference in separator style alone can't
  // cause a false mismatch (or a false match) against extractWcagScField's
  // always-dotted output. Also captures the "-Name_Suffix" part (if any) so a
  // corrected label can be suggested without losing the existing name.
  // The suffix character class includes "-" (not just "_") because some
  // names have multiple dash-separated words (e.g. "Non-text_Contrast") —
  // without it, the match truncates at the second dash, which both produces
  // a false "doesn't match" failure AND (since the fix's replace() only
  // touches the truncated match) leaves the real remainder as duplicated
  // leftover text on every "Correct" click.
  function extractWcagLabel(detailsText) {
    const m = String(detailsText || "").match(/WCAG[_-]?(\d+)[._](\d+)[._](\d+)([-_][A-Za-z0-9_-]*)?/i);
    if (!m) return null;
    return { raw: m[0], number: `${m[1]}.${m[2]}.${m[3]}`, suffix: m[4] || "" };
  }

  function extractSeverityLabelToken(detailsText) {
    const m = String(detailsText || "").match(/severity[1-4]_accessibility/i);
    return m ? m[0] : null;
  }

  // Reads the value on the line right after "Applicable WCAG Success
  // Criterion:" (same next-line convention as Screen Name — see
  // extractScreenNameFromDetails) and pulls the leading X.X.X number out of it.
  // Reads the FULL text value on the line right after "Applicable WCAG
  // Success Criterion:" (not just the leading number) — used for exact
  // matching against Excel, since the Excel data must be matched exactly,
  // not just have a matching SC number.
  function extractWcagScFieldRaw(detailsText) {
    const lines = String(detailsText || "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (/^applicable wcag success criterion:$/i.test(lines[i].trim())) {
        for (let j = i + 1; j < lines.length; j++) {
          const line = lines[j].trim();
          if (line) return line;
        }
        return null;
      }
    }
    return null;
  }

  // Collapses internal whitespace and lowercases, so exact-match comparisons
  // aren't tripped up by incidental spacing differences while still catching
  // any real difference in wording/content.
  function normalizeForExactMatch(text) {
    return String(text || "")
      .replace(/[-_]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  // Replaces the value on the line right after "Applicable WCAG Success
  // Criterion:" with newValue (inserting a value line if the header exists
  // but has none yet). Re-locates the header fresh each call, so this is
  // safe to apply even after other fixes have modified the text.
  function replaceWcagScFieldValue(detailsText, newValue) {
    const lines = String(detailsText || "").split("\n");
    for (let i = 0; i < lines.length; i++) {
      if (/^applicable wcag success criterion:$/i.test(lines[i].trim())) {
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].trim()) {
            lines[j] = newValue;
            return lines.join("\n");
          }
        }
        lines.splice(i + 1, 0, newValue);
        return lines.join("\n");
      }
    }
    return detailsText;
  }

  // Looks up the WCAG-JIRA reference row for the live Checkpoint. Shared by
  // both checks below so "Applicable WCAG Success Criterion:" and "Labels:
  // WCAG_..." are each validated against the same single source of truth
  // (the Excel reference sheet) rather than against each other.
  async function lookupWcagReferenceRow(checkpointText) {
    const byType = await loadReferenceData();
    if (!byType) {
      return { row: null, error: `Reference data unavailable \u2014 ${referenceLoadError || "unknown reason"}.` };
    }
    const row = lookupByScCode(byType, "WCAG-JIRA", checkpointText);
    if (!row) {
      return { row: null, error: `No WCAG-JIRA reference row found for Checkpoint "${checkpointText || "(empty)"}".` };
    }
    return { row, error: null };
  }

  // Adobe-only: "Applicable WCAG Success Criterion:" must match the Excel
  // reference sheet's row for the live Checkpoint EXACTLY (the row's Key
  // column, full text) — not just have a matching leading SC number. E.g.
  // "1.4.3 Contrast" does not pass just because "1.4.3" matches; it must
  // read the full "1.4.3 Contrast (Minimum) (Level AA)" from Excel.
  async function checkApplicableWcagScField(detailsText, checkpointText) {
    const scFieldRaw = extractWcagScFieldRaw(detailsText);
    if (!scFieldRaw) {
      return { ok: false, detail: 'Couldn\'t read a value from "Applicable WCAG Success Criterion:".' };
    }

    const { row, error } = await lookupWcagReferenceRow(checkpointText);
    if (!row) return { ok: false, detail: `${error} Can't verify "Applicable WCAG Success Criterion:" against Excel.` };

    const expected = String(row.key || "").trim();
    if (!expected) {
      return { ok: false, detail: "Excel reference row has no value in the Key column." };
    }

    if (normalizeForExactMatch(scFieldRaw) !== normalizeForExactMatch(expected)) {
      return {
        ok: false,
        detail: `"${scFieldRaw}" doesn't exactly match Excel (per Checkpoint): "${expected}".`,
        suggestedText: expected,
        fix: { target: "details", apply: (text) => replaceWcagScFieldValue(text, expected) },
      };
    }
    return { ok: true, detail: "" };
  }

  // Adobe-only: the "WCAG_..." label inside Labels: must match the Excel
  // reference sheet's row for the live Checkpoint EXACTLY (the row's Label
  // column, full text) — not just have a matching SC number. Also checks
  // SeverityN_Accessibility capitalization, if that label is present.
  async function checkLabelsWcagTag(detailsText, checkpointText) {
    const wcagLabel = extractWcagLabel(detailsText);
    if (!wcagLabel) {
      return { ok: false, detail: "No WCAG_... label found in the Labels section." };
    }

    const { row, error } = await lookupWcagReferenceRow(checkpointText);
    if (!row) return { ok: false, detail: `${error} Can't verify "Labels: WCAG_" against Excel.` };

    const expectedLabel = String(row.label || "").trim();
    if (!expectedLabel) {
      return { ok: false, detail: "Excel reference row has no value in the Label column." };
    }

    if (normalizeForExactMatch(wcagLabel.raw) !== normalizeForExactMatch(expectedLabel)) {
      return {
        ok: false,
        detail: `"${wcagLabel.raw}" doesn't exactly match Excel (per Checkpoint): "${expectedLabel}".`,
        suggestedText: expectedLabel,
        fix: {
          target: "details",
          apply: (text) => text.replace(/WCAG[_-]?\d+[._]\d+[._]\d+([-_][A-Za-z0-9_-]*)?/i, expectedLabel),
        },
      };
    }

    const severityToken = extractSeverityLabelToken(detailsText);
    if (severityToken && !/^Severity[123]_Accessibility$/.test(severityToken)) {
      const corrected = `Severity${severityToken.match(/[123]/)[0]}_Accessibility`;
      return {
        ok: false,
        detail: `Severity label "${severityToken}" should be capitalized like "Severity1_Accessibility".`,
        suggestedText: corrected,
        fix: { target: "details", apply: (text) => text.replace(/severity[1-4]_accessibility/i, corrected) },
      };
    }
    return { ok: true, detail: "" };
  }

  // Given a live Impact value, returns the Severity number it requires
  // (Critical -> 1, Serious/Moderate -> 2, Minor -> 3), or null if the Impact
  // text doesn't match a known value.
  function expectedSeverityNumberForImpact(impactText) {
    const norm = String(impactText || "").trim().toLowerCase();
    if (norm === "critical") return 1;
    if (norm === "serious" || norm === "moderate") return 2;
    if (norm === "minor") return 3;
    return null;
  }

  // SeverityN_Accessibility is mandatory for every issue. Impact (read live
  // off the page) is the source of truth: this derives the Severity label the
  // issue *should* have from Impact, then checks that against what's actually
  // in Labels — flag if they disagree, rather than starting from the Severity
  // label and treating Impact as secondary.
  function checkSeverityImpactConsistency(detailsText, impactText) {
    const token = extractSeverityLabelToken(detailsText);
    const actualSeverityNum = token ? Number(token.match(/[1-4]/)[0]) : null;

    if (!actualSeverityNum) {
      // No fix offered — where to insert a brand-new Labels line is
      // ambiguous, unlike correcting one that's already present.
      return { ok: false, detail: "SeverityN_Accessibility label is missing from Labels \u2014 required for every issue." };
    }

    const impactNorm = String(impactText || "").trim();
    if (!impactNorm) {
      return {
        ok: false,
        detail: `Couldn't read the live Impact field to determine the required Severity label (Details currently has Severity${actualSeverityNum}_Accessibility).`,
      };
    }

    const expectedSeverityNum = expectedSeverityNumberForImpact(impactNorm);
    if (!expectedSeverityNum) {
      return {
        ok: false,
        detail: `Impact "${impactText}" doesn't match a known severity mapping (Critical/Serious/Moderate/Minor).`,
      };
    }

    if (expectedSeverityNum !== actualSeverityNum) {
      const corrected = `Severity${expectedSeverityNum}_Accessibility`;
      return {
        ok: false,
        detail: `Impact "${impactText}" requires Severity${expectedSeverityNum}_Accessibility, but Details has Severity${actualSeverityNum}_Accessibility.`,
        suggestedText: corrected,
        fix: { target: "details", apply: (text) => text.replace(/severity[1-4]_accessibility/i, corrected) },
      };
    }
    return { ok: true, detail: "" };
  }

  // Severity is checked against the reference sheet (Type "Severity", Key = Impact,
  // Label = SeverityN_Accessibility) so the sheet is the source of truth for every
  // checkpoint, including Resize / Reflow (1.4.4, 1.4.10, 1.4.12). Falls back to the
  // built-in mapping when the sheet has no row for the Impact.
  async function checkSeverityAgainstSheet(detailsText, impactText) {
    let row = null;
    try {
      const byType = await loadReferenceData();
      if (byType) row = lookupByKey(byType, "Severity", impactText);
    } catch (e) { row = null; }
    const m = row && String(row.label || "").match(/severity([1-4])_accessibility/i);
    if (!m) return checkSeverityImpactConsistency(detailsText, impactText);
    const token = extractSeverityLabelToken(detailsText);
    if (!token) return { ok: false, detail: "SeverityN_Accessibility label is missing from Labels \u2014 required for every issue." };
    const expected = `Severity${m[1]}_Accessibility`;
    if (token.toLowerCase() === expected.toLowerCase()) return { ok: true, detail: "" };
    return {
      ok: false,
      detail: `Severity error: reference sheet says Impact "${impactText}" = ${expected}, but Details has ${token}. It will be changed to ${expected}.`,
      suggestedText: expected,
      fix: { target: "details", apply: (text) => text.replace(/severity[1-4]_accessibility/i, expected) },
    };
  }

  // Rebuilds a corrected Summary using the current title text (unwrapped if
  // it was already wrapped) plus the Screen Name/Elements pulled fresh from
  // Details — same logic the Summary Update tab's regenerate() uses, exposed
  // here so the Sanity "Correct" action can apply the identical fix.
  function buildCorrectedSummary(currentSummaryText, detailsText, project, customPrefix) {
    const screenName = extractScreenNameFromDetails(detailsText);
    const elements = extractElementsFromText(detailsText);
    const expectedElementsSummary = formatElementsSummary(elements);
    const modifiedTitle = unwrapIfAlreadyWrapped(currentSummaryText, customPrefix, project);
    const prefix = buildTitlePrefix(project, modifiedTitle, screenName, customPrefix);
    return `${prefix} (${expectedElementsSummary})`;
  }

  // Runs every applicable check and returns an ordered list of
  // { name, ok, detail, suggestedText?, fix? }, in the same top-to-bottom
  // order the corresponding fields appear in the issue (Summary/Screenshot
  // first, then Environment, then Steps to reproduce, then Remediation/Labels
  // near the bottom) so a failure is easy to locate. Each name is prefixed
  // with the field label it corresponds to. Where a single correct value can
  // be determined, `fix` describes how to apply it (target: "summary" or
  // "details", apply: (text) => correctedText) and `suggestedText` is the
  // human-readable value to show for copy/paste. project is "adobe" or
  // "yahoo" — the WCAG/Labels/Severity checks are Adobe-only, since Yahoo
  // issues have no Labels: section at all.
  async function runSanityChecks({
    project,
    summaryText,
    detailsText,
    screenshotFound,
    hasScreenshot,
    severityText,
    checkpointText,
    customPrefix,
    native,
  }) {
    const results = [];

    let summaryOk;
    let summaryDetail;
    if (customPrefix) {
      const wrappedCustom = parseWrappedSummaryCustom(summaryText, customPrefix, project);
      summaryOk = !!wrappedCustom && wrappedCustom.hasPrefix;
      const basePrefixDisplay = project === "yahoo" ? "" : "[Accessibility]";
      summaryDetail = summaryOk
        ? ""
        : `Summary doesn't match the custom prefix format: expected "${basePrefixDisplay}[${customPrefix}] - Issue Description - Page name (issue elements)".`;
    } else {
      const wrapped = parseWrappedSummary(summaryText);
      summaryOk = !!wrapped && wrappedFormatMatchesProject(wrapped, project);
      const projectLabel = project === "yahoo" ? "Yahoo" : "Adobe";
      const expectedStructure =
        project === "yahoo"
          ? "Issue Description - Page Name (issue elements)"
          : "[Accessibility] - Issue Description - Page name (issue elements)";
      summaryDetail = summaryOk ? "" : `Summary doesn't match ${projectLabel} format: expected "${expectedStructure}".`;
    }
    results.push({
      name: "Summary: Format",
      ok: summaryOk,
      detail: summaryDetail,
      suggestedText: summaryOk ? undefined : buildCorrectedSummary(summaryText, detailsText, project, customPrefix),
      fix: summaryOk
        ? undefined
        : {
            target: "summary",
            apply: (text, det) => buildCorrectedSummary(text, det || detailsText, project, customPrefix),
          },
    });

    results.push({
      name: "Attachments",
      ok: !!hasScreenshot,
      detail: hasScreenshot
        ? ""
        : screenshotFound
        ? "The Attachments section was found but nothing is attached."
        : `Couldn't find the Attachments section on the page (looked for the "Attachments" label, then ${
            native ? PAGE_SELECTORS.attachments.native : PAGE_SELECTORS.attachments.web
          }).`,
    });

    // Description is optional: only check it when a "Description:" heading is present.
    const descLoc = locateDescriptionSection(detailsText);
    if (descLoc) {
      const descOk = descLoc.content.length > 0;
      results.push({
        name: "Description:",
        ok: descOk,
        detail: descOk ? "" : 'The "Description:" heading has no text under it.',
        needsInput: {
          target: "details",
          apply: (text, other, userValue) => insertDescriptionSection(text, userValue),
        },
        inputDefault: "",
        inputPlaceholder: "Type the Description",
      });
    }

    const authCheck = checkAuthenticationState(detailsText);
    results.push({
      name: "Authentication State: Logged In/Out",
      ok: authCheck.ok,
      detail: authCheck.detail,
      suggestedText: authCheck.suggestedText,
      needsInput: authCheck.needsInput,
      inputDefault: authCheck.inputDefault,
      inputPlaceholder: authCheck.inputPlaceholder,
    });

    // Native apps have no URL to open, so the Step 1 URL check is skipped.
    if (!native) {
      const stepOneUrlCheck = checkStepOneOpensUrl(detailsText, checkpointText);
      let stepOneFix;
      let stepOneSuggestion;
      if (!stepOneUrlCheck.ok) {
        const insertion = autoInsertStepOneIfMissing(detailsText, checkpointText);
        if (insertion.changed) {
          stepOneSuggestion = `1. ${insertion.stepText}`;
          stepOneFix = {
            target: "details",
            apply: (text) => fixStepsNumberingInDetails(autoInsertStepOneIfMissing(text, checkpointText).text, 1),
          };
        }
      }
      results.push({
        name: "Steps to reproduce: Step 1 Opens the URL",
        ok: stepOneUrlCheck.ok,
        detail: stepOneUrlCheck.detail,
        suggestedText: stepOneSuggestion,
        fix: stepOneFix,
      });
    }

    const stepsCheck = checkStepsIssueTypeConsistency(detailsText);
    results.push({
      name: "Steps to reproduce: Step 1 vs Issue Type",
      ok: stepsCheck.ok,
      detail: stepsCheck.detail,
    });

    const resourceLinkCheck = checkResourceLinkLabel(detailsText);
    results.push({
      name: "Resource Link: Label",
      ok: resourceLinkCheck.ok,
      detail: resourceLinkCheck.detail,
      suggestedText: resourceLinkCheck.suggestedText,
      fix: resourceLinkCheck.fix,
    });

    const resourceLinkSpacingCheck = checkResourceLinkSpacing(detailsText);
    results.push({
      name: "Resource Link: Spacing before Screen Name",
      ok: resourceLinkSpacingCheck.ok,
      detail: resourceLinkSpacingCheck.detail,
      suggestedText: resourceLinkSpacingCheck.suggestedText,
      fix: resourceLinkSpacingCheck.fix,
    });

    if (project !== "yahoo") {
      const wcagScCheck = await checkApplicableWcagScField(detailsText, checkpointText);
      results.push({
        name: "Applicable WCAG Success Criterion:",
        ok: wcagScCheck.ok,
        detail: wcagScCheck.detail,
        suggestedText: wcagScCheck.suggestedText,
        fix: wcagScCheck.fix,
      });

      const labelsWcagCheck = await checkLabelsWcagTag(detailsText, checkpointText);
      results.push({
        name: "Labels: WCAG_",
        ok: labelsWcagCheck.ok,
        detail: labelsWcagCheck.detail,
        suggestedText: labelsWcagCheck.suggestedText,
        fix: labelsWcagCheck.fix,
      });

      const severityCheck = await checkSeverityAgainstSheet(detailsText, severityText);
      results.push({
        name: "Labels: Severity vs Impact",
        ok: severityCheck.ok,
        detail: severityCheck.detail,
        suggestedText: severityCheck.suggestedText,
        fix: severityCheck.fix,
      });
    }

    if (native) {
      // Kept last so their fixes run after every other fix has been applied.
      const snippetOk = !hasCodeSnippetSection(detailsText);
      results.push({
        name: "Code Snippet: Not used in Native",
        ok: snippetOk,
        detail: snippetOk ? "" : 'A "Code Snippet:" section is present \u2014 native issues don\'t have one.',
        suggestedText: snippetOk ? undefined : '(remove "Code Snippet:" and its spacing)',
        fix: snippetOk
          ? undefined
          : {
              target: "details",
              apply: (text) => normalizeNativeSectionSpacing(removeCodeSnippetSection(text)),
            },
      });

      const plainDetails = String(detailsText || "").replace(/\r/g, "").replace(/\s+$/, "");
      const spacingOk = normalizeNativeSectionSpacing(detailsText) === plainDetails;
      results.push({
        name: "Sections: Heading spacing",
        ok: spacingOk,
        detail: spacingOk
          ? ""
          : "Each heading (Description:, Environment:, Context:, \u2026) needs exactly one blank line before it, none after it, and no trailing spaces.",
        suggestedText: spacingOk ? undefined : "(one blank line before every heading)",
        fix: spacingOk
          ? undefined
          : { target: "details", apply: (text) => normalizeNativeSectionSpacing(text) },
      });
    }

    return results;
  }

  // Renders the tick/cross list + failed-only summary as compact rows (same
  // visual language as the existing "Status & Checks" panel — small text
  // lines, red for failures) instead of one large monospace block, so it
  // stays tidy without changing the popup's fixed size. Failed items that
  // have a deterministic `fix` get a checkbox; checking one or more and
  // clicking "Correct" applies just those fixes and re-writes the page.
  function renderSanityResults(container, results, actions) {
    container.innerHTML = "";

    results.forEach((r) => {
      const line = document.createElement("div");
      line.className = "count-badge" + (r.ok ? "" : " status-error");
      line.textContent = `${r.ok ? "\u2714" : "\u2716"} ${r.name}`;
      container.appendChild(line);
    });

    const failed = results.filter((r) => !r.ok);
    const summaryLine = document.createElement("div");
    summaryLine.className = "count-badge" + (failed.length ? " status-error" : "");
    summaryLine.style.fontWeight = "700";
    summaryLine.style.marginTop = "4px";
    summaryLine.textContent = failed.length ? `Failed (${failed.length}):` : "All sanity checks passed.";
    container.appendChild(summaryLine);

    const checkboxEntries = [];
    let selectAllCheckbox = null;

    if (failed.some((r) => r.fix)) {
      const selectAllRow = document.createElement("div");
      selectAllRow.style.display = "flex";
      selectAllRow.style.alignItems = "center";
      selectAllRow.style.gap = "6px";
      selectAllRow.style.margin = "4px 0 2px";

      selectAllCheckbox = document.createElement("input");
      selectAllCheckbox.type = "checkbox";
      selectAllCheckbox.setAttribute("aria-label", "Select all fixes");
      selectAllCheckbox.checked = true;
      selectAllRow.appendChild(selectAllCheckbox);

      const selectAllLabel = document.createElement("span");
      selectAllLabel.className = "count-badge";
      selectAllLabel.style.margin = "0";
      selectAllLabel.style.fontWeight = "600";
      selectAllLabel.textContent = "Select all";
      selectAllRow.appendChild(selectAllLabel);

      container.appendChild(selectAllRow);

      selectAllCheckbox.addEventListener("change", () => {
        checkboxEntries.forEach((c) => {
          c.checkbox.checked = selectAllCheckbox.checked;
        });
      });
    }

    failed.forEach((r) => {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "flex-start";
      row.style.gap = "6px";
      row.style.margin = "2px 0";

      // Some checks (e.g. Authentication State) have no single deterministic
      // correct value — only a human can say which one is right. For these,
      // build the fix around a live text input's value instead of a fixed
      // apply() computed ahead of time, so "Correct" uses whatever the user
      // actually typed at the moment they click it.
      let inputEl = null;
      if (r.needsInput && !r.fix) {
        inputEl = document.createElement("input");
        inputEl.type = "text";
        inputEl.setAttribute("aria-label", `Value for ${r.name}`);
        inputEl.value = r.inputDefault || "";
        inputEl.placeholder = r.inputPlaceholder || "";
        inputEl.style.fontSize = "11.5px";
        inputEl.style.padding = "3px 6px";
        inputEl.style.marginTop = "2px";
        inputEl.style.width = "100%";
        inputEl.style.maxWidth = "220px";
        r.fix = {
          target: r.needsInput.target,
          apply: (text, other) => r.needsInput.apply(text, other, inputEl.value),
        };
      }

      if (r.fix) {
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.setAttribute("aria-label", `Apply fix: ${r.name}`);
        checkbox.checked = true;
        checkbox.style.marginTop = "3px";
        checkbox.style.flexShrink = "0";
        checkbox.addEventListener("change", () => {
          if (!checkbox.checked && selectAllCheckbox) selectAllCheckbox.checked = false;
          else if (selectAllCheckbox && checkboxEntries.every((c) => c.checkbox.checked)) {
            selectAllCheckbox.checked = true;
          }
        });
        checkboxEntries.push({ checkbox, result: r });
        row.appendChild(checkbox);
      } else {
        const spacer = document.createElement("span");
        spacer.style.width = "16px";
        spacer.style.flexShrink = "0";
        row.appendChild(spacer);
      }

      const textCol = document.createElement("div");
      textCol.style.flex = "1";

      const detailLine = document.createElement("div");
      detailLine.className = "count-badge status-error";
      detailLine.style.margin = "0";
      const failureLabel = document.createElement("strong");
      failureLabel.textContent = "Failure: ";
      detailLine.appendChild(failureLabel);
      detailLine.appendChild(document.createTextNode(`${r.name}: `));
      renderTextWithHighlightedQuotes(detailLine, r.detail || "See check above.", true);
      textCol.appendChild(detailLine);

      if (inputEl) {
        textCol.appendChild(inputEl);
      } else if (r.suggestedText) {
        const suggestLine = document.createElement("div");
        suggestLine.className = "count-badge status-error";
        suggestLine.style.margin = "0";
        const fixLabel = document.createElement("strong");
        fixLabel.textContent = "Fix: ";
        suggestLine.appendChild(fixLabel);
        const truncatedSuggestion = truncateWholeValue(r.suggestedText);
        suggestLine.appendChild(document.createTextNode(truncatedSuggestion.text));
        textCol.appendChild(suggestLine);
      }

      row.appendChild(textCol);
      container.appendChild(row);
    });

    if (checkboxEntries.length && actions && actions.onCorrect) {
      const correctBtn = document.createElement("button");
      correctBtn.className = "action-btn";
      correctBtn.type = "button";
      correctBtn.textContent = "Correct";
      correctBtn.style.marginTop = "8px";
      container.appendChild(correctBtn);

      correctBtn.addEventListener("click", async () => {
        const selected = checkboxEntries.filter((c) => c.checkbox.checked).map((c) => c.result);
        if (!selected.length) return;
        correctBtn.disabled = true;
        correctBtn.textContent = "Correcting\u2026";
        try {
          await actions.onCorrect(selected);
          // On success, actions.onCorrect re-runs Sanity, which rebuilds this
          // whole container — no further cleanup needed here.
        } catch (err) {
          correctBtn.disabled = false;
          correctBtn.textContent = "Correct";
          const errLine = document.createElement("div");
          errLine.className = "count-badge status-error";
          errLine.textContent = "Correction error: " + err.message;
          container.appendChild(errLine);
        }
      });
    }
  }

  // Builds the read-only container used to display Sanity results — a plain
  // div (rows are appended by renderSanityResults), no fixed min-height so it
  // only takes up as much space as the current results need.
  function buildSanityOutputBlock() {
    const box = document.createElement("div");
    box.textContent = "";
    box.setAttribute("aria-live", "polite");
    return box;
  }

  // Runs the live-page read + all Sanity checks immediately (no artificial
  // delay) against whatever's currently in summaryEl.value/detailsEl.value,
  // and renders the result into outputEl with Correct-button wiring. summaryEl
  // and detailsEl just need a `.value` property — either a real form element
  // (kept in sync with the page) or a plain `{ value }` holder. customPrefix,
  // if provided, means Summary Format is checked against ONLY that custom
  // pattern instead of the normal Adobe/Yahoo convention.
  async function runSanityCheckNow({ project, summaryEl, detailsEl, outputEl, customPrefix, onClean, onResult, native }) {
    try {
      const tab = await getTargetTab();
      if (!tab || !tab.id) throw new Error("No active browser tab found.");
      const results = await injectInPage(tab.id, sanityPageExtractor, [!!native]);
      const liveData = results && results[0] ? results[0].result : {};
      const checks = await runSanityChecks({
        project,
        summaryText: summaryEl.value,
        detailsText: detailsEl.value,
        screenshotFound: liveData.screenshotFound,
        hasScreenshot: liveData.hasScreenshot,
        severityText: liveData.severity,
        checkpointText: liveData.checkpoint,
        customPrefix,
        native,
      });
      renderSanityResults(outputEl, checks, {
        onCorrect: (selected) =>
          applySanityCorrections({ project, summaryEl, detailsEl, outputEl, selected, customPrefix, onClean, onResult, native }),
      });
      // "Clean" means every check passed on THIS run — whether that's the very
      // first run right after Update, or a later run after Correct fixed
      // everything. onClean is optional; only the Summary Update tab uses it.
      if (onResult) onResult(checks);
      if (onClean && checks.every((c) => c.ok)) onClean();
    } catch (err) {
      outputEl.innerHTML = "";
      const errLine = document.createElement("div");
      errLine.className = "count-badge status-error";
      errLine.textContent = "Sanity check error: " + err.message;
      outputEl.appendChild(errLine);
    }
  }

  // Applies the fixes for just the checked failed items, writes the
  // corrected Summary/Details back to the live page, syncs summaryEl/detailsEl
  // to match, then immediately re-runs Sanity so the panel reflects the fix.
  async function applySanityCorrections({ project, summaryEl, detailsEl, outputEl, selected, customPrefix, onClean, onResult, native }) {
    const tab = await getTargetTab();
    if (!tab || !tab.id) throw new Error("No active browser tab found.");

    // Re-read the live page and re-run every check fresh before applying
    // anything. If the user clicks Correct again after a check has already
    // been resolved (by a prior Correct, or by anything else), this skips
    // reapplying its fix instead of blindly running it a second time.
    const liveResults = await injectInPage(tab.id, sanityPageExtractor, [!!native]);
    const liveData = liveResults && liveResults[0] ? liveResults[0].result : {};
    const freshChecks = await runSanityChecks({
      project,
      summaryText: summaryEl.value,
      detailsText: detailsEl.value,
      screenshotFound: liveData.screenshotFound,
      hasScreenshot: liveData.hasScreenshot,
      severityText: liveData.severity,
      checkpointText: liveData.checkpoint,
      customPrefix,
      native,
    });

    let summaryText = summaryEl.value;
    let detailsText = detailsEl.value;
    const skipped = [];

    selected.forEach((r) => {
      if (!r.fix) return;
      const stillFailing = freshChecks.find((c) => c.name === r.name && !c.ok);
      if (!stillFailing) {
        skipped.push(r.name);
        return;
      }
      if (r.fix.target === "summary") {
        summaryText = r.fix.apply(summaryText, detailsText);
      } else {
        detailsText = r.fix.apply(detailsText, summaryText);
      }
    });

    const writeResults = await injectInPage(tab.id, pageWriter, [summaryText, detailsText]);
    const writeResult = writeResults && writeResults[0] ? writeResults[0].result : null;
    if (!writeResult) throw new Error("Could not write corrections to the page.");
    noteWritten(summaryText, detailsText);

    summaryEl.value = summaryText;
    detailsEl.value = detailsText;

    if (skipped.length) {
      console.log("Correct: skipped already-resolved check(s):", skipped.join(", "));
    }

    await runSanityCheckNow({ project, summaryEl, detailsEl, outputEl, customPrefix, onClean, onResult, native });
  }

  // Kicks off the first Sanity run 1 second after a write (giving the page a
  // moment to settle), against whatever's currently in summaryEl.value/
  // detailsEl.value.
  function scheduleSanityCheck({ project, summaryEl, detailsEl, outputEl, customPrefix, onClean, onResult, native }) {
    outputEl.innerHTML = "";
    const waitingLine = document.createElement("div");
    waitingLine.className = "count-badge";
    waitingLine.textContent = "Performing sanity for this issue\u2026 (waiting for the page to update)";
    outputEl.appendChild(waitingLine);
    setTimeout(() => {
      runSanityCheckNow({ project, summaryEl, detailsEl, outputEl, customPrefix, onClean, onResult, native });
    }, 1000);
  }

  // Adobe: "[Accessibility] - <Modified title> - <Screen Name>"
  // Yahoo:  "<Modified title> - <Screen Name>" (no "[Accessibility] - " prefix)
  // Adobe's base prefix is always "[Accessibility]"; Yahoo has none. A custom
  // prefix is appended in its own brackets right after the base (no space) —
  // e.g. Adobe + "Win" -> "[Accessibility][Win] - Title - Screen (Elements)",
  // Yahoo + "Win" -> "[Win] - Title - Screen (Elements)" (no base to combine with).
  function buildTitlePrefix(project, modifiedTitle, screenName, customPrefix) {
    const basePrefix = project === "yahoo" ? "" : "[Accessibility]";
    if (customPrefix) {
      const combined = `${basePrefix}[${customPrefix}]`;
      return `${combined} - ${modifiedTitle} - ${screenName}`;
    }
    return basePrefix ? `${basePrefix} - ${modifiedTitle} - ${screenName}` : `${modifiedTitle} - ${screenName}`;
  }

  function getUpdatedTitleLabelText(project) {
    return project === "yahoo" ? "Update summary in Yahoo format" : "Update summary in adobe format";
  }

  // Recomputes the Updated Title field from its stored modifiedTitle/screenName
  // plus whatever "- Element" bullets are currently in the preview. Used both
  // when typing into the preview and when switching the Adobe/Yahoo toggle.
  function refreshUpdatedTitle(form, output) {
    const updatedTitleInput = form.querySelector('[data-key="updatedTitle"]');
    if (!updatedTitleInput || updatedTitleInput.dataset.modifiedTitle === undefined) return;
    const activeCustomPrefix = templateCustomPrefixManager ? templateCustomPrefixManager.getActivePrefix() : null;
    const prefix = buildTitlePrefix(
      templateState.project,
      updatedTitleInput.dataset.modifiedTitle,
      updatedTitleInput.dataset.screenName || "",
      activeCustomPrefix
    );
    const elements = extractElementsFromText(output ? output.value : "");
    updatedTitleInput.value = `${prefix} (${formatElementsSummary(elements)})`;
  }

  // Which project's report format to generate. "adobe" is the only one
  // implemented so far — buildTemplateText() branches on this once the
  // Yahoo format specifics are provided.
  const templateState = { project: "adobe" };

  // Set each time the Automation Template tab renders (see buildGetDataPanel).
  // Referenced by refreshUpdatedTitle/buildProjectRadios' onChange, which are
  // top-level functions rather than nested inside that tab's closure.
  let templateCustomPrefixManager = null;
  let templateDescPanel = null; // optional Description panel on the Automation Template tab

  function customPrefixStorageKey(tabKey, project) {
    return `customPrefix:${tabKey}:${project}`;
  }

  // Builds a self-contained "Custom prefix?" control: a checkbox that reveals
  // a text field + Lock button when checked. State (enabled/locked/prefix
  // value) persists per tab+project via chrome.storage, the same pattern as
  // the Yahoo Platform lock and Native Context lock. getProject() is called
  // fresh each time so the manager can be reloaded when the project radio
  // changes (each project has its own independent custom prefix).
  function buildCustomPrefixManager(tabKey, getProject, onChange) {
    let state = { enabled: false, locked: false, prefix: "" };

    const row = document.createElement("div");
    row.className = "inline-row";

    const labelCol = document.createElement("label"); // wraps the checkbox, so it is the checkbox's accessible name
    labelCol.className = "aligned-label-col";

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";

    const label = document.createElement("span");
    label.textContent = "Custom prefix?";

    labelCol.appendChild(checkbox);
    labelCol.appendChild(label);

    const input = document.createElement("input");
    input.type = "text";
    input.setAttribute("aria-label", "Custom prefix");
    input.placeholder = "[MyPrefix]";
    // Same sizing pattern as the Yahoo Platform field, but at roughly half
    // its width — a short prefix like "[Win]" doesn't need much room, and
    // keeping it compact leaves space for the label + Lock button on the
    // same line rather than pushing them to a second row.
    input.style.flex = "1";
    input.style.minWidth = "80px";
    input.style.maxWidth = "110px";
    input.style.display = "none";

    const lockBtn = document.createElement("button");
    lockBtn.className = "copy-btn";
    lockBtn.type = "button";
    lockBtn.style.display = "none";

    row.appendChild(labelCol);
    row.appendChild(input);
    row.appendChild(lockBtn);

    function storageKey() {
      return customPrefixStorageKey(tabKey, getProject());
    }

    function applyStateToUi() {
      checkbox.checked = !!state.enabled;
      input.value = state.prefix || "";
      input.disabled = !!state.locked;
      lockBtn.textContent = state.locked ? "\uD83D\uDD12 Locked" : "\uD83D\uDD13 Lock";
      input.style.display = state.enabled ? "" : "none";
      lockBtn.style.display = state.enabled ? "" : "none";
    }

    async function load() {
      const stored = await storageGet(storageKey());
      state = stored || { enabled: false, locked: false, prefix: "" };
      applyStateToUi();
    }

    checkbox.addEventListener("change", async () => {
      state = Object.assign({}, state, { enabled: checkbox.checked });
      await storageSet(storageKey(), state);
      applyStateToUi();
      onChange();
    });

    lockBtn.addEventListener("click", async () => {
      if (state.locked) {
        state = Object.assign({}, state, { locked: false });
      } else {
        state = { enabled: state.enabled, locked: true, prefix: input.value.trim() };
      }
      await storageSet(storageKey(), state);
      applyStateToUi();
      onChange();
    });

    load();

    return {
      row,
      // fieldRow is kept as a no-op empty element for callers that still
      // append it separately — everything now lives in `row` on one line.
      fieldRow: document.createDocumentFragment(),
      reload: load,
      // Returns the active custom prefix string if enabled+locked+non-empty,
      // else null (meaning: use the normal Adobe/Yahoo convention instead).
      getActivePrefix() {
        return state.enabled && state.locked && state.prefix ? state.prefix : null;
      },
    };
  }

  // Returns the Adobe/Yahoo project radio "buttons" as an array of <label>
  // elements so they can be placed inline with the other controls.
  function buildProjectRadios() {
    return ["adobe", "yahoo"].map((project) => {
      const optLabel = document.createElement("label");
      optLabel.className = "upload-btn";
      optLabel.style.display = "inline-flex";
      optLabel.style.alignItems = "center";
      optLabel.style.gap = "6px";
      optLabel.style.cursor = "pointer";

      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "tpl-project";
      radio.value = project;
      radio.checked = templateState.project === project;
      radio.addEventListener("change", async () => {
        if (radio.checked) {
          templateState.project = project;
          if (templateCustomPrefixManager) await templateCustomPrefixManager.reload();
          const output = document.getElementById("template-output");
          const form = document.getElementById("template-form");
          if (output && form) {
            output.value = buildTemplateText(collectFormValues(form));
            refreshUpdatedTitle(form, output);
          }
          const titleLabel = document.getElementById("updated-title-label");
          if (titleLabel) titleLabel.textContent = getUpdatedTitleLabelText(templateState.project);
        }
      });

      optLabel.appendChild(radio);
      optLabel.appendChild(document.createTextNode(project === "adobe" ? "Adobe" : "Yahoo"));
      return optLabel;
    });
  }

  // Fields that only get filled when there's real matching data for the current
  // Checkpoint/SC (reference sheet lookups) or Automation title (sheet match).
  // If any of these are blank, something failed to resolve for this issue —
  // logging anyway risks writing an incomplete/wrong report into the auditor.
  const REQUIRED_FOR_LOGGING = [
    { key: "wcagSc", label: "Applicable WCAG Success Criterion" },
    { key: "affectedUsers", label: "Affected User Population" },
    { key: "labels", label: "Labels" },
    { key: "expectedResults", label: "Expected Results" },
    { key: "actualResults", label: "Actual Results" },
    { key: "remediation", label: "Remediation Recommendation" },
  ];

  function findMissingRequiredFields(form) {
    return REQUIRED_FOR_LOGGING.filter((def) => {
      const input = form.querySelector(`[data-key="${def.key}"]`);
      return !input || !input.value || !input.value.trim();
    }).map((def) => def.label);
  }

  // ---------- Error message truncation & highlighting ----------
  //
  // Long quoted snippets (a full Remediation Recommendation paragraph, a
  // long Steps to reproduce line, etc.) used to get dumped into status
  // messages verbatim, making the panel very tall and burying the actual
  // problem in a wall of unrelated text. These helpers trim quoted content
  // down to ~20 characters of context (rounded to the nearest whole word)
  // on each side of the actual error, and wrap the erroring part itself in a
  // red-bordered <span> so it's immediately obvious what to look at.

  const ERROR_HIGHLIGHT_CONTEXT_CHARS = 20;

  // Trims the trailing ~maxChars characters of str, extending the cut
  // point outward to the nearest earlier space so a word isn't split.
  function trimTailToWord(str, maxChars) {
    if (str.length <= maxChars) return { text: str, truncated: false };
    let cut = str.length - maxChars;
    const nextSpace = str.indexOf(" ", cut);
    if (nextSpace !== -1 && nextSpace - cut <= 15) cut = nextSpace + 1;
    return { text: str.slice(cut), truncated: true };
  }

  // Trims the leading ~maxChars characters of str, pulling the cut point
  // back to the nearest later space so a word isn't split.
  function trimHeadToWord(str, maxChars) {
    if (str.length <= maxChars) return { text: str, truncated: false };
    let cut = maxChars;
    const lastSpace = str.lastIndexOf(" ", cut);
    if (lastSpace !== -1 && cut - lastSpace <= 15) cut = lastSpace;
    return { text: str.slice(0, cut), truncated: true };
  }

  // Builds { beforeText, beforeTruncated, errorText, afterText, afterTruncated }
  // for a known error span (errStart..errStart+errLen) inside a larger text —
  // used when the exact location of the problem within a long paragraph is
  // known (e.g. a dangling ":" at a specific position in a Remediation line).
  function buildHighlightSnippetAtIndex(fullText, errStart, errLen, contextChars) {
    const ctx = contextChars || ERROR_HIGHLIGHT_CONTEXT_CHARS;
    const str = String(fullText || "");
    const beforeFull = str.slice(0, errStart);
    const errorText = str.slice(errStart, errStart + errLen);
    const afterFull = str.slice(errStart + errLen);
    const before = trimTailToWord(beforeFull, ctx);
    const after = trimHeadToWord(afterFull, ctx);
    return {
      beforeText: before.text,
      beforeTruncated: before.truncated,
      errorText,
      afterText: after.text,
      afterTruncated: after.truncated,
    };
  }

  // Appends beforeText / a red-bordered errorText span / afterText into
  // container, with "(.....)" wherever context was truncated.
  function appendHighlightSnippet(container, snippet) {
    if (snippet.beforeTruncated) container.appendChild(document.createTextNode("(.....) "));
    if (snippet.beforeText) container.appendChild(document.createTextNode(snippet.beforeText));
    const errSpan = document.createElement("span");
    errSpan.textContent = snippet.errorText;
    errSpan.style.border = "1px solid #b3261e";
    errSpan.style.borderRadius = "3px";
    errSpan.style.padding = "0 3px";
    errSpan.style.margin = "0 1px";
    errSpan.style.fontWeight = "700";
    container.appendChild(errSpan);
    if (snippet.afterText) container.appendChild(document.createTextNode(snippet.afterText));
    if (snippet.afterTruncated) container.appendChild(document.createTextNode(" (.....)"));
  }

  // For a standalone quoted value that IS the error itself (no separate
  // "before/after" context needed — e.g. a mismatched WCAG label or a wrong
  // Step 1 sentence) — trims it to ~2x context chars total, word-rounded,
  // keeping the head and tail with "(.....)" in between if it's long.
  function truncateWholeValue(text, maxTotal) {
    const max = maxTotal || ERROR_HIGHLIGHT_CONTEXT_CHARS * 2 + 4;
    const str = String(text || "");
    if (str.length <= max) return { text: str, truncated: false };
    const headLen = Math.floor(max / 2);
    const tailLen = max - headLen;
    const head = trimHeadToWord(str, headLen).text;
    const tail = trimTailToWord(str, tailLen).text;
    return { text: `${head} (.....) ${tail}`, truncated: true };
  }

  // Scans text for "quoted" spans and appends it into container as a mix of
  // plain text nodes and (for error messages) red-bordered, truncated spans
  // for each quoted value — so any status message that embeds a quoted
  // snippet automatically gets it trimmed and highlighted, with no changes
  // needed at each call site. For non-error (pass/info) messages, quoted
  // values are still truncated for length but not boxed in red.
  function renderTextWithHighlightedQuotes(container, text, isError) {
    const str = String(text || "");
    const regex = /"([^"]*)"/g;
    let lastIndex = 0;
    let match;
    while ((match = regex.exec(str)) !== null) {
      container.appendChild(document.createTextNode(str.slice(lastIndex, match.index) + '"'));
      const truncated = truncateWholeValue(match[1], ERROR_HIGHLIGHT_CONTEXT_CHARS * 2 + 4);
      if (isError) {
        const span = document.createElement("span");
        span.textContent = truncated.text;
        span.style.border = "1px solid #b3261e";
        span.style.borderRadius = "3px";
        span.style.padding = "0 3px";
        span.style.fontWeight = "700";
        container.appendChild(span);
      } else {
        container.appendChild(document.createTextNode(truncated.text));
      }
      container.appendChild(document.createTextNode('"'));
      lastIndex = match.index + match[0].length;
    }
    container.appendChild(document.createTextNode(str.slice(lastIndex)));
  }

  function setStatus(el, text, isError) {
    el.classList.toggle("status-error", !!isError);
    el.innerHTML = "";
    if (!text) return;
    renderTextWithHighlightedQuotes(el, text, isError);
  }

  // Numbered, concise two-line failure format for the "Status & Checks"
  // panel — "N. Failure: <label> <what's wrong>" then "Fix: <what will
  // happen>", matching the same pattern used in the Sanity panel. Quoted
  // values inside failureText are auto-truncated/highlighted, same as setStatus.
  // The number itself is left blank here — renumberStatusChecks() fills it in
  // afterward based on which checks are actually visible, so hidden checks
  // (e.g. the Platform check on Adobe) don't leave gaps like "1, 3, 4...".
  function setStatusFailureFix(el, label, failureText, fixText) {
    el.classList.add("status-error");
    el.innerHTML = "";
    const failureLine = document.createElement("div");
    const numberSpan = document.createElement("strong");
    numberSpan.className = "status-check-number";
    failureLine.appendChild(numberSpan);
    const strong = document.createElement("strong");
    strong.textContent = "Failure: ";
    failureLine.appendChild(strong);
    failureLine.appendChild(document.createTextNode(`${label} `));
    renderTextWithHighlightedQuotes(failureLine, failureText, true);
    el.appendChild(failureLine);

    if (fixText) {
      const fixLine = document.createElement("div");
      const fixStrong = document.createElement("strong");
      fixStrong.textContent = "Fix: ";
      fixLine.appendChild(fixStrong);
      fixLine.appendChild(document.createTextNode(fixText));
      el.appendChild(fixLine);
    }
  }

  // Pass/OK line for the Status & Checks panel — number filled in later by
  // renumberStatusChecks(), same as setStatusFailureFix.
  function setStatusOk(el, text) {
    el.classList.remove("status-error");
    el.innerHTML = "";
    const numberSpan = document.createElement("strong");
    numberSpan.className = "status-check-number";
    el.appendChild(numberSpan);
    el.appendChild(document.createTextNode(text));
  }

  // Clears a Status & Checks line entirely (used when a check doesn't apply
  // yet, e.g. before Get Data has run) — stays empty so CSS :empty hides it.
  function setStatusEmpty(el) {
    el.classList.remove("status-error");
    el.innerHTML = "";
  }

  // Assigns sequential numbers to the "Status & Checks" panel based on which
  // checks are ACTUALLY visible right now, in the given fixed order — a check
  // that's empty/hidden (e.g. Platform on Adobe, where there's nothing to
  // compare yet) is skipped entirely rather than leaving a gap in the
  // numbering (previously a hardcoded "2." would just vanish, producing
  // "1, 3, 4, 5, 6"). Call this after all the checks for a given order/tab
  // have run and populated their elements.
  function renumberStatusChecks(elementsInOrder) {
    let n = 0;
    elementsInOrder.forEach((el) => {
      if (!el || !el.textContent || el.style.display === "none") return;
      const marker = el.querySelector(".status-check-number");
      if (!marker) return;
      n += 1;
      marker.textContent = `${n}. `;
    });
  }

  // ---------- Summary Update tab ----------
  //
  // For issues someone already wrote by hand (not generated via Get Data):
  // pulls the existing Summary + Page field live off the page, parses the
  // Screen Name and "- Element" bullets already sitting in the Details text,
  // and reformats just the Summary into the standard title convention —
  // the original Summary wording is kept as-is, only wrapped into the format.
  // Also flags if the live Page field disagrees with the Screen Name written
  // in Details, since that usually means one of them is stale.

  // Separate radio group from buildProjectRadios() (Automation Template tab)
  // since both can't safely share one DOM id, but they read/write the same
  // shared templateState.project so picking a project in one tab is
  // remembered if you switch to the other.
  // Takes a getter (current value) and setter (called with the newly picked
  // project) rather than touching shared state directly, so callers can keep
  // their own independent project selection if they don't want it shared.
  function buildSummaryUpdateProjectRadios(getValue, onChange) {
    return ["adobe", "yahoo"].map((project) => {
      const optLabel = document.createElement("label");
      optLabel.className = "upload-btn";
      optLabel.style.display = "inline-flex";
      optLabel.style.alignItems = "center";
      optLabel.style.gap = "6px";
      optLabel.style.cursor = "pointer";

      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "summary-update-project";
      radio.value = project;
      radio.checked = getValue() === project;
      radio.addEventListener("change", () => {
        if (radio.checked) onChange(project);
      });

      optLabel.appendChild(radio);
      optLabel.appendChild(document.createTextNode(project === "adobe" ? "Adobe" : "Yahoo"));
      return optLabel;
    });
  }

  // Parses the "Context:" section out of an already-written Details block.
  // Returns null if no "Context:" header is found at all. sectionStart/
  // sectionEnd are character offsets into the original text (from the start
  // of "Context:" up to but not including the next header), so the caller
  // can splice a replacement back in without disturbing anything else.
  function parseContextFromDetails(text) {
    const str = String(text || "");
    const startMatch = str.match(/context:/i);
    if (!startMatch) return null;

    const sectionStart = startMatch.index;
    const afterHeader = str.slice(sectionStart + startMatch[0].length);
    const endMatch = afterHeader.match(/\n\s*(steps to reproduce|expected results|actual results):/i);
    const contentEnd = endMatch ? endMatch.index : afterHeader.length;
    const sectionEnd = sectionStart + startMatch[0].length + contentEnd;

    const lines = afterHeader
      .slice(0, contentEnd)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length);

    let platform = null;
    let os = "";
    let browser = "";
    let tool = "";
    let assistiveTechnology = null;
    let hasPlatformLabel = false;
    let hasTestMethodLabel = false;

    lines.forEach((line) => {
      if (/^platform:/i.test(line)) {
        platform = line.replace(/^platform:\s*/i, "").trim();
        hasPlatformLabel = true;
      } else if (/^operating system:/i.test(line)) {
        os = line.replace(/^operating system:\s*/i, "").trim();
      } else if (/^browser:/i.test(line)) {
        browser = line.replace(/^browser:\s*/i, "").trim();
      } else if (/^assistive technology:/i.test(line)) {
        // e.g. "Assistive Technology: NVDA (Version: 2025.3.1)" — captured
        // separately so it survives reformatting instead of being treated as
        // an unlabeled line and overwritten by the real Test Method line.
        assistiveTechnology = line.replace(/^assistive technology:\s*/i, "").trim();
      } else if (/^test method:/i.test(line)) {
        tool = line.replace(/^test method:\s*/i, "").trim();
        hasTestMethodLabel = true;
      } else {
        // Unlabeled line = the old-style bare tool description
        // (e.g. "Chrome on Windows using axe DevTools Chrome browser extension").
        tool = line;
      }
    });

    return {
      sectionStart,
      sectionEnd,
      platform,
      os,
      browser,
      tool,
      assistiveTechnology,
      hasPlatformLabel,
      hasTestMethodLabel,
      // Already has both labels -> someone (or this tool) already reformatted
      // it for Yahoo; don't touch it again.
      alreadyFormatted: hasPlatformLabel && hasTestMethodLabel,
    };
  }

  // Builds just the Yahoo-format Context block text (no surrounding blank
  // lines — spliceContextIntoDetails handles spacing when merging it back in).
  // Assistive Technology (if present) sits between Browser and Test Method —
  // Platform gets added at the top, so Test Method stays the last line either way.
  function buildYahooContextBlock(parsed, platformValue) {
    const lines = ["Context:", `Platform: ${platformValue || ""}`, `Operating System: ${parsed.os || ""}`, `Browser: ${parsed.browser || ""}`];
    if (parsed.assistiveTechnology) {
      lines.push(`Assistive Technology: ${parsed.assistiveTechnology}`);
    }
    lines.push(`Test Method: ${parsed.tool || ""}`);
    return lines.join("\n");
  }

  // Builds the Adobe-format Context block: no "Platform:" line at all, and
  // the tool description is bare (no "Test Method:" label prefix).
  function buildAdobeContextBlock(parsed) {
    return ["Context:", `Operating System: ${parsed.os || ""}`, `Browser: ${parsed.browser || ""}`, `${parsed.tool || ""}`].join(
      "\n"
    );
  }

  // Adobe issues should never have a "Platform:" line or a "Test Method:"
  // label in Context — those are Yahoo-only additions. If either is present
  // (e.g. left over from switching the Project toggle, or from a Yahoo-style
  // paste), strip them back to Adobe's bare format. No-op if neither is present.
  function stripYahooContextArtifactsForAdobe(detailsText) {
    const parsed = parseContextFromDetails(detailsText);
    if (!parsed) return detailsText;
    if (!parsed.hasPlatformLabel && !parsed.hasTestMethodLabel) return detailsText;
    return spliceContextIntoDetails(detailsText, parsed, buildAdobeContextBlock(parsed));
  }

  // Replaces the original Context section (using the offsets from
  // parseContextFromDetails) with newContextBlock, normalizing to exactly
  // one blank line before and after.
  function spliceContextIntoDetails(fullText, parsed, newContextBlock) {
    const before = fullText.slice(0, parsed.sectionStart).replace(/\s+$/, "");
    const after = fullText.slice(parsed.sectionEnd).replace(/^\s+/, "");
    return `${before}\n\n${newContextBlock}\n\n${after}`;
  }

  function renderSummaryUpdateMode() {
    const isExtension = typeof chrome !== "undefined" && chrome.scripting && chrome.tabs;
    let lastExtracted = null; // { summary, pageField, details }
    let originalSummary = null; // captured once on first Get Data, reused on repeat clicks
    let summaryProject = "adobe"; // independent from the Automation Template tab's toggle
    let lastParsedContext = null; // result of parseContextFromDetails(), refreshed each Get Data
    let platformState = { value: "", locked: false }; // persisted via chrome.storage — sticky across issues
    let nativeContextState = { locked: false, text: "" }; // pasted Environment & Context block, per device type, persisted via chrome.storage
    let currentTitleText = ""; // Summary title with any prefix/screen/elements wrapper removed (set by regenerate)

    // Everything that is set once per issue type sits in one compact "Setup"
    // card: Device Type, Project, Custom prefix, Yahoo Platform, Native context.
    const setupCard = document.createElement("section");
    setupCard.className = "setup-card";
    setupCard.setAttribute("aria-label", "Setup");
    els.content.appendChild(setupCard);

    const deviceTypeRow = buildDeviceTypeRow(() => {
      loadNativeContextState();
      refreshDescPanelForDevice();
      refreshAllStatusChecks();
    });
    setupCard.appendChild(deviceTypeRow);

    const radioRow = document.createElement("div");
    radioRow.className = "inline-row";
    const summaryProjectLabel = document.createElement("label");
    summaryProjectLabel.className = "aligned-label-col";
    summaryProjectLabel.textContent = "Project:";
    radioRow.appendChild(summaryProjectLabel);
    buildSummaryUpdateProjectRadios(
      () => summaryProject,
      async (project) => {
        summaryProject = project;
        storageSet("summaryProjectChoice", project);
        if (summaryCustomPrefixManager) await summaryCustomPrefixManager.reload();
        refreshAllStatusChecks();
      }
    ).forEach((el) => radioRow.appendChild(el));
    setupCard.appendChild(radioRow);

    setupCard.appendChild(radioRow);

    const summaryCustomPrefixManager = buildCustomPrefixManager(
      "summaryUpdate",
      () => summaryProject,
      () => {
        refreshAllStatusChecks();
      }
    );
    setupCard.appendChild(summaryCustomPrefixManager.row);
    setupCard.appendChild(summaryCustomPrefixManager.fieldRow);
    storageGet("summaryProjectChoice").then((p) => {
      if (p && p !== summaryProject) {
        const radio = radioRow.querySelector(`input[type=radio][value="${p}"]`);
        if (radio) { radio.checked = true; radio.dispatchEvent(new Event("change")); }
      }
    });

    // ---- Platform field with lock icon (Yahoo only) ----
    const platformRow = document.createElement("div");
    platformRow.className = "inline-row";
    platformRow.style.display = "none";

    const platformLabel = document.createElement("label");
    platformLabel.className = "aligned-label-col";
    platformLabel.textContent = "Platform:";
    platformLabel.setAttribute("for", "platform-input");

    const platformInput = document.createElement("input");
    platformInput.type = "text";
    platformInput.id = "platform-input";
    platformInput.style.flex = "1";
    platformInput.style.minWidth = "160px";

    const lockBtn = document.createElement("button");
    lockBtn.className = "copy-btn";
    lockBtn.type = "button";

    platformRow.appendChild(platformLabel);
    platformRow.appendChild(platformInput);
    platformRow.appendChild(lockBtn);
    setupCard.appendChild(platformRow);

    async function loadPlatformState() {
      const stored = await storageGet("summaryUpdatePlatform");
      platformState = stored || { value: "", locked: false };
      applyPlatformStateToUi();
    }

    function applyPlatformStateToUi() {
      platformInput.value = platformState.value || "";
      platformInput.disabled = !!platformState.locked;
      lockBtn.textContent = platformState.locked ? "\uD83D\uDD12 Locked" : "\uD83D\uDD13 Lock";
    }

    lockBtn.addEventListener("click", async () => {
      if (platformState.locked) {
        platformState.locked = false;
      } else {
        platformState.value = platformInput.value.trim();
        platformState.locked = true;
      }
      await storageSet("summaryUpdatePlatform", platformState);
      applyPlatformStateToUi();
      refreshAllStatusChecks();
    });

    loadPlatformState();

    // ---- Native App Context panel (Android Native / iOS Native only) ----
    // ONE pasted "Environment & Context" block per Device Type, locked until
    // the user unlocks it (collapses once locked). Only its last
    // "<Device> using ..." line is regenerated for each issue — everything else
    // is used exactly as locked.
    const nativePanel = document.createElement("div");
    nativePanel.className = "errors-section";
    nativePanel.style.display = "none";

    const nativeDetails = document.createElement("details");
    nativeDetails.className = "native-context";
    const nativeSummary = document.createElement("summary");
    nativeDetails.appendChild(nativeSummary);

    const nativeInputWrap = document.createElement("div");
    nativeInputWrap.className = "template-field";
    const nativeInputLabel = document.createElement("label");
    nativeInputLabel.setAttribute("for", "native-context-input");
    nativeInputLabel.textContent = "Paste the block (its last \u201C\u2026 using \u2026\u201D line is generated per issue)";
    const nativeInput = document.createElement("textarea");
    nativeInput.id = "native-context-input";
    nativeInput.spellcheck = false;
    nativeInput.placeholder = [
      "(Nothing pasted yet \u2014 paste your block here, then click Lock. Example:)",
      "",
      "Environment:",
      "Testing Application: Adobe Premiere",
      "Authentication State: Logged In",
      "",
      "Context:",
      "Device: Galaxy S26",
      "Operating System: Android",
      "Android Version: 16",
      "Adobe Premiere Version: 26.6.0",
    ].join("\n");
    nativeInputWrap.appendChild(nativeInputLabel);
    nativeInputWrap.appendChild(nativeInput);
    nativeDetails.appendChild(nativeInputWrap);

    const nativeLockRow = document.createElement("div");
    nativeLockRow.className = "native-actions";
    const nativeLockBtn = document.createElement("button");
    nativeLockBtn.className = "copy-btn";
    nativeLockBtn.type = "button";
    nativeLockRow.appendChild(nativeLockBtn);
    nativeDetails.appendChild(nativeLockRow);
    nativePanel.appendChild(nativeDetails);

    const nativeContextWarn = document.createElement("div");
    nativeContextWarn.className = "count-badge";
    nativeContextWarn.setAttribute("role", "status");
    nativePanel.appendChild(nativeContextWarn);

    // Per-issue choice, so it stays outside the collapsible block.
    const nativeToolRow = document.createElement("div");
    nativeToolRow.className = "inline-row";
    nativeToolRow.style.margin = "6px 0 0";
    const nativeToolLabel = document.createElement("label");
    nativeToolLabel.className = "aligned-label-col";
    nativeToolLabel.setAttribute("for", "native-tool-select");
    nativeToolLabel.textContent = "Tool line:";
    const nativeToolSelect = document.createElement("select");
    nativeToolSelect.id = "native-tool-select";
    nativeToolSelect.className = "inline-select";
    [
      ["auto", "Auto-detect"],
      ["app", "Application"],
      ["screenReader", "Screen reader"],
      ["contrast", "Color Contrast Analyzer"],
    ].forEach(([value, text]) => {
      const opt = document.createElement("option");
      opt.value = value;
      opt.textContent = text;
      nativeToolSelect.appendChild(opt);
    });
    nativeToolRow.appendChild(nativeToolLabel);
    nativeToolRow.appendChild(nativeToolSelect);
    nativePanel.appendChild(nativeToolRow);

    setupCard.appendChild(nativePanel);

    // Output preview — appended further down, next to the other outputs.
    const nativeContextBlock = buildFieldBlock("Environment & Context (Native format)", "");
    nativeContextBlock.style.display = "none";
    const nativeContextTextarea = nativeContextBlock.querySelector("textarea");
    nativeContextTextarea.style.minHeight = "190px"; // show the whole block without scrolling

    // ---- Optional Description (shared panel; appended under Status & Checks) ----
    // Checkbox state is remembered separately for Native and Web device types
    // (Native defaults to on, Web to off).
    const descPanel = buildDescriptionPanel({ getTitle: () => currentTitleText });
    const descSection = descPanel.el;

    function refreshDescPanelForDevice() {
      const native = isNativeDeviceType(currentDeviceType);
      descPanel.useStorageKey(`descEnabled:summaryUpdate:${native ? "native" : "web"}`, native);
    }

    function loadDescriptionFromPage() {
      if (!lastExtracted) return;
      const loc = locateDescriptionSection(lastExtracted.details);
      const initialSummary = originalSummary || lastExtracted.summary || "";
      descPanel.load({
        key: [initialSummary, unwrapIfAlreadyWrapped(initialSummary, null, summaryProject)],
        existing: loc ? loc.content : "",
      });
    }

    function resetDescriptionPanel() {
      descPanel.reset();
    }

    // ---- Locked context block ----
    function getNativeTemplateText() {
      return nativeContextState.locked ? nativeContextState.text || "" : nativeInput.value;
    }

    // Summary line of the collapsible block: lock state + the app it's for.
    function refreshNativeSummary() {
      const parsed = parseNativeContextTemplate(getNativeTemplateText());
      const bits = ["Native App Context"];
      if (parsed.appName) bits.push(parsed.appName);
      bits.push(nativeContextState.locked ? "\uD83D\uDD12 locked" : parsed.lines.length ? "not locked" : "paste & lock");
      nativeSummary.textContent = bits.join(" \u00B7 ");
    }

    function applyNativeContextStateToUi() {
      nativeInput.value = nativeContextState.text || "";
      nativeInput.readOnly = !!nativeContextState.locked; // readonly (not disabled) keeps it focusable/selectable
      nativeInput.style.background = nativeContextState.locked ? "var(--bg)" : "";
      nativeLockBtn.textContent = nativeContextState.locked ? "\uD83D\uDD12 Locked (click to edit)" : "\uD83D\uDD13 Lock";
      nativeDetails.open = !nativeContextState.locked; // collapse once locked
      refreshNativeContextWarning();
    }

    function refreshNativeContextWarning() {
      refreshNativeSummary();
      const parsed = parseNativeContextTemplate(getNativeTemplateText());
      if (!parsed.lines.length) {
        setStatus(nativeContextWarn, "Nothing pasted yet \u2014 paste the Environment & Context block, then click Lock.", true);
        return;
      }
      const problems = [];
      if (!parsed.hasEnvironment) problems.push("no Environment: heading");
      if (!parsed.hasContext) problems.push("no Context: heading");
      if (!parsed.appName) problems.push("no Testing Application: line (its value is used in the \u201Cusing the \u2026 application\u201D line)");
      setStatus(nativeContextWarn, problems.length ? `Check the block \u2014 ${problems.join("; ")}.` : "", problems.length > 0);
    }

    async function loadNativeContextState() {
      const stored = await storageGet(nativeContextStorageKeyFor(currentDeviceType));
      if (stored && typeof stored.text === "string") {
        nativeContextState = stored;
      } else {
        // Carry over a context locked in the old seven-field panel, if any.
        const old = await storageGet(`nativeContext:${currentDeviceType}`);
        const f = old && old.fields ? old.fields : null;
        if (f && (f.testingApplication || f.device)) {
          const text = [
            "Environment:",
            `Testing Application: ${f.testingApplication || ""}`,
            `Authentication State: ${f.authState || ""}`,
            "",
            "Context:",
            `Device: ${f.device || ""}`,
            `Operating System: ${f.os || ""}`,
            `${f.os || "OS"} Version: ${f.osVersion || ""}`,
            `${f.testingApplication || "Application"} Version: ${f.appVersion || ""}`,
          ].join("\n");
          nativeContextState = { locked: !!old.locked, text };
          await storageSet(nativeContextStorageKeyFor(currentDeviceType), nativeContextState);
        } else {
          nativeContextState = { locked: false, text: "" };
        }
      }
      applyNativeContextStateToUi();
      refreshNativeContextPreview();
    }

    nativeLockBtn.addEventListener("click", async () => {
      if (nativeContextState.locked) {
        nativeContextState = { locked: false, text: nativeContextState.text || "" };
      } else {
        nativeContextState = { locked: true, text: nativeInput.value.replace(/\s+$/, "") };
      }
      await storageSet(nativeContextStorageKeyFor(currentDeviceType), nativeContextState);
      applyNativeContextStateToUi();
      refreshNativeContextPreview();
    });

    nativeInput.addEventListener("input", () => {
      refreshNativeContextWarning();
      refreshNativeContextPreview();
    });

    nativeToolSelect.addEventListener("change", refreshNativeContextPreview);

    // Which "<Device> using ..." line this issue needs. "Auto-detect" uses the
    // checkpoint (contrast SCs) and the issue wording; the dropdown overrides
    // it. The Auto-detect option itself shows what was detected.
    function resolveNativeVariant() {
      const choice = nativeToolSelect.value;
      let detected = null;
      if (lastExtracted) {
        detected = detectNativeToolVariant({
          checkpoint: lastExtracted.checkpoint,
          title: currentTitleText,
          pageDesc: lastExtracted.descText,
          details: lastExtracted.details,
        });
      }
      nativeToolSelect.options[0].textContent = detected
        ? `Auto-detect: ${NATIVE_TOOL_LABELS[detected]}`
        : "Auto-detect (after Get Data)";
      if (choice !== "auto") return choice;
      return detected || "app";
    }

    // Shows/hides the Native panels based on the current Device Type and
    // rebuilds the preview from the locked block + this issue's tool line. The
    // preview stays editable — whatever is in it at Update time is written.
    function refreshNativeContextPreview() {
      const isNative = isNativeDeviceType(currentDeviceType);
      nativePanel.style.display = isNative ? "" : "none";
      nativeContextBlock.style.display = isNative ? "" : "none";
      if (!isNative) return;
      nativeContextTextarea.value = buildNativeEnvironmentContextFromTemplate(
        getNativeTemplateText(),
        currentDeviceType,
        resolveNativeVariant()
      );
    }

    // The block to write: whatever is in the (editable) preview, or — if that
    // is somehow empty — rebuilt straight from the pasted/locked text.
    function currentNativeBlock() {
      return (
        nativeContextTextarea.value.trim() ||
        buildNativeEnvironmentContextFromTemplate(getNativeTemplateText(), currentDeviceType, resolveNativeVariant())
      );
    }

    // Final Details for Native device types: optional Description on top, the
    // locked Environment/Context block, no Code Snippet, one blank line before
    // every heading. Replaces the Web/Yahoo Context splice.
    function buildFinalDetailsTextNative() {
      if (!lastExtracted) return "";
      return assembleNativeDetails({
        details: lastExtracted.details,
        envContextBlock: currentNativeBlock(),
        description: descPanel.isEnabled() ? descPanel.getText() : null,
      });
    }

    loadNativeContextState();
    refreshDescPanelForDevice();

    const actionRow = document.createElement("div");
    actionRow.className = "controls-row";
    const getDataBtn = document.createElement("button");
    getDataBtn.className = "copy-btn";
    getDataBtn.type = "button";
    getDataBtn.textContent = "Get Data";

    const clearBtn = document.createElement("button");
    clearBtn.className = "copy-btn";
    clearBtn.type = "button";
    clearBtn.textContent = "Clear";

    const fixBtn = document.createElement("button");
    fixBtn.className = "action-btn";
    fixBtn.type = "button";
    fixBtn.textContent = "Get Data + Update";
    fixBtn.title = "Reads the page, then writes the corrected Summary and Details, then runs Sanity";

    // One main button (blue); the two small ones are for the step-by-step route.
    actionRow.appendChild(fixBtn);
    actionRow.appendChild(getDataBtn);
    actionRow.appendChild(clearBtn);
    els.content.appendChild(actionRow);

    // All status/error displays grouped together right under Get Data/Clear:
    // general status, Summary data mismatch, Page Name vs Screen Name, locked
    // Platform vs Details' existing Platform value, Steps numbering sequence,
    // and Remediation Recommendation.
    const errorsSection = document.createElement("div");
    errorsSection.className = "errors-section";

    const errorsHeading = document.createElement("div");
    errorsHeading.className = "errors-heading";
    errorsHeading.textContent = "Status & Checks";
    errorsSection.appendChild(errorsHeading);

    const statusMsg = document.createElement("div");
    statusMsg.className = "count-badge";
    errorsSection.appendChild(statusMsg);

    const summaryDataCheckMsg = document.createElement("div");
    summaryDataCheckMsg.className = "count-badge";
    errorsSection.appendChild(summaryDataCheckMsg);

    const platformCheckMsg = document.createElement("div");
    platformCheckMsg.className = "count-badge";
    platformCheckMsg.style.display = "none";
    errorsSection.appendChild(platformCheckMsg);

    const toolLineCheckMsg = document.createElement("div");
    toolLineCheckMsg.className = "count-badge";
    errorsSection.appendChild(toolLineCheckMsg);

    const stepOneUrlCheckMsg = document.createElement("div");
    stepOneUrlCheckMsg.className = "count-badge";
    errorsSection.appendChild(stepOneUrlCheckMsg);

    const stepsCheckMsg = document.createElement("div");
    stepsCheckMsg.className = "count-badge";
    errorsSection.appendChild(stepsCheckMsg);

    const remediationCheckMsg = document.createElement("div");
    remediationCheckMsg.className = "count-badge";
    errorsSection.appendChild(remediationCheckMsg);

    const pageCheckMsg = document.createElement("div");
    pageCheckMsg.className = "count-badge";
    errorsSection.appendChild(pageCheckMsg);

    // Screen Name = the Page field read from the auditor (on by default). Used for the
    // Summary and the "Screen Name:" line in Details when Update is clicked.
    let pageNameKeep = false; // "Keep original" for the current issue only
    const pageNameLabel = document.createElement("label");
    pageNameLabel.className = "desc-toggle page-toggle";
    const pageNameBox = document.createElement("input");
    pageNameBox.type = "checkbox";
    pageNameBox.checked = true;
    pageNameLabel.appendChild(pageNameBox);
    pageNameLabel.appendChild(document.createTextNode("Fix the Screen Name from the Page field"));
    pageNameLabel.title = "On Update, the Screen Name in the Summary and Details is replaced with the Page name read from the auditor";
    errorsSection.appendChild(pageNameLabel);
    storageGet("autoPageName").then((v) => {
      if (v && typeof v.enabled === "boolean") { pageNameBox.checked = v.enabled; if (lastExtracted) refreshAllStatusChecks(); }
    });
    pageNameBox.addEventListener("change", () => {
      pageNameKeep = false;
      storageSet("autoPageName", { enabled: pageNameBox.checked });
      if (lastExtracted) refreshAllStatusChecks();
      if (pageNameBox.checked) {
        showToolPopup({
          title: "Screen Name will be changed",
          message: "On Update, the Screen Name in the Summary and in Details will be replaced with the Page name read from the auditor form. Make sure the Page field is correct.",
          buttons: [
            { label: "OK" },
            { label: "Turn off", onClick: () => { pageNameBox.checked = false; storageSet("autoPageName", { enabled: false }); if (lastExtracted) refreshAllStatusChecks(); } },
          ],
        });
      }
    });
    // The Screen Name to use right now: the Page field when the box is ticked and the field has a value.
    function effectiveScreenName() {
      const fromDetails = lastExtracted ? extractScreenNameFromDetails(lastExtracted.details) : "";
      const page = lastExtracted ? String(lastExtracted.pageField || "").trim() : "";
      return pageNameBox.checked && !pageNameKeep && page ? page : fromDetails;
    }

    errorsSection.setAttribute("aria-live", "polite"); // status/check changes are announced
    els.content.appendChild(errorsSection);

    els.content.appendChild(descSection);

    const resultBlock = buildFieldBlock("Updated Summary", "");
    els.content.appendChild(resultBlock);
    els.content.appendChild(nativeContextBlock);
    const resultTextarea = resultBlock.querySelector("textarea");

    // ---- Context preview (Yahoo only) ----
    const contextStatusMsg = document.createElement("div");
    contextStatusMsg.className = "count-badge";
    contextStatusMsg.style.display = "none";
    els.content.appendChild(contextStatusMsg);

    const contextBlock = buildFieldBlock("Context (Yahoo format)", "");
    contextBlock.style.display = "none";
    els.content.appendChild(contextBlock);
    const contextTextarea = contextBlock.querySelector("textarea");

    const applyRow = document.createElement("div");
    applyRow.className = "controls-row";
    const applyBtn = document.createElement("button");
    applyBtn.className = "action-btn";
    applyBtn.type = "button";
    applyBtn.textContent = "Update";
    applyRow.appendChild(applyBtn);

    const restoreBtn = buildRestoreButton((text, isErr) => {
      setStatus(statusMsg, text, isErr);
      setStatus(applyMsg, text, isErr);
      sanityOutput.innerHTML = "";
    });
    applyRow.appendChild(restoreBtn);

    // When checked, a fully-clean Sanity result (either immediately after
    // Update, or after Correct fixes everything) automatically clears this
    // tab so it's ready for the next issue \u2014 without closing this window.
    // The user works the next real issue in a separate, already-open copy of
    // the tool/extension; this instance just resets its own fields.
    const addAnotherLabel = document.createElement("label");
    addAnotherLabel.style.display = "inline-flex";
    addAnotherLabel.style.alignItems = "center";
    addAnotherLabel.style.gap = "4px";
    addAnotherLabel.style.fontSize = "11.5px";
    addAnotherLabel.style.fontWeight = "600";
    addAnotherLabel.style.color = "var(--text-dim)";
    addAnotherLabel.style.cursor = "pointer";

    const addAnotherCheckbox = document.createElement("input");
    addAnotherCheckbox.type = "checkbox";
    addAnotherCheckbox.checked = true; // on by default; remembered (and also in Settings)
    storageGet("autoClearAfterIssue").then((v) => { if (v && typeof v.enabled === "boolean") addAnotherCheckbox.checked = v.enabled; });
    addAnotherCheckbox.addEventListener("change", () => storageSet("autoClearAfterIssue", { enabled: addAnotherCheckbox.checked }));
    addAnotherLabel.appendChild(addAnotherCheckbox);
    addAnotherLabel.appendChild(document.createTextNode("Clear for next issue"));
    addAnotherLabel.title = "After an Update with a clean Sanity result, clear everything here so the next issue starts fresh";
    applyRow.appendChild(addAnotherLabel);

    els.content.appendChild(applyRow);
    const applyMsg = document.createElement("div");
    applyMsg.className = "count-badge";
    applyMsg.setAttribute("role", "status");
    els.content.appendChild(applyMsg);

    const sanitySection = document.createElement("div");
    sanitySection.className = "errors-section";
    const sanityHeading = document.createElement("div");
    sanityHeading.className = "errors-heading";
    sanityHeading.textContent = "Sanity";
    sanitySection.appendChild(sanityHeading);
    // Gate banner: red until every Sanity check passes, so a failing issue is never missed.
    const gateBanner = document.createElement("div");
    gateBanner.className = "count-badge";
    gateBanner.setAttribute("role", "status");
    gateBanner.setAttribute("aria-live", "polite");
    sanitySection.appendChild(gateBanner);
    function reportSanityGate(checks) {
      const failed = checks.filter((c) => !c.ok);
      if (failed.length) {
        setStatus(gateBanner, `Needs attention: ${failed.length} Sanity check${failed.length === 1 ? "" : "s"} failed \u2014 fix ${failed.length === 1 ? "it" : "them"} before moving to the next issue.${queueState.active ? " The queue is paused." : ""}`, true);
      } else {
        setStatus(gateBanner, "Sanity clean \u2014 this issue is ready.", false);
      }
    }
    const sanityOutput = buildSanityOutputBlock();
    sanitySection.appendChild(sanityOutput);
    els.content.appendChild(sanitySection);
    // Nothing to show until the first Update, so keep the empty box out of the way.
    const syncSanityVisibility = () => {
      sanitySection.style.display = sanityOutput.textContent.trim() ? "" : "none";
    };
    new MutationObserver(syncSanityVisibility).observe(sanityOutput, { childList: true, subtree: true, characterData: true });
    syncSanityVisibility();

    // ---- Issue queue: paste page URLs, the tool walks through them one by one ----
    const queueState = { urls: [], index: -1, active: false };
    const queueDetails = document.createElement("details");
    queueDetails.className = "mini-details";
    const queueSum = document.createElement("summary");
    queueSum.textContent = "Issue queue (optional)";
    const queueInput = document.createElement("textarea");
    queueInput.rows = 3;
    queueInput.spellcheck = false;
    queueInput.placeholder = "Paste issue page URLs, one per line";
    queueInput.setAttribute("aria-label", "Issue page URLs, one per line");
    const queueRow = document.createElement("div");
    queueRow.className = "controls-row";
    const queueStart = document.createElement("button");
    queueStart.type = "button"; queueStart.className = "copy-btn"; queueStart.textContent = "Start queue";
    const queueNext = document.createElement("button");
    queueNext.type = "button"; queueNext.className = "copy-btn"; queueNext.textContent = "Skip to next";
    const queueStop = document.createElement("button");
    queueStop.type = "button"; queueStop.className = "copy-btn"; queueStop.textContent = "Stop";
    queueRow.appendChild(queueStart); queueRow.appendChild(queueNext); queueRow.appendChild(queueStop);
    const queueStatus = document.createElement("div");
    queueStatus.className = "count-badge";
    queueStatus.setAttribute("role", "status");
    queueStatus.setAttribute("aria-live", "polite");
    queueDetails.appendChild(queueSum);
    queueDetails.appendChild(queueInput);
    queueDetails.appendChild(queueRow);
    queueDetails.appendChild(queueStatus);
    els.content.appendChild(queueDetails);
    storageGet("issueQueueText").then((v) => { if (v && typeof v.text === "string" && !queueInput.value) queueInput.value = v.text; });

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    async function openQueueUrl(url) {
      const tab = await getTargetTab();
      if (!tab || !tab.id) throw new Error("No active browser tab found.");
      await chrome.tabs.update(tab.id, { url });
      for (let i = 0; i < 60; i++) {
        await sleep(500);
        const t = await chrome.tabs.get(tab.id);
        if (t && t.status === "complete") break;
      }
    }
    async function advanceQueue() {
      queueState.index++;
      if (queueState.index >= queueState.urls.length) {
        queueState.active = false;
        setStatus(queueStatus, `Queue finished — ${queueState.urls.length} issue${queueState.urls.length === 1 ? "" : "s"} done.`, false);
        return;
      }
      setStatus(queueStatus, `Opening issue ${queueState.index + 1} of ${queueState.urls.length}…`, false);
      try {
        await openQueueUrl(queueState.urls[queueState.index]);
        // The form fills in a moment after the page loads: retry Get Data until the Summary is there.
        for (let i = 0; i < 8; i++) {
          await sleep(1500);
          originalSummary = null;
          await doGetData();
          if (lastExtracted && lastExtracted.summary && lastExtracted.details) break;
        }
        setStatus(queueStatus, `Issue ${queueState.index + 1} of ${queueState.urls.length} loaded. Update it (or Get Data + Update); the queue moves on when Sanity is clean.`, false);
      } catch (err) {
        queueState.active = false;
        setStatus(queueStatus, "Queue stopped: " + err.message, true);
      }
    }
    queueStart.addEventListener("click", () => {
      const urls = queueInput.value.split(/\s+/).map((u) => u.trim()).filter((u) => /^https?:\/\//i.test(u));
      storageSet("issueQueueText", { text: queueInput.value });
      if (!urls.length) { setStatus(queueStatus, "Paste at least one URL starting with http.", true); return; }
      queueState.urls = urls;
      queueState.index = -1;
      queueState.active = true;
      clearAllForSummaryUpdate();
      advanceQueue();
    });
    queueNext.addEventListener("click", () => {
      if (!queueState.active) { setStatus(queueStatus, "The queue isn't running.", true); return; }
      clearAllForSummaryUpdate();
      advanceQueue();
    });
    queueStop.addEventListener("click", () => {
      queueState.active = false;
      setStatus(queueStatus, "Queue stopped.", false);
    });

    function regenerate() {
      if (!lastExtracted) return;
      const screenName = effectiveScreenName();
      const elements = extractElementsFromText(lastExtracted.details);
      const expectedElementsSummary = formatElementsSummary(elements);
      const activeCustomPrefix = summaryCustomPrefixManager ? summaryCustomPrefixManager.getActivePrefix() : null;

      let modifiedTitle;
      let wrapped;
      let formatOk;

      // When a custom prefix is active for this tab+project, Summary Format
      // is checked against ONLY that pattern — the normal Adobe/Yahoo
      // convention is ignored entirely, per the Custom prefix? toggle.
      if (activeCustomPrefix) {
        wrapped = parseWrappedSummaryCustom(originalSummary, activeCustomPrefix, summaryProject);
        formatOk = !!wrapped && wrapped.hasPrefix;
      } else {
        wrapped = parseWrappedSummary(originalSummary);
        formatOk = !!wrapped && wrappedFormatMatchesProject(wrapped, summaryProject);
      }

      if (wrapped) {
        // Already looks wrapped ("Title - Screen (Elements)") — reuse just
        // the real title text (already prefix-stripped, regardless of
        // whether that prefix was expected) so we don't nest another
        // wrapper around an already-wrapped summary. This applies even if
        // the prefix doesn't match — that mismatch is flagged below, not
        // silently treated as a fresh title (this is the fix for the
        // double-wrapping bug).
        modifiedTitle = wrapped.modifiedTitle;

        const screenMismatch = wrapped.screenName.trim().toLowerCase() !== (screenName || "").trim().toLowerCase();
        const elementsMismatch = wrapped.elementsRaw.trim() !== expectedElementsSummary.trim();

        if (!formatOk) {
          const basePrefixDisplay = summaryProject === "yahoo" ? "" : "[Accessibility]";
          const expectedLabel = activeCustomPrefix
            ? `the format "${basePrefixDisplay}[${activeCustomPrefix}] - Title - Screen (Elements)"`
            : summaryProject === "yahoo"
            ? "Yahoo format (no prefix)"
            : 'Adobe format ("[Accessibility] - " prefix)';
          setStatusFailureFix(
            summaryDataCheckMsg,
            "Summary Format",
            `doesn't match ${expectedLabel}.`,
            "Prefix will be corrected when you click Update."
          );
        } else if (screenMismatch || elementsMismatch) {
          const bits = [];
          if (screenMismatch) bits.push(`Screen Name "${wrapped.screenName}" \u2192 "${screenName || ""}"`);
          if (elementsMismatch) bits.push(`Elements "${wrapped.elementsRaw}" \u2192 "${expectedElementsSummary}"`);
          setStatusFailureFix(summaryDataCheckMsg, "Summary Data", bits.join("; "), "Will be corrected when you click Update.");
        } else {
          setStatusOk(summaryDataCheckMsg, "Summary Format: OK.");
        }
      } else {
        // Defensive: even if parseWrappedSummary/parseWrappedSummaryCustom
        // failed to match at all, still unwrap if it happens to look wrapped
        // some other way, rather than using the raw (possibly already
        // wrapped) text as-is.
        modifiedTitle = unwrapIfAlreadyWrapped(originalSummary, activeCustomPrefix, summaryProject);
        setStatusEmpty(summaryDataCheckMsg);
      }

      currentTitleText = modifiedTitle || "";
      const prefix = buildTitlePrefix(summaryProject, modifiedTitle, screenName, activeCustomPrefix);
      resultTextarea.value = `${prefix} (${expectedElementsSummary})`;
      checkPageMismatch(lastExtracted.pageField, extractScreenNameFromDetails(lastExtracted.details));
    }

    // Shows/builds the Yahoo-only Platform field + Context preview, plus the
    // Platform-mismatch check. Hidden entirely for Adobe — this part only
    // applies to Yahoo.
    function refreshContextPreview() {
      const isYahoo = summaryProject === "yahoo" && !isNativeDeviceType(currentDeviceType);
      platformRow.style.display = isYahoo ? "" : "none";
      contextBlock.style.display = isYahoo ? "" : "none";
      contextStatusMsg.style.display = isYahoo ? "" : "none";
      platformCheckMsg.style.display = isYahoo ? "" : "none";
      if (!isYahoo) return;

      if (!lastExtracted) {
        contextTextarea.value = "";
        setStatus(contextStatusMsg, "Click Get Data to load the Context section.", false);
        setStatus(platformCheckMsg, "", false);
        lastParsedContext = null;
        return;
      }

      const parsed = parseContextFromDetails(lastExtracted.details);
      lastParsedContext = parsed;

      if (!parsed) {
        contextTextarea.value = "";
        setStatus(contextStatusMsg, "No \"Context:\" section found in Details.", true);
      } else if (parsed.alreadyFormatted) {
        // Already has Platform + Test Method labels — leave its existing
        // Platform value alone rather than overwriting with the locked one.
        contextTextarea.value = buildYahooContextBlock(parsed, parsed.platform || "");
        setStatus(contextStatusMsg, "Already provided in correct format.", false);
      } else {
        contextTextarea.value = buildYahooContextBlock(parsed, platformState.value);
        setStatus(contextStatusMsg, "Context reformatted for Yahoo \u2014 review before clicking Update.", false);
      }

      checkPlatformMismatch(parsed);
    }

    // Steps-numbering and Remediation-colon checks apply to BOTH Adobe and
    // Yahoo, unlike the Context/Platform stuff above which is Yahoo-only.
    function refreshUniversalChecks() {
      if (!lastExtracted) {
        setStatus(toolLineCheckMsg, "", false);
        setStatus(stepOneUrlCheckMsg, "", false);
        setStatus(stepsCheckMsg, "", false);
        setStatus(remediationCheckMsg, "", false);
        return;
      }
      checkToolLineLive(lastExtracted.details, lastExtracted.checkpoint);
      checkStepOneUrlLive(lastExtracted.details, lastExtracted.checkpoint);
      checkStepsNumbering(lastExtracted.details);
      checkRemediationColon(lastExtracted.details);
    }

    // Runs every Status & Checks check (Summary Format/Data, Context —
    // Platform, both Steps checks, Remediation, Screen Name) and then
    // numbers only the ones actually visible right now, in that fixed order
    // — so a hidden check (e.g. Platform on Adobe) doesn't leave a gap in
    // the numbering. Call this instead of calling regenerate()/
    // refreshContextPreview()/refreshUniversalChecks() individually.
    function refreshAllStatusChecks() {
      regenerate();
      refreshContextPreview();
      refreshUniversalChecks();
      renumberStatusChecks([
        summaryDataCheckMsg,
        platformCheckMsg,
        toolLineCheckMsg,
        stepOneUrlCheckMsg,
        stepsCheckMsg,
        remediationCheckMsg,
        pageCheckMsg,
      ]);
    }

    // Shows Step 1's URL-opening status live (same check used by the
    // auto-insert fix on Update, and by the post-Update Sanity panel) so it's
    // visible right after Get Data, before Update is even clicked.
    function checkStepOneUrlLive(detailsText, checkpointText) {
      // Native apps have no URL to open, so this check doesn't apply.
      if (isNativeDeviceType(currentDeviceType)) {
        setStatusEmpty(stepOneUrlCheckMsg);
        return;
      }
      const check = checkStepOneOpensUrl(detailsText, checkpointText);
      if (check.ok) {
        setStatusOk(stepOneUrlCheckMsg, `Steps to reproduce \u2014 Step 1: OK ("${check.requirement.expectedText}").`);
      } else {
        const found = scopeToStepsSection(detailsText)
          .split("\n")
          .map((l) => l.trim())
          .filter((l) => /^[a-zA-Z0-9]*\s*\./.test(l))[0];
        const foundText = found ? found.replace(/^[a-zA-Z0-9]*\s*\.\s*/, "").trim() : "";
        setStatusFailureFix(
          stepOneUrlCheckMsg,
          "Steps to reproduce \u2014 Step 1",
          `expected "${check.requirement.expectedText}" but found "${foundText || "(empty)"}"`,
          "Step 1 will be replaced with the expected wording when you click Update."
        );
      }
    }

    // Desktop Web (Adobe) + Reflow / Resize Text / Text Spacing: the last line
    // of Context must be "Chrome on Windows".
    function checkToolLineLive(detailsText, checkpointText) {
      if (!usesBrowserOnlyToolLine(currentDeviceType, summaryProject, checkpointText)) {
        setStatusEmpty(toolLineCheckMsg);
        return;
      }
      if (!parseContextFromDetails(detailsText)) {
        setStatusFailureFix(toolLineCheckMsg, "Context \u2014 tool line", 'no "Context:" section found in Details', "Add a Context section, then re-run Get Data.");
        return;
      }
      const current = readContextToolLine(detailsText);
      if (current === BROWSER_ONLY_TOOL_LINE) {
        setStatusOk(toolLineCheckMsg, `Context \u2014 tool line: OK ("${BROWSER_ONLY_TOOL_LINE}").`);
      } else {
        setStatusFailureFix(
          toolLineCheckMsg,
          "Context \u2014 tool line",
          current ? `"${current}" \u2014 this checkpoint is tested without assistive technology` : "last line of Context is empty",
          `Will be set to "${BROWSER_ONLY_TOOL_LINE}" when you click Update.`
        );
      }
    }

    // Flags when Details already has a Platform value that differs from the
    // locked Platform field — usually means one of the two is stale.
    function checkPlatformMismatch(parsed) {
      const existingPlatform = parsed && parsed.platform ? parsed.platform.trim() : "";
      const lockedPlatform = (platformState.value || "").trim();
      if (!existingPlatform || !lockedPlatform) {
        setStatusEmpty(platformCheckMsg);
        return;
      }
      if (existingPlatform.toLowerCase() !== lockedPlatform.toLowerCase()) {
        setStatusFailureFix(
          platformCheckMsg,
          "Context \u2014 Platform",
          `"${existingPlatform}" \u2260 locked "${lockedPlatform}"`,
          `Will be set to "${lockedPlatform}" when you click Update.`
        );
      } else {
        setStatusOk(platformCheckMsg, `Context \u2014 Platform: OK ("${existingPlatform}").`);
      }
    }

    // Flags a broken Steps to Reproduce numbering sequence and shows the
    // actual numbers found (e.g. "1,2,3,4,4,5,6" or "1,2,3,5,6").
    function checkStepsNumbering(detailsText) {
      const numbers = extractStepNumbers(detailsText);
      if (!numbers.length) {
        setStatusEmpty(stepsCheckMsg);
        return;
      }
      const result = checkStepSequence(numbers);
      if (!result.ok) {
        setStatusFailureFix(
          stepsCheckMsg,
          "Steps to reproduce \u2014 numbering",
          `out of order (${numbers.join(",")})`,
          "Will be renumbered when you click Update."
        );
      } else {
        setStatusOk(stepsCheckMsg, `Steps to reproduce \u2014 numbering: OK (${numbers.join(",")}).`);
      }
    }

    // Flags any dangling ":"-ending lines within Remediation Recommendation.
    function checkRemediationColon(detailsText) {
      const result = checkRemediationTrailingColon(detailsText);
      remediationCheckMsg.innerHTML = "";
      remediationCheckMsg.classList.remove("status-error");
      if (!result.sectionFound) return;

      if (!result.ok) {
        remediationCheckMsg.classList.add("status-error");

        const failureLine = document.createElement("div");
        const numberSpan = document.createElement("strong");
        numberSpan.className = "status-check-number";
        failureLine.appendChild(numberSpan);
        const failureLabel = document.createElement("strong");
        failureLabel.textContent = "Failure: ";
        failureLine.appendChild(failureLabel);
        failureLine.appendChild(
          document.createTextNode(
            `Remediation Recommendation \u2014 dangling ":" (${result.badLines.length} instance${
              result.badLines.length === 1 ? "" : "s"
            }): `
          )
        );
        result.badLines.forEach((line, i) => {
          if (i > 0) failureLine.appendChild(document.createTextNode("; "));
          const instanceLabel = document.createElement("span");
          instanceLabel.style.fontWeight = "600";
          instanceLabel.textContent = `${i + 1}: `;
          failureLine.appendChild(instanceLabel);
          failureLine.appendChild(document.createTextNode('"'));
          // The trailing ":" is always the last character of the (already
          // right-trimmed) bad line — highlight that exact position rather
          // than the whole paragraph, with ~20 chars of word-rounded context
          // before it.
          const snippet = buildHighlightSnippetAtIndex(line, line.length - 1, 1);
          appendHighlightSnippet(failureLine, snippet);
          failureLine.appendChild(document.createTextNode('"'));
        });
        remediationCheckMsg.appendChild(failureLine);

        const fixLine = document.createElement("div");
        const fixLabel = document.createElement("strong");
        fixLabel.textContent = "Fix: ";
        fixLine.appendChild(fixLabel);
        fixLine.appendChild(document.createTextNode('":" \u2192 ":-" when you click Update.'));
        remediationCheckMsg.appendChild(fixLine);
      } else {
        const numberSpan = document.createElement("strong");
        numberSpan.className = "status-check-number";
        remediationCheckMsg.appendChild(numberSpan);
        remediationCheckMsg.appendChild(document.createTextNode("Remediation Recommendation: OK."));
      }
    }

    // Reconstructs the full Details text with whatever's currently in the
    // Context preview spliced in (respects manual edits to that field).
    // Returns the original Details unchanged if there's no Yahoo Context
    // section to work with.
    function buildFinalDetailsText() {
      if (summaryProject !== "yahoo" || !lastExtracted) {
        return lastExtracted ? lastExtracted.details : "";
      }
      if (!lastParsedContext) return lastExtracted.details;
      return spliceContextIntoDetails(lastExtracted.details, lastParsedContext, contextTextarea.value);
    }

    function checkPageMismatch(pageField, screenName) {
      const page = String(pageField || "").trim();
      const auto = pageNameBox.checked && !pageNameKeep && !!page;
      if (!screenName && !auto) {
        setStatusFailureFix(
          pageCheckMsg,
          "Screen Name",
          "no \"Screen Name:\" line found in Details",
          "Add a Screen Name line to Details, then re-run Get Data."
        );
        return;
      }
      if (page.toLowerCase() === screenName.trim().toLowerCase()) {
        setStatusOk(pageCheckMsg, `Screen Name: OK ("${screenName}").`);
        return;
      }
      if (auto) {
        setStatusFailureFix(
          pageCheckMsg,
          "Screen Name",
          screenName ? `Details says "${screenName}" but the Page field says "${page}"` : `Details has no Screen Name but the Page field says "${page}"`,
          `Will be changed to "${page}" in the Summary and Details when you click Update.`
        );
      } else {
        setStatusFailureFix(
          pageCheckMsg,
          "Screen Name",
          `Page shows "${page || "(empty)"}" \u2260 Details "${screenName}"`,
          page ? "Not auto-corrected \u2014 tick \u201cFix the Screen Name from the Page field\u201d, or fix it by hand." : "The Page field is empty on the auditor \u2014 fill it in or fix the Details by hand."
        );
      }
    }

    async function doGetData() {
      if (!isExtension) {
        setStatus(statusMsg, "Get Data reads the active browser tab, which only the extension version can do.", true);
        return false;
      }
      setStatus(statusMsg, "Reading page\u2026", false);
      try {
        const tab = await getTargetTab();
        if (!tab || !tab.id) {
          throw new Error("No active browser tab found \u2014 click on the auditor page, then try again.");
        }
        const results = await injectInPage(tab.id, summaryUpdateExtractor);
        const data = results && results[0] ? results[0].result : null;
        if (!data) throw new Error("Could not read the page.");

        lastExtracted = data;

        // Only capture the "original" Summary once. If Update Summary already wrote the
        // wrapped version back into #summary, a repeat Get Data click would otherwise
        // read that wrapped text and wrap it again, compounding on every click.
        if (originalSummary === null) {
          originalSummary = data.summary || "";
        }

        refreshAllStatusChecks();
        refreshNativeContextPreview();
        loadDescriptionFromPage();
        setStatus(
          statusMsg,
          "Loaded Summary and Details. (Clear re-captures the Summary.)",
          false
        );
        pageNameKeep = false;
        refreshAllStatusChecks();
        {
          const fromDetails = extractScreenNameFromDetails(lastExtracted.details);
          const page = String(lastExtracted.pageField || "").trim();
          if (pageNameBox.checked && page && page.toLowerCase() !== fromDetails.toLowerCase()) {
            showToolPopup({
              title: "Screen Name will be changed",
              message: fromDetails
                ? `The Page field says "${page}" but Details says "${fromDetails}". Update will change the Screen Name to "${page}" in the Summary and in Details.`
                : `Details has no Screen Name. Update will add "${page}" from the Page field.`,
              buttons: [
                { label: "OK" },
                { label: "Keep original", onClick: () => { pageNameKeep = true; refreshAllStatusChecks(); } },
              ],
            });
          }
        }
        return true;
      } catch (err) {
        setStatus(statusMsg, "Error reading page: " + err.message, true);
        return false;
      }
    }
    getDataBtn.addEventListener("click", () => { doGetData(); });

    function clearAllForSummaryUpdate() {
      lastExtracted = null;
      originalSummary = null;
      lastParsedContext = null;
      resultTextarea.value = "";
      contextTextarea.value = "";
      sanityOutput.innerHTML = "";
      currentTitleText = "";
      resetDescriptionPanel();
      setStatus(gateBanner, "", false);
      nativeToolSelect.value = "auto";
      refreshNativeContextPreview();
      setStatus(statusMsg, "Cleared. Next Get Data will re-capture the Summary from the page.", false);
      setStatus(pageCheckMsg, "", false);
      setStatus(contextStatusMsg, "", false);
      setStatus(platformCheckMsg, "", false);
      setStatus(toolLineCheckMsg, "", false);
      setStatus(stepOneUrlCheckMsg, "", false);
      setStatus(stepsCheckMsg, "", false);
      setStatus(remediationCheckMsg, "", false);
      setStatus(summaryDataCheckMsg, "", false);
    }

    clearBtn.addEventListener("click", clearAllForSummaryUpdate);

    async function doUpdate() {
      if (!isExtension) {
        setStatus(statusMsg, "Update writes into the active browser tab, which only the extension version can do.", true);
        return false;
      }
      if (!resultTextarea.value.trim()) {
        setStatus(statusMsg, "Nothing to apply \u2014 click Get Data first.", true);
        return false;
      }
      const isNativeUpdate = isNativeDeviceType(currentDeviceType);
      if (isNativeUpdate && !currentNativeBlock()) {
        const m = "Can't update: the Native App Context box is empty. Paste the Environment & Context block into it and click Lock.";
        setStatus(statusMsg, m, true);
        setStatus(applyMsg, m, true);
        return false;
      }
      if (descPanel.isEnabled() && !descPanel.getText()) {
        const m = "Can't update: Add a Description is ticked but the Description is empty. Type it (or add a row for this Summary in Settings \u2192 Descriptions), or untick the box.";
        setStatus(statusMsg, m, true);
        setStatus(applyMsg, m, true);
        return false;
      }
      setStatus(applyMsg, "", false);
      setStatus(statusMsg, "Updating\u2026", false);
      try {
        const tab = await getTargetTab();
        if (!tab || !tab.id) throw new Error("No active browser tab found.");

        // Native device types splice in the Native App Context block instead
        // of the Web Platform/OS/Browser fields; for Web, Yahoo starts from
        // the Context-corrected Details while Adobe starts from the Details
        // as originally pulled. All paths then get the same quote-fix, Steps-
        // numbering, and Remediation-colon fixes applied on top.
        let detailsToWrite;
        if (isNativeDeviceType(currentDeviceType)) {
          detailsToWrite = buildFinalDetailsTextNative();
        } else if (summaryProject === "yahoo") {
          detailsToWrite = buildFinalDetailsText();
        } else {
          detailsToWrite = lastExtracted ? lastExtracted.details : "";
          detailsToWrite = stripYahooContextArtifactsForAdobe(detailsToWrite);
        }

        // Screen Name = the Page field (when ticked): fix the "Screen Name:" line in Details too.
        let screenFix = { changed: false };
        {
          const wanted = effectiveScreenName();
          if (wanted && wanted !== extractScreenNameFromDetails(detailsToWrite)) {
            screenFix = replaceScreenNameInDetails(detailsToWrite, wanted);
            if (screenFix.changed) { detailsToWrite = screenFix.text; screenFix.name = wanted; }
          }
        }

        // Desktop Web + Reflow / Resize Text / Text Spacing: last Context line = "Chrome on Windows".
        let toolLineFix = { changed: false };
        if (usesBrowserOnlyToolLine(currentDeviceType, summaryProject, lastExtracted ? lastExtracted.checkpoint : "")) {
          toolLineFix = setBrowserOnlyToolLine(detailsToWrite);
          detailsToWrite = toolLineFix.text;
        }

        // Native already has the Description assembled in; Web gets it prepended here.
        if (!isNativeUpdate && descPanel.isEnabled()) detailsToWrite = prependDescription(detailsToWrite, descPanel.getText());

        detailsToWrite = fixSingleQuotesInSteps(detailsToWrite);

        // If Step 1 doesn't have the required wording for this checkpoint/
        // issue type (Reflow/Resize -> browser-open step; AT -> turn on
        // screen reader + open URL; else -> open URL), insert the correct
        // one automatically, then renumber everything sequentially from 1.
        // Native apps have no URL, so Step 1 is never auto-inserted/replaced.
        const stepInsertion = isNativeUpdate
          ? { changed: false, text: detailsToWrite, issueType: null, stepText: null }
          : autoInsertStepOneIfMissing(detailsToWrite, lastExtracted ? lastExtracted.checkpoint : "");
        detailsToWrite = stepInsertion.text;

        const stepsBefore = extractStepNumbers(detailsToWrite).join(",");
        detailsToWrite = fixStepsNumberingInDetails(detailsToWrite, 1);
        const stepsAfter = extractStepNumbers(detailsToWrite).join(",");
        const stepsWereFixed = stepsBefore !== stepsAfter && stepsBefore !== "";

        const remediationCheck = checkRemediationTrailingColon(detailsToWrite);
        let remediationWasFixed = false;
        if (remediationCheck.sectionFound && !remediationCheck.ok) {
          detailsToWrite = fixRemediationTrailingColon(detailsToWrite);
          remediationWasFixed = true;
        }

        const backupInfo = await backupBeforeWrite(tab.id); // save what's on the page now (for Restore previous)
        // Web: same heading spacing as Native (one blank line before each
        // heading, none right after). Native already got this when assembled.
        let spacingFixed = false;
        if (!isNativeUpdate) {
          const spaced = normalizeNativeSectionSpacing(detailsToWrite);
          spacingFixed = spaced !== detailsToWrite;
          detailsToWrite = spaced;
        }

        const results = await injectInPage(tab.id, pageWriter, [resultTextarea.value, detailsToWrite]);
        const result = results && results[0] ? results[0].result : null;
        const summaryOk = !!(result && result.summaryOk);
        const detailsOk = !!(result && result.detailsOk);
        if (summaryOk && detailsOk) {
          noteWritten(resultTextarea.value, detailsToWrite);
          if (backupInfo.isNewIssue) bumpTodayCount();
        }

        const extras = [];
        if (stepsWereFixed) extras.push(`Steps numbering corrected (${stepsBefore} \u2192 ${stepsAfter}).`);
        if (stepInsertion.changed) {
          extras.push(
            `Step 1 didn't open the URL \u2014 inserted "1. ${stepInsertion.stepText}" automatically (${stepInsertion.issueType} issue type).`
          );
        }
        if (remediationWasFixed) extras.push('Remediation Recommendation ":" corrected to ":-".');
        if (screenFix.changed) extras.push(`Screen Name changed ${screenFix.old ? `"${screenFix.old}" \u2192 ` : "to "}"${screenFix.name}" (Summary and Details).`);
        if (toolLineFix.changed) extras.push(`Context tool line set to "${BROWSER_ONLY_TOOL_LINE}".`);
        if (spacingFixed) extras.push("Heading spacing tidied.");
        if (descPanel.isEnabled()) extras.push("Description added above Environment.");
        if (isNativeUpdate && lastExtracted && hasCodeSnippetSection(lastExtracted.details)) {
          extras.push('"Code Snippet:" section removed.');
        }

        setStatus(
          statusMsg,
          `${summaryOk ? "Summary updated" : "Summary field (#summary) not found"}. ${
            detailsOk ? "Details updated." : "Details field (#details) not found."
          }${extras.length ? " " + extras.join(" ") : ""}`,
          !summaryOk || !detailsOk
        );
        setStatus(applyMsg, summaryOk && detailsOk ? "Updated." : "Update did not fully apply \u2014 see Status & Checks.", !(summaryOk && detailsOk));

        if (summaryOk && detailsOk) {
          scheduleSanityCheck({
            project: summaryProject,
            summaryEl: resultTextarea,
            detailsEl: { value: detailsToWrite },
            outputEl: sanityOutput,
            customPrefix: summaryCustomPrefixManager ? summaryCustomPrefixManager.getActivePrefix() : null,
            native: isNativeUpdate,
            onResult: reportSanityGate,
            onClean: () => {
              const queueOn = queueState.active;
              if (!addAnotherCheckbox.checked && !queueOn) return;
              setStatus(statusMsg, queueOn ? "No sanity errors. Moving to the next issue in 2 seconds\u2026" : "No sanity errors identified. Clearing for the next issue in 2 seconds\u2026 (turn this off with \u201cClear for next issue\u201d)", false);
              setTimeout(() => {
                clearAllForSummaryUpdate();
                if (queueOn) advanceQueue();
              }, 2000);
            },
          });
        }
        return summaryOk && detailsOk;
      } catch (err) {
        setStatus(statusMsg, "Error updating: " + err.message, true);
        setStatus(applyMsg, "Error updating: " + err.message, true);
        return false;
      }
    }
    applyBtn.addEventListener("click", () => { doUpdate(); });

    // One click: Get Data, then Update (Sanity runs after Update as always).
    fixBtn.addEventListener("click", async () => {
      fixBtn.disabled = true;
      try {
        if (await doGetData()) await doUpdate();
      } finally {
        fixBtn.disabled = false;
      }
    });
  }

  // ---------- Settings: everything you set once ----------
  // ---------- Help ----------
  const HELP_SECTIONS = [
    { title: "Quick start (4 steps)", open: true, items: [
      "Open an issue in axe Auditor and keep that tab active.",
      "Pick the tab you need (Manual Results or Automation Template) and choose the checkpoint / issue.",
      "Click Get Data to fill the form from the tool.",
      "On the Summary tab click Get Data + Update to polish the issue, then Clear for the next one."] },
    { title: "Opening the tool", items: [
      "Click the extension icon or use the keyboard shortcut.",
      "Only one copy stays open. Opening it again just brings the existing one to the front.",
      "Side panel or floating window: change this in Settings."] },
    { title: "Manual Results tab", items: [
      "Search or pick a checkpoint to see its ready-made Summary, Actual result and Expected result.",
      "Some checkpoints have several Options (the most common scenarios). Pick the one that matches your issue.",
      "Use Get Data to fill the audit form. You can add, edit or delete rows in Settings."] },
    { title: "Automation Template tab", items: [
      "Pick the automated issue and click Get Data.",
      "Paste screenshots with Ctrl+V. Use Add another for more than one.",
      "Click Log Issue. Screenshots are named after the initial summary.",
      "Screenshot not attached? Paste again while the tool and the Auditor tab are open."] },
    { title: "Summary tab (clean-up)", items: [
      "Get Data + Update reads the issue, fixes it and updates it in one go.",
      "Get Data only reads it. Clear empties the form for the next issue.",
      "Screen Name fix: tick the checkbox and the page name is corrected in the details. A small popup tells you what changed.",
      "Sanity checks list problems. Correct fixes the ones it can, for example a missing colon at the end of the remediation line.",
      "Severity is checked against the reference sheet.",
      "Restore previous brings back the text from before the last update."] },
    { title: "Descriptions", items: [
      "The Description text is picked from the Descriptions sheet using the issue Summary.",
      "No match? Write it once and click Save to description sheet. It is used next time.",
      "Saving never asks for a file or folder."] },
    { title: "CSV Sanity and JIRA Status", items: [
      "CSV Sanity: upload an axe Auditor CSV export and read the pass / fail table.",
      "JIRA Status: upload the status files to compare ticket status."] },
    { title: "Settings", items: [
      "Default setup: choose what opens first (or Last used).",
      "Shared sheet: Upload sheet loads an Excel file with 3 tabs (Manual Results, Automation, Descriptions). Download current sheet saves your data. Link sheet file keeps one file updated automatically (Chrome may ask once per session).",
      "Match exactly (ticked) makes the upload replace your data. Untick to merge instead.",
      "Edit data: add, change or delete rows for each tab."] },
    { title: "Tips and fixes", items: [
      "Nothing happens? Make sure the axe Auditor issue tab is the active tab in the same window.",
      "Wrong or old data? Re-upload the shared sheet in Settings.",
      "Tool seems stuck? Close it and open it again from the icon.",
      "Everything works with the keyboard: Tab, Enter, arrow keys on the tabs."] }
  ];

  function renderHelpMode() {
    const back = document.createElement("button");
    back.type = "button";
    back.className = "copy-btn";
    back.textContent = "← Back";
    back.addEventListener("click", () => els.leaveHelp());
    const top = document.createElement("div");
    top.className = "controls-row";
    top.appendChild(back);
    els.content.appendChild(top);

    const h = document.createElement("h2");
    h.className = "help-title";
    h.id = "help-title";
    h.textContent = "How to use A11y Auto Drafter";
    els.content.appendChild(h);
    const intro = document.createElement("p");
    intro.className = "help-intro";
    intro.textContent = "Short and simple. Open a topic to read it.";
    els.content.appendChild(intro);

    HELP_SECTIONS.forEach((s) => {
      const det = document.createElement("details");
      det.className = "help-section";
      if (s.open) det.open = true;
      const sum = document.createElement("summary");
      sum.textContent = s.title;
      det.appendChild(sum);
      const ul = document.createElement("ul");
      s.items.forEach((t) => {
        const li = document.createElement("li");
        li.textContent = t;
        ul.appendChild(li);
      });
      det.appendChild(ul);
      els.content.appendChild(det);
    });
    h.tabIndex = -1;
    h.focus();
  }

  function renderSettingsMode() {
    const back = document.createElement("button");
    back.type = "button";
    back.className = "copy-btn";
    back.textContent = "← Back";
    back.addEventListener("click", () => els.leaveSettings());
    const top = document.createElement("div");
    top.className = "controls-row";
    top.appendChild(back);
    els.content.appendChild(top);

    const section = (title) => {
      const sec = document.createElement("section");
      sec.className = "errors-section settings-section";
      sec.setAttribute("aria-label", title);
      const h = document.createElement("div");
      h.className = "errors-heading";
      h.textContent = title;
      sec.appendChild(h);
      els.content.appendChild(sec);
      return sec;
    };
    const note = (parent, text) => {
      const n = document.createElement("div");
      n.className = "count-badge";
      n.textContent = text;
      parent.appendChild(n);
      return n;
    };

    // ---- Default setup ----
    const d = section("Default setup");
    note(d, "Used each time the tool opens. Choose “Last used” to keep whatever you picked last.");
    const row = document.createElement("div");
    row.className = "inline-row";
    const mkSel = (id, labelText, options) => {
      const l = document.createElement("label");
      l.className = "aligned-label-col";
      l.textContent = labelText;
      l.setAttribute("for", id);
      const sel = document.createElement("select");
      sel.id = id;
      sel.className = "inline-select";
      options.forEach(([v, t]) => { const o = document.createElement("option"); o.value = v; o.textContent = t; sel.appendChild(o); });
      row.appendChild(l);
      row.appendChild(sel);
      return sel;
    };
    const projSel = mkSel("default-project", "Project:", [["", "Last used"], ["adobe", "Adobe"], ["yahoo", "Yahoo"]]);
    const devSel = mkSel("default-device", "Device Type:", [["", "Last used"]].concat(DEVICE_TYPES.map((x) => [x, x])));
    d.appendChild(row);
    storageGet("defaultSetup").then((v) => { if (v) { projSel.value = v.project || ""; devSel.value = v.device || ""; } });
    const saveDefault = () => {
      if (projSel.value && devSel.value) storageSet("defaultSetup", { project: projSel.value, device: devSel.value });
      else storageRemove("defaultSetup");
    };
    projSel.addEventListener("change", saveDefault);
    devSel.addEventListener("change", saveDefault);
    note(d, "Pick both a Project and a Device Type to set a default.");

    // ---- After each issue ----
    const af = section("After each issue");
    const acLabel = document.createElement("label");
    acLabel.className = "aligned-label-col";
    const acBox = document.createElement("input");
    acBox.type = "checkbox";
    acBox.checked = true;
    acLabel.appendChild(acBox);
    acLabel.appendChild(document.createTextNode(" Clear everything for the next issue after a clean Update"));
    af.appendChild(acLabel);
    note(af, "Happens 2 seconds after Update when every Sanity check passes. If a check fails, nothing is cleared so you can fix it.");
    storageGet("autoClearAfterIssue").then((v) => { acBox.checked = v && typeof v.enabled === "boolean" ? v.enabled : true; });
    acBox.addEventListener("change", () => storageSet("autoClearAfterIssue", { enabled: acBox.checked }));

    // ---- Where the tool opens ----
    const om = section("Where the tool opens");
    const modeRow = document.createElement("div");
    modeRow.setAttribute("role", "radiogroup");
    modeRow.setAttribute("aria-label", "Where the tool opens");
    const modeNote = note(om, "");
    [["panel", "Side panel (stays beside the page, never goes behind it)"], ["window", "Floating window"]].forEach(([val, text]) => {
      const l = document.createElement("label");
      l.className = "aligned-label-col";
      l.style.display = "block";
      const r = document.createElement("input");
      r.type = "radio";
      r.name = "open-mode";
      r.value = val;
      r.checked = val === "panel";
      l.appendChild(r);
      l.appendChild(document.createTextNode(" " + text));
      modeRow.appendChild(l);
      r.addEventListener("change", () => {
        if (!r.checked) return;
        storageSet("openMode", val);
        modeNote.textContent = "Saved. It applies the next time you click the extension icon.";
      });
    });
    om.insertBefore(modeRow, modeNote);
    storageGet("openMode").then((v) => {
      const val = v === "window" ? "window" : "panel";
      const r = modeRow.querySelector(`input[value="${val}"]`);
      if (r) r.checked = true;
    });

    // ---- Data ----
    const data = section("Data");
    note(data, "Correct existing entries or add new ones. Your changes stay on this computer and are kept when the tool is updated.");

    // One sheet for everything: tabs "Manual Results", "Automation" and "Descriptions" in one Excel file.
    const uni = document.createElement("div");
    uni.className = "universal-box";
    const uniTitle = document.createElement("div");
    uniTitle.className = "errors-heading";
    uniTitle.textContent = "Shared sheet (all three tabs in one file)";
    uni.appendChild(uniTitle);
    const uniNote = document.createElement("div");
    uniNote.className = "count-badge";
    uni.appendChild(uniNote);
    const uniRow = document.createElement("div");
    uniRow.className = "controls-row";
    const uniUpload = document.createElement("label");
    uniUpload.className = "upload-btn";
    uniUpload.textContent = "Upload sheet";
    const uniInput = document.createElement("input");
    uniInput.type = "file";
    uniInput.accept = ".xlsx,.xls";
    uniInput.style.display = "none";
    uniUpload.appendChild(uniInput);
    const uniExport = document.createElement("button");
    uniExport.type = "button";
    uniExport.className = "copy-btn";
    uniExport.textContent = "Download current sheet";
    uniRow.appendChild(uniUpload);
    uniRow.appendChild(uniExport);
    uni.appendChild(uniRow);
    // Link the sheet file once: later saves (new descriptions, edits) go straight into it.
    const linkNote = document.createElement("div");
    linkNote.className = "count-badge";
    uni.appendChild(linkNote);
    const linkRow = document.createElement("div");
    linkRow.className = "controls-row";
    const linkBtn = document.createElement("button");
    linkBtn.type = "button";
    linkBtn.className = "copy-btn";
    linkBtn.textContent = "Link sheet file";
    const unlinkBtn = document.createElement("button");
    unlinkBtn.type = "button";
    unlinkBtn.className = "copy-btn";
    unlinkBtn.textContent = "Unlink";
    linkRow.appendChild(linkBtn);
    linkRow.appendChild(unlinkBtn);
    uni.appendChild(linkRow);
    const refreshLink = async () => {
      const h = await getLinkedHandle();
      linkNote.textContent = h ? `Linked file: ${h.name}. New descriptions and edits are saved straight into it.` : `Not linked. Link ${FOLDER_SHEET} once and saves go straight into it, with no file dialog afterwards.`;
      unlinkBtn.style.display = h ? "" : "none";
      linkBtn.textContent = h ? "Link a different file" : "Link sheet file";
    };
    refreshLink();
    linkBtn.addEventListener("click", async () => {
      try {
        const h = await linkSheetFile();
        const w = await writeLinkedSheet();
        await refreshLink();
        setStatus(uniStatus, w.ok ? `Linked ${h.name} and wrote the current sheets into it.` : `Linked ${h.name}, but writing failed: ${w.message || "unknown error"}.`, !w.ok);
      } catch (err) {
        if (err && err.name === "AbortError") return;
        setStatus(uniStatus, "Could not link the file: " + err.message, true);
      }
    });
    unlinkBtn.addEventListener("click", async () => { await setLinkedHandle(null); await refreshLink(); setStatus(uniStatus, "Unlinked.", false); });
    const uniReplaceLabel = document.createElement("label");
    uniReplaceLabel.className = "desc-toggle";
    const uniReplace = document.createElement("input");
    uniReplace.type = "checkbox";
    uniReplace.checked = true;
    uniReplaceLabel.appendChild(uniReplace);
    uniReplaceLabel.appendChild(document.createTextNode("Make the tool match the file exactly (rows that are not in the file are removed)"));
    uni.appendChild(uniReplaceLabel);
    const uniStatus = document.createElement("div");
    uniStatus.className = "status";
    uniStatus.setAttribute("role", "status");
    uni.appendChild(uniStatus);
    data.appendChild(uni);
    if (universalFlash) { setStatus(uniStatus, universalFlash, false); universalFlash = ""; }
    storageGet("universalSheetInfo").then((v) => {
      uniNote.textContent = v && v.file ? `In use: ${v.file} (uploaded ${v.when}).` : "Using the sheets that came with the tool. Upload your team\u2019s file to replace them.";
    });
    uniExport.addEventListener("click", () => {
      if (typeof XLSX === "undefined") { setStatus(uniStatus, "Excel library not loaded.", true); return; }
      downloadBlob(new Blob([exportUniversalWorkbook()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "a11y-drafter-sheet.xlsx");
      setStatus(uniStatus, "Downloaded. Edit it in Excel and upload it again, or share it with your team.", false);
    });
    uniInput.addEventListener("change", async () => {
      const file = uniInput.files && uniInput.files[0];
      uniInput.value = "";
      if (!file) return;
      try {
        if (typeof XLSX === "undefined") throw new Error("Excel library not loaded.");
        const results = await importUniversalWorkbook(await file.arrayBuffer(), uniReplace.checked);
        const used = results.filter((r) => r.table && !r.empty);
        if (!used.length) throw new Error('No usable tab found. Name the tabs "Manual Results", "Automation" and "Descriptions" and keep the column headings.');
        const when = new Date().toLocaleString();
        await storageSet("universalSheetInfo", { file: file.name, when });
        const lines = results.map((r) =>
          r.skipped ? `Tab "${r.sheet}" was skipped (not recognised).`
          : r.empty ? `Tab "${r.sheet}" has no rows \u2014 left as it was.`
          : `${UNIVERSAL_TABS[r.table]}: ${r.added} added, ${r.updated} corrected, ${r.unchanged} unchanged` + (r.removed ? `, ${r.removed} removed` : "") + ".");
        universalFlash = lines.join(" ") + writeNote();
        render();
      } catch (err) {
        setStatus(uniStatus, "Upload failed: " + err.message, true);
      }
    });

    data.appendChild(buildDataEditor("DATA", () => render()));
    data.appendChild(buildDataEditor("AUTOMATION", () => render()));
    data.appendChild(buildDataEditor("DESCRIPTIONS", () => render()));
  }

  function renderTemplateMode() {
    els.content.appendChild(buildDeviceTypeRow(() => render(), WEB_DEVICE_TYPES));

    if (isNativeDeviceType(currentDeviceType)) {
      const notice = document.createElement("div");
      notice.className = "template-notice";
      notice.textContent =
        "Automation issues aren't available for Native app testing \u2014 there's no automation tooling for native apps. Please use the Manual Results tab or the Summary Update tab for this issue instead.";
      els.content.appendChild(notice);
      return;
    }

    els.content.appendChild(buildGetDataPanel());

    const form = document.createElement("div");
    form.className = "template-form";
    form.id = "template-form";

    const values = getTemplateSourceData();

    APP_DATA.TEMPLATE_FIELDS.forEach((fieldDef) => {
      const wrap = document.createElement("div");
      wrap.className = "template-field";
      // Only "Updated title in Adobe format" is shown as an editable field;
      // everything else is still created (Get Data / buildTemplateText need
      // these inputs to exist) but hidden from view.
      if (fieldDef.key !== "updatedTitle") {
        wrap.style.display = "none";
      }

      const label = document.createElement("label");
      label.textContent = fieldDef.key === "updatedTitle" ? getUpdatedTitleLabelText(templateState.project) : fieldDef.label;
      label.setAttribute("for", `tpl-${fieldDef.key}`);
      if (fieldDef.key === "updatedTitle") label.id = "updated-title-label";

      let input;
      if (fieldDef.type === "textarea") {
        input = document.createElement("textarea");
      } else {
        input = document.createElement("input");
        input.type = "text";
      }
      input.id = `tpl-${fieldDef.key}`;
      input.dataset.key = fieldDef.key;
      input.value = values[fieldDef.key] !== undefined ? values[fieldDef.key] : fieldDef.default;

      wrap.appendChild(label);
      wrap.appendChild(input);
      form.appendChild(wrap);
    });

    els.content.appendChild(form);

    // Optional Description (shared with the Summary Update tab). It is kept in
    // sync with the output preview below, so Copy Output and Log Issue both
    // include it when ticked.
    let lastInsertedDesc = "";
    function syncDescriptionIntoOutput() {
      const out = document.getElementById("template-output");
      if (!out) return;
      const current = locateDescriptionSection(out.value);
      let text = out.value;
      // Remove a Description this panel put there (or replace it when ticked).
      if (current && (current.content === lastInsertedDesc || templateDescPanel.isEnabled())) {
        text = stripDescriptionSection(text);
      }
      if (templateDescPanel.isEnabled() && templateDescPanel.getText()) {
        lastInsertedDesc = templateDescPanel.getText();
        text = prependDescription(text, lastInsertedDesc);
      } else {
        lastInsertedDesc = "";
      }
      out.value = text;
    }
    templateDescPanel = buildDescriptionPanel({
      getTitle: () => {
        const t = form.querySelector('[data-key="updatedTitle"]');
        return t && t.dataset.modifiedTitle ? t.dataset.modifiedTitle : "";
      },
      onChange: syncDescriptionIntoOutput,
    });
    templateDescPanel.syncOutput = syncDescriptionIntoOutput;
    templateDescPanel.el.style.marginTop = "8px";
    templateDescPanel.useStorageKey("descEnabled:template", false);
    els.content.appendChild(templateDescPanel.el);

    const actions = document.createElement("div");
    actions.className = "template-actions";

    const copyBtn = document.createElement("button");
    copyBtn.className = "copy-btn";
    copyBtn.type = "button";
    copyBtn.textContent = "Copy Output";

    actions.appendChild(copyBtn);
    els.content.appendChild(actions);

    // Preview is a plain editable textarea — typing directly into it *is* the save,
    // no separate edit/save step. Get Data (re)populates it from scratch each time.
    const output = document.createElement("textarea");
    output.className = "template-output template-output-edit";
    output.id = "template-output";
    output.setAttribute("aria-label", "Output preview (editable)");
    els.content.appendChild(output);

    function collectValues() {
      const collected = {};
      form.querySelectorAll("[data-key]").forEach((el) => {
        collected[el.dataset.key] = el.value;
      });
      return collected;
    }

    function generate() {
      output.value = buildTemplateText(collectValues());
    }

    copyBtn.addEventListener("click", () => {
      if (!output.value) generate();
      copyToClipboard(output.value, copyBtn);
    });

    // Keep Updated Title's "(...)" suffix in sync with any "- Element" bullet
    // lines typed directly into the preview's Steps to Reproduce section.
    output.addEventListener("input", () => {
      refreshUpdatedTitle(form, output);
    });

    generate();

    const sanitySection = document.createElement("div");
    sanitySection.className = "errors-section";
    const sanityHeading = document.createElement("div");
    sanityHeading.className = "errors-heading";
    sanityHeading.textContent = "Sanity";
    sanitySection.appendChild(sanityHeading);
    const sanityOutput = buildSanityOutputBlock();
    sanityOutput.id = "template-sanity-output";
    sanitySection.appendChild(sanityOutput);
    els.content.appendChild(sanitySection);
  }

  // Two clean controls above the Template form: Upload Excel + Get Data.
  // ---------- Screenshots (Automation tab) ----------
  // Pasted images are kept here until Log Issue uploads them to the auditor. Every screenshot
  // is named exactly the initial summary (the automation title, before the Accessibility wrapping).
  const screenshots = []; // { dataUrl, type, bytes }
  const SHOT_WARN_BYTES = 2 * 1024 * 1024;
  let shotListeners = [];

  function safeFileName(text, ext) {
    const base = String(text || "Screenshot").replace(/[\\/]/g, "-").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 150) || "Screenshot";
    return `${base}.${ext}`;
  }
  function addScreenshotFromBlob(blob) {
    return new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => {
        screenshots.push({ dataUrl: String(r.result), type: blob.type || "image/png", bytes: blob.size });
        shotListeners.forEach((fn) => fn());
        resolve(true);
      };
      r.onerror = () => resolve(false);
      r.readAsDataURL(blob);
    });
  }
  function imageBlobFromPasteEvent(e) {
    const items = (e.clipboardData && e.clipboardData.items) || [];
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === "file" && /^image\//.test(items[i].type)) return items[i].getAsFile();
    }
    return null;
  }
  function clearScreenshots() {
    screenshots.length = 0;
    shotListeners.forEach((fn) => fn());
  }

  // Paste area(s): one to start with; "Add another screenshot" appears once the last one is filled.
  function buildScreenshotPanel(onMessage) {
    const box = document.createElement("div");
    box.className = "shots";
    const head = document.createElement("div");
    head.className = "errors-heading";
    head.textContent = "Screenshots";
    box.appendChild(head);
    const list = document.createElement("div");
    list.className = "shots-list";
    box.appendChild(list);
    shotListeners = [];
    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.className = "copy-btn";
    addBtn.textContent = "Add another screenshot";
    box.appendChild(addBtn);

    let extraEmptySlots = 0; // empty paste areas the user asked for with "Add another"

    function slot(index, shot) {
      const el = document.createElement("div");
      el.className = "shot-slot";
      el.tabIndex = 0;
      el.setAttribute("role", "group");
      el.setAttribute("aria-label", shot ? `Screenshot ${index + 1} pasted` : `Screenshot ${index + 1}: click here and press Ctrl+V to paste`);
      if (shot) {
        const img = document.createElement("img");
        img.src = shot.dataUrl;
        img.alt = `Pasted screenshot ${index + 1}`;
        el.appendChild(img);
        const rm = document.createElement("button");
        rm.type = "button";
        rm.className = "remove-link";
        rm.textContent = "Remove";
        rm.setAttribute("aria-label", `Remove screenshot ${index + 1}`);
        rm.addEventListener("click", () => { screenshots.splice(index, 1); shotListeners.forEach((fn) => fn()); });
        el.appendChild(rm);
      } else {
        const t = document.createElement("span");
        t.textContent = `Screenshot ${index + 1} — click here, then press Ctrl+V`;
        el.appendChild(t);
      }
      el.addEventListener("paste", async (e) => {
        const blob = imageBlobFromPasteEvent(e);
        if (!blob) return;
        e.preventDefault();
        if (extraEmptySlots > 0) extraEmptySlots--;
        await addScreenshotFromBlob(blob);
      });
      return el;
    }

    function render() {
      list.innerHTML = "";
      screenshots.forEach((s, i) => list.appendChild(slot(i, s)));
      // always one empty paste area after the filled ones
      list.appendChild(slot(screenshots.length, null));
      addBtn.style.display = screenshots.length ? "" : "none";
      const big = screenshots.filter((s) => s.bytes > SHOT_WARN_BYTES).length;
      if (onMessage) onMessage(screenshots.length ? `${screenshots.length} screenshot${screenshots.length === 1 ? "" : "s"} ready to log.` + (big ? ` ⚠ ${big} over 2 MB — the auditor may reject large files.` : "") : "", false);
    }
    addBtn.addEventListener("click", () => {
      const empty = list.querySelector(".shot-slot:last-child");
      if (empty) empty.focus();
    });
    shotListeners.push(render);
    render();

    // Ctrl+V anywhere on this tab (outside a text box) also adds the screenshot: no click needed.
    const onDocPaste = async (e) => {
      if (state.mode !== "TEMPLATE") return;
      const t = e.target;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "INPUT" || t.isContentEditable)) return;
      if (t && t.closest && t.closest(".shot-slot")) return; // the slot handles it
      const blob = imageBlobFromPasteEvent(e);
      if (!blob) return;
      e.preventDefault();
      await addScreenshotFromBlob(blob);
    };
    if (window.__shotPasteHandler) document.removeEventListener("paste", window.__shotPasteHandler);
    window.__shotPasteHandler = onDocPaste;
    document.addEventListener("paste", onDocPaste);
    return box;
  }

  function buildGetDataPanel() {
    const wrap = document.createElement("div");
    wrap.className = "controls-panel";

    const isExtension = typeof chrome !== "undefined" && chrome.scripting && chrome.tabs;

    // ---- Row 1: Adobe / Yahoo / Upload Excel ----
    const row = document.createElement("div");
    row.className = "controls-row";

    const projectLabel = document.createElement("label");
    projectLabel.className = "aligned-label-col";
    projectLabel.textContent = "Project:";
    row.appendChild(projectLabel);

    buildProjectRadios().forEach((label) => row.appendChild(label));

    // Upload button with the stored-file info shown directly beneath it
    // (filename + Remove link on one line).
    const uploadGroup = document.createElement("div");
    uploadGroup.className = "upload-group";

    // A real button (the file input is hidden, so a <label for> couldn't be
    // reached with the keyboard).
    const uploadLabel = document.createElement("button");
    uploadLabel.type = "button";
    uploadLabel.className = "upload-btn";
    uploadLabel.textContent = "Upload Excel";
    uploadLabel.addEventListener("click", () => fileInput.click());

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".xlsx,.xls";
    fileInput.id = "excel-input";
    fileInput.hidden = true;

    // ---- Excel file info (only shown once a file is stored) ----
    const excelInfo = document.createElement("div");
    excelInfo.className = "excel-info";

    uploadGroup.appendChild(uploadLabel);
    uploadGroup.appendChild(fileInput);
    uploadGroup.appendChild(excelInfo);
    row.appendChild(uploadGroup);
    wrap.appendChild(row);

    // ---- Custom prefix (its own row, same one-concern-per-row layout as
    // the Device Type row) ----
    templateCustomPrefixManager = buildCustomPrefixManager(
      "template",
      () => templateState.project,
      () => {
        const output = document.getElementById("template-output");
        const form = document.getElementById("template-form");
        if (output && form) refreshUpdatedTitle(form, output);
      }
    );
    wrap.appendChild(templateCustomPrefixManager.row);
    wrap.appendChild(templateCustomPrefixManager.fieldRow);

    // ---- Row 2: Get Data / Log Issue / Clear (unified style) ----
    const actionRow = document.createElement("div");
    actionRow.className = "controls-row";

    const getDataBtn = document.createElement("button");
    getDataBtn.className = "action-btn";
    getDataBtn.type = "button";
    getDataBtn.textContent = "Get Data";

    const logBtn = document.createElement("button");
    logBtn.className = "action-btn";
    logBtn.type = "button";
    logBtn.textContent = "Log Issue";

    const clearBtn = document.createElement("button");
    clearBtn.className = "action-btn";
    clearBtn.type = "button";
    clearBtn.textContent = "Clear";

    actionRow.appendChild(getDataBtn);
    actionRow.appendChild(logBtn);
    actionRow.appendChild(clearBtn);
    actionRow.appendChild(buildRestoreButton((text, isErr) => setStatus(statusMsg, text, isErr)));
    wrap.appendChild(actionRow);

    // ---- Status (only shown after Get Data runs) ----
    const statusMsg = document.createElement("div");
    statusMsg.className = "count-badge";
    statusMsg.setAttribute("role", "status");
    wrap.appendChild(statusMsg);

    const shotPanel = buildScreenshotPanel((text, isErr) => { if (text) setStatus(statusMsg, text, isErr); });
    wrap.appendChild(shotPanel);

    refreshExcelInfo(excelInfo);

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files[0];
      if (!file) return;
      const dataUrl = await fileToDataUrl(file);
      await storageSet("automationExcel", { name: file.name, dataUrl, storedAt: Date.now() });
      invalidateReferenceDataCache();
      fileInput.value = "";
      refreshExcelInfo(excelInfo);
    });

    async function refreshExcelInfo(container) {
      const stored = await storageGet("automationExcel");
      container.innerHTML = "";
      if (!stored) return;

      const name = document.createElement("span");
      name.textContent = stored.name;

      const removeLink = document.createElement("button");
      removeLink.type = "button";
      removeLink.className = "remove-link";
      removeLink.textContent = "Remove";
      removeLink.setAttribute("aria-label", `Remove stored Excel file ${stored.name}`);
      removeLink.addEventListener("click", async () => {
        await storageRemove("automationExcel");
        invalidateReferenceDataCache();
        refreshExcelInfo(container);
      });

      container.appendChild(name);
      container.appendChild(removeLink);
    }

    getDataBtn.addEventListener("click", async () => {
      if (!isExtension) {
        setStatus(
          statusMsg,
          "Get Data reads the active browser tab, which only the extension version can do. Load this project as an unpacked extension (chrome://extensions \u2192 Load unpacked) to use this button.",
          true
        );
        return;
      }

      setStatus(statusMsg, "Reading page\u2026", false);
      const form = document.getElementById("template-form");
      if (!form) return;

      try {
        const pageData = await extractFromActivePage();
        if (!pageData) {
          setStatus(statusMsg, "Couldn't read the page. Make sure the auditor issue form is open in the active tab.", true);
          return;
        }
        // Stashed for Log Issue's Step 1 auto-insert, which runs in a
        // separate click handler without access to this pageData closure.
        form.dataset.checkpoint = pageData.checkpoint || "";
        // Screenshots are named exactly this (the summary before the Accessibility wrapping).
        form.dataset.initialSummary = pageData.summary || "";

        const applied = [];
        const skipped = [];
        const problems = [];

        Object.keys(pageData).forEach((key) => {
          if (key === "descText") return; // handled by the Description panel
          const targetKey = EXTRACTED_TO_TEMPLATE_MAP[key];
          const input = targetKey ? form.querySelector(`[data-key="${targetKey}"]`) : null;
          if (input) {
            input.value = pageData[key] || "";
            applied.push(targetKey);
            if (!pageData[key]) problems.push(`${targetKey} was empty on the page (selector for "${key}" found nothing)`);
          } else if (pageData[key]) {
            skipped.push(key);
          }
        });

        const match = findAutomationMatch(pageData.summary);
        const expectedInput = form.querySelector('[data-key="expectedResults"]');
        const actualInput = form.querySelector('[data-key="actualResults"]');
        const remediationInput = form.querySelector('[data-key="remediation"]');
        if (expectedInput) expectedInput.value = match ? match.expected_results || "" : "";
        if (actualInput) actualInput.value = match ? match.actual_results || "" : "";
        if (remediationInput) remediationInput.value = match ? match.recommendation_to_fix || "" : "";
        if (match) applied.push("expectedResults", "actualResults", "remediation");

        const { applied: referenceApplied, notes: referenceNotes } = await enrichFromReference(form, pageData);
        applied.push(...referenceApplied);
        problems.push(...referenceNotes);

        // Reflow (1.4.10), Resize Text (1.4.4), and Text Spacing (1.4.12) are
        // tested via plain browser zoom, not axe DevTools/keyboard/screen
        // reader — override the Testing Tool field accordingly (this also
        // drives Yahoo's "Test Method:" line, since both projects share the
        // same tool field).
        const scForTool = extractScCode(pageData.checkpoint);
        const toolInput = form.querySelector('[data-key="tool"]');
        if (toolInput && (scForTool === "1.4.10" || scForTool === "1.4.4" || scForTool === "1.4.12")) {
          toolInput.value = "Chrome using Windows";
          applied.push("tool (Reflow/Resize Text/Text Spacing override)");
        }

        // Steps to Reproduce: swap the quoted "Description here" placeholder for
        // the pulled Summary (the technical rule text) — falls back to Description if Summary is empty.
        const stepsInput = form.querySelector('[data-key="steps"]');
        const summaryForSteps = pageData.summary || pageData.description || "";
        if (stepsInput && summaryForSteps) {
          const before = stepsInput.value;
          stepsInput.value = before.replace(/"Description here"/, `"${summaryForSteps}"`);
          if (stepsInput.value !== before) applied.push("steps");
        }

        // Updated Title: "Accessibility - <Modified title> - <Screen Name> (<elements>)" for Adobe,
        // "<Modified title> - <Screen Name> (<elements>)" for Yahoo (see buildTitlePrefix).
        // Modified title comes from the Automation sheet's Modified Alternative column (matched via
        // Summary above) — falls back to the live page's Description, then Summary, if no match.
        // Elements come from any "- Element" bullet lines already in the Steps text (none yet on a
        // fresh Get Data — the preview's input listener keeps this in sync as you type them in).
        const updatedTitleInput = form.querySelector('[data-key="updatedTitle"]');
        const screenNameInput = form.querySelector('[data-key="screenName"]');
        if (updatedTitleInput) {
          // Guard against double-wrapping: if the live Summary (used as a
          // fallback source below) is already a fully wrapped title from a
          // previous Log Issue, unwrap it first instead of wrapping it again.
          const activeCustomPrefix = templateCustomPrefixManager ? templateCustomPrefixManager.getActivePrefix() : null;
          const modifiedTitleRaw = (match && match.modified_alternative) || pageData.description || pageData.summary || "";
          const modifiedTitle = unwrapIfAlreadyWrapped(modifiedTitleRaw, activeCustomPrefix, templateState.project);
          const screenNameValue = screenNameInput ? screenNameInput.value || "" : "";
          updatedTitleInput.dataset.modifiedTitle = modifiedTitle;
          updatedTitleInput.dataset.screenName = screenNameValue;
          const elements = extractElementsFromText(stepsInput ? stepsInput.value : "");
          const prefix = buildTitlePrefix(templateState.project, modifiedTitle, screenNameValue, activeCustomPrefix);
          updatedTitleInput.value = `${prefix} (${formatElementsSummary(elements)})`;
          applied.push("updatedTitle");
        }

        const output = document.getElementById("template-output");
        if (output) output.value = buildTemplateText(collectFormValues(form));

        // Optional Description: compare the page's desc-text with the modified
        // title, then put it (if ticked) into the output preview.
        if (templateDescPanel) templateDescPanel.load({ key: [pageData.summary || ""], existing: "" });

        const missingAfterGetData = findMissingRequiredFields(form);
        setStatus(
          statusMsg,
          `Applied: ${applied.join(", ")}.` +
            (skipped.length ? ` Not mapped: ${skipped.join(", ")}.` : "") +
            (match ? "" : " No Automation Title match for Expected/Actual \u2014 fill in manually.") +
            (problems.length ? ` \u26A0 ${problems.join(" | ")}` : "") +
            (missingAfterGetData.length
              ? ` \u26D4 Missing for this SC: ${missingAfterGetData.join(", ")} \u2014 Log Issue will be blocked until this is resolved.`
              : ""),
          missingAfterGetData.length > 0
        );
      } catch (err) {
        setStatus(statusMsg, "Error reading page: " + err.message, true);
      }
    });

    logBtn.addEventListener("click", async () => {
      if (!isExtension) {
        setStatus(statusMsg, "Log Issue writes into the active browser tab, which only the extension version can do.", true);
        return;
      }

      const form = document.getElementById("template-form");
      const output = document.getElementById("template-output");
      const updatedTitleInput = form ? form.querySelector('[data-key="updatedTitle"]') : null;
      if (!form || !output || !updatedTitleInput) return;

      const missing = findMissingRequiredFields(form);
      if (missing.length) {
        setStatus(
          statusMsg,
          `\u26D4 Blocked \u2014 no data found for: ${missing.join(", ")}. This usually means there's no matching row for this SC/Automation title in the reference sheet or Automation data. Re-run Get Data or check the sheet before logging.`,
          true
        );
        return;
      }

      if (templateDescPanel && templateDescPanel.isEnabled() && !templateDescPanel.getText()) {
        setStatus(
          statusMsg,
          "\u26D4 Blocked \u2014 Add a Description is ticked but the Description is empty. Type it (or add a row for this Summary in Settings \u2192 Descriptions), or untick the box.",
          true
        );
        return;
      }
      if (templateDescPanel && templateDescPanel.syncOutput) templateDescPanel.syncOutput();

      setStatus(statusMsg, "Logging issue\u2026", false);
      try {
        const tab = await getTargetTab();
        if (!tab || !tab.id) {
          throw new Error("No active browser tab found \u2014 click on the auditor page, then try again.");
        }

        let finalDetailsText = fixSingleQuotesInSteps(output.value || "");
        const checkpointForSteps = form.dataset.checkpoint || "";
        const stepInsertion = autoInsertStepOneIfMissing(finalDetailsText, checkpointForSteps);
        finalDetailsText = fixStepsNumberingInDetails(stepInsertion.text, 1);

        const backupInfo = await backupBeforeWrite(tab.id); // save what's on the page now (for Restore previous)
        const results = await injectInPage(tab.id, pageWriter, [updatedTitleInput.value || "", finalDetailsText]);
        const result = results && results[0] ? results[0].result : null;
        if (!result) throw new Error("Could not write to the page.");
        if (result.summaryOk && result.detailsOk) {
          noteWritten(updatedTitleInput.value || "", finalDetailsText);
          if (backupInfo.isNewIssue) bumpTodayCount();
        }

        const parts = [
          result.summaryOk ? "Summary filled" : "Summary field (#summary) not found",
          result.detailsOk ? "Details filled" : "Details field (#details) not found",
        ];
        if (stepInsertion.changed) {
          parts.push(
            `Step 1 didn't open the URL \u2014 inserted "1. ${stepInsertion.stepText}" automatically (${stepInsertion.issueType} issue type)`
          );
        }
        if (screenshots.length) {
          const nameText = form.dataset.initialSummary || "";
          if (!nameText) {
            parts.push("\u26A0 Screenshots not uploaded \u2014 run Get Data first so they can be named after the summary");
          } else {
            setStatus(statusMsg, `Uploading ${screenshots.length} screenshot${screenshots.length === 1 ? "" : "s"}\u2026`, false);
            const files = screenshots.map((sh) => ({ name: safeFileName(nameText, (sh.type.split("/")[1] || "png").replace("jpeg", "jpg")), type: sh.type, dataUrl: sh.dataUrl }));
            const up = await injectInPage(tab.id, pageUploader, [files, nameText]);
            const upRes = up && up[0] ? up[0].result : null;
            if (upRes && upRes.attached === files.length) {
              parts.push(`${upRes.attached} screenshot${upRes.attached === 1 ? "" : "s"} attached and named "${nameText}"`);
              if (upRes.named < upRes.attached) parts.push("\u26A0 some Name fields were not found \u2014 check them in the auditor");
              clearScreenshots();
            } else {
              parts.push(`\u26A0 Screenshots: ${upRes ? upRes.attached : 0} of ${files.length} attached \u2014 attach the rest by hand (they are still here)`);
            }
          }
        }
        setStatus(statusMsg, parts.join(", ") + ".", !result.summaryOk || !result.detailsOk || parts.some((x) => /\u26A0/.test(x)));

        if (result.summaryOk && result.detailsOk) {
          output.value = finalDetailsText;
          const sanityOutput = document.getElementById("template-sanity-output");
          if (sanityOutput) {
            scheduleSanityCheck({
              project: templateState.project,
              summaryEl: updatedTitleInput,
              detailsEl: output,
              outputEl: sanityOutput,
              customPrefix: templateCustomPrefixManager ? templateCustomPrefixManager.getActivePrefix() : null,
            });
          }
        }
      } catch (err) {
        setStatus(statusMsg, "Error logging issue: " + err.message, true);
      }
    });

    clearBtn.addEventListener("click", () => {
      const form = document.getElementById("template-form");
      if (!form) return;

      APP_DATA.TEMPLATE_FIELDS.forEach((fieldDef) => {
        const input = form.querySelector(`[data-key="${fieldDef.key}"]`);
        if (input) input.value = fieldDef.default || "";
      });

      const updatedTitleInput = form.querySelector('[data-key="updatedTitle"]');
      if (updatedTitleInput) {
        delete updatedTitleInput.dataset.modifiedTitle;
        delete updatedTitleInput.dataset.screenName;
      }

      if (templateDescPanel) templateDescPanel.reset();
      clearScreenshots();
      delete form.dataset.initialSummary;

      const output = document.getElementById("template-output");
      if (output) output.value = buildTemplateText(collectFormValues(form));

      setStatus(statusMsg, "Cleared.", false);
      setTimeout(() => {
        if (statusMsg.textContent === "Cleared.") setStatus(statusMsg, "", false);
      }, 1500);
    });

    return wrap;
  }

  function collectFormValues(form) {
    const collected = {};
    form.querySelectorAll("[data-key]").forEach((el) => {
      collected[el.dataset.key] = el.value;
    });
    return collected;
  }

  // Assembles the final report text from field values.
  // Sections are driven by APP_DATA.TEMPLATE_FIELDS order below is intentionally
  // explicit (not auto-looped) so sections/labels stay easy to add, remove, or reorder.
  // Assembles the final report text from field values, in whichever project's
  // format is currently selected (see templateState.project / buildProjectToggle).
  function buildTemplateText(v) {
    return templateState.project === "yahoo" ? buildTemplateTextYahoo(v) : buildTemplateTextAdobe(v);
  }

  function buildTemplateTextAdobe(v) {
    return [
      "Environment:",
      `Platform URL: ${v.platformUrl || ""}`,
      `Authentication State: ${v.authState || ""}`,
      "",
      "Context:",
      `Operating System: ${v.os || ""}`,
      `Browser: ${v.browser || ""}`,
      `${v.tool || ""}`,
      "",
      "Steps to reproduce:",
      `${v.steps || ""}`,
      "",
      "Expected results:",
      `${v.expectedResults || ""}`,
      "",
      "Actual results:",
      `${v.actualResults || ""}`,
      "",
      "Affected user population:",
      `${v.affectedUsers || ""}`,
      "",
      "Applicable WCAG Success Criterion:",
      `${v.wcagSc || ""}`,
      "",
      "Code Snippet:",
      `${v.codeSnippet || ""}`,
      "",
      "Remediation Recommendation:",
      `${v.remediation || ""}`,
      "",
      "Screen Name:",
      `${v.screenName || ""}`,
      "",
      "Labels:",
      `${v.labels || ""}`,
    ].join("\n");
  }

  // Yahoo: same sections as Adobe, minus the trailing Labels section, with a
  // "Platform: Web" line added under the "Context:" header and "Test Method:"
  // labeling the tool line.
  function buildTemplateTextYahoo(v) {
    return [
      "Environment:",
      `Platform URL: ${v.platformUrl || ""}`,
      `Authentication State: ${v.authState || ""}`,
      "",
      "Context:",
      "Platform: Web",
      `Operating System: ${v.os || ""}`,
      `Browser: ${v.browser || ""}`,
      `Test Method: ${v.tool || ""}`,
      "",
      "Steps to reproduce:",
      `${v.steps || ""}`,
      "",
      "Expected results:",
      `${v.expectedResults || ""}`,
      "",
      "Actual results:",
      `${v.actualResults || ""}`,
      "",
      "Affected user population:",
      `${v.affectedUsers || ""}`,
      "",
      "Applicable WCAG Success Criterion:",
      `${v.wcagSc || ""}`,
      "",
      "Code Snippet:",
      `${v.codeSnippet || ""}`,
      "",
      "Remediation Recommendation:",
      `${v.remediation || ""}`,
      "",
      "Screen Name:",
      `${v.screenName || ""}`,
    ].join("\n");
  }

  // Placeholder hook for pulling Template field values from an external/live source.
  // Get Data (above) now covers most of this live; kept as a hook in case another
  // source is added later — everything else in this file stays the same.
  function getTemplateSourceData() {
    return {};
  }

  // ---------- Clipboard ----------

  function copyToClipboard(text, btnEl) {
    const done = () => {
      const original = btnEl.textContent;
      btnEl.textContent = "Copied!";
      btnEl.classList.add("copied");
      setTimeout(() => {
        btnEl.textContent = original;
        btnEl.classList.remove("copied");
      }, 1200);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }

  function fallbackCopy(text, done) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } catch (e) {
      /* no-op */
    }
    document.body.removeChild(ta);
    done();
  }

  // ---------- CSV Sanity ----------
  //
  // Implements the QA-validator rule set for Adobe/Yahoo axe Auditor CSV
  // exports, across 8 Project+Platform combinations. Every combination maps
  // onto one of two underlying rule sets:
  //   Rule Set A ("web")    — Adobe Desktop Web, Yahoo Desktop Web
  //   Rule Set B ("native") — Adobe/Yahoo Native, Native iOS, Native Android
  // Adobe vs Yahoo differences (Summary bracket convention, presence of
  // Labels/WCAG_/Severity checks) layer on top of whichever rule set applies,
  // consistent with how the live-page Sanity engine already treats them.
  // This is a read-only report — there's no live page to write corrections
  // back to for a CSV row, so it only flags what needs manual attention.

  const CSV_SANITY_MODES = [
    { key: "adobe-web", label: "Adobe Desktop Web", project: "adobe", platform: "web" },
    { key: "adobe-native", label: "Adobe Native", project: "adobe", platform: "native", nativeTag: "Win/Mac/Both" },
    { key: "adobe-native-ios", label: "Adobe Native iOS", project: "adobe", platform: "native", nativeTag: "iOS" },
    { key: "adobe-native-android", label: "Adobe Native Android", project: "adobe", platform: "native", nativeTag: "Android" },
    { key: "yahoo-web", label: "Yahoo Desktop Web", project: "yahoo", platform: "web" },
    { key: "yahoo-native", label: "Yahoo Native", project: "yahoo", platform: "native", nativeTag: "Win/Mac/Both" },
    { key: "yahoo-native-ios", label: "Yahoo Native iOS", project: "yahoo", platform: "native", nativeTag: "iOS" },
    { key: "yahoo-native-android", label: "Yahoo Native Android", project: "yahoo", platform: "native", nativeTag: "Android" },
    { key: "jira-sanity", label: "JIRA Sanity", isJira: true },
  ];

  function getCsvSanityMode(key) {
    return CSV_SANITY_MODES.find((m) => m.key === key) || CSV_SANITY_MODES[0];
  }

  const csvSanityState = { modeKey: "adobe-web" };

  // Minimal CSV parser: handles quoted fields (including embedded commas,
  // newlines, and escaped "" quotes). Returns { headers, rows } where rows
  // are arrays of cell strings, header row excluded, blank rows dropped.
  function parseCsv(text) {
    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    const str = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (inQuotes) {
        if (c === '"') {
          if (str[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += c;
        }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === ",") {
        row.push(field);
        field = "";
      } else if (c === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += c;
      }
    }
    if (field.length || row.length) {
      row.push(field);
      rows.push(row);
    }

    const headers = (rows.shift() || []).map((h) => String(h || "").trim());
    const dataRows = rows.filter((r) => r.some((cell) => String(cell || "").trim().length));
    return { headers, rows: dataRows };
  }

  // ---------- JIRA Status (club status files + compare against JIRA/auditor exports) ----------

  // Same quote-aware parsing as parseCsv, but auto-detects comma vs. tab as
  // the delimiter (some JIRA exports are tab-delimited despite the .csv
  // extension — comparing raw tab/comma counts on the header line is a
  // reliable, cheap signal for which one is actually in use).
  function parseDelimitedText(text, forcedDelimiter) {
    const str = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    let delimiter = forcedDelimiter;
    if (!delimiter) {
      const firstLine = str.split("\n", 1)[0] || "";
      const tabCount = (firstLine.match(/\t/g) || []).length;
      const commaCount = (firstLine.match(/,/g) || []).length;
      delimiter = tabCount > commaCount ? "\t" : ",";
    }

    const rows = [];
    let row = [];
    let field = "";
    let inQuotes = false;

    for (let i = 0; i < str.length; i++) {
      const c = str[i];
      if (inQuotes) {
        if (c === '"') {
          if (str[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += c;
        }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === delimiter) {
        row.push(field);
        field = "";
      } else if (c === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += c;
      }
    }
    if (field.length || row.length) {
      row.push(field);
      rows.push(row);
    }

    const headers = (rows.shift() || []).map((h) => String(h || "").trim());
    const dataRows = rows.filter((r) => r.some((cell) => String(cell || "").trim().length));
    return { headers, rows: dataRows, delimiter };
  }

  // Reads an uploaded File (xlsx/xls via SheetJS, csv/tsv/txt via
  // parseDelimitedText) and returns { headers, rows }, regardless of which
  // format it turns out to be — status files can come down as either.
  async function readUploadedTableFile(file) {
    const name = (file.name || "").toLowerCase();
    if (name.endsWith(".xlsx") || name.endsWith(".xls")) {
      if (typeof XLSX === "undefined") throw new Error("xlsx.full.min.js not loaded \u2014 can't read Excel files.");
      const buf = await file.arrayBuffer();
      const workbook = XLSX.read(buf, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" });
      const headers = (rows.shift() || []).map((h) => String(h || "").trim());
      const dataRows = rows.filter((r) => r.some((cell) => String(cell || "").trim().length));
      return { headers, rows: dataRows };
    }
    const text = await file.text();
    const parsed = parseDelimitedText(text);
    return { headers: parsed.headers, rows: parsed.rows };
  }

  // Locates the 6 fixed status-file columns by name (case-insensitive) —
  // this file format is generated consistently by one internal tool, unlike
  // JIRA/auditor exports, so hardcoding these exact names is reasonable here.
  function detectStatusColumns(headers) {
    const norm = headers.map((h) => String(h || "").trim().toLowerCase());
    const findIdx = (name) => norm.findIndex((h) => h === name);
    return {
      auditorId: findIdx("auditor issue id"),
      auditorUrl: findIdx("auditor issue url"),
      comments: findIdx("comments"),
      jiraId: findIdx("jira issue id"),
      jiraUrl: findIdx("jira issue url"),
      status: findIdx("status"),
    };
  }

  // Flags: (a) the same JIRA ID assigned to more than one distinct Auditor
  // ID, (b) the same Auditor ID assigned to more than one distinct JIRA ID
  // (the mirror-image mistake), and (c) any row whose Status isn't
  // "Success". Works against a single file's rows OR a combined multi-file
  // set alike (cross-file duplicates are exactly the ones a per-file-only
  // check would miss).
  function validateStatusRows(cols, rows) {
    const byJira = {};
    const byAuditor = {};
    const failed = [];

    rows.forEach((r) => {
      const jiraId = cols.jiraId !== -1 ? String(r.row[cols.jiraId] || "").trim() : "";
      const auditorId = cols.auditorId !== -1 ? String(r.row[cols.auditorId] || "").trim() : "";
      const status = cols.status !== -1 ? String(r.row[cols.status] || "").trim() : "";

      if (jiraId) {
        if (!byJira[jiraId]) byJira[jiraId] = [];
        byJira[jiraId].push(r);
      }
      if (auditorId) {
        if (!byAuditor[auditorId]) byAuditor[auditorId] = [];
        byAuditor[auditorId].push(r);
      }
      if (status && status.toLowerCase() !== "success") {
        failed.push({ ...r, status });
      }
    });

    const duplicateJiraIds = Object.entries(byJira)
      .filter(([, entries]) => new Set(entries.map((e) => String(e.row[cols.auditorId] || "").trim())).size > 1)
      .map(([jiraId, entries]) => ({ jiraId, entries }));

    const duplicateAuditorIds = Object.entries(byAuditor)
      .filter(([, entries]) => new Set(entries.map((e) => String(e.row[cols.jiraId] || "").trim())).size > 1)
      .map(([auditorId, entries]) => ({ auditorId, entries }));

    return { duplicateJiraIds, duplicateAuditorIds, failed };
  }

  // Triggers a real file download (XLSX) for the given headers/rows — used
  // for the clubbed status file. Uses SheetJS, already loaded for reading.
  function downloadAsXlsx(filename, headers, rows) {
    if (typeof XLSX === "undefined") {
      throw new Error("xlsx.full.min.js not loaded \u2014 can't generate a download.");
    }
    const sheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, sheet, "Sheet1");
    XLSX.writeFile(workbook, filename);
  }

  // Loose text similarity (0-1) via word-overlap — used to compare an
  // auditor issue's Summary against its linked JIRA ticket's Summary. Exact
  // string equality is too strict here since summaries are commonly reworded
  // when logged (e.g. an "Accessibility - " prefix gets added, wording gets
  // cleaned up) — this only needs to catch genuinely UNRELATED summaries
  // (the duplicate/mismatched-linking bug), not stylistic differences.
  function textSimilarity(a, b) {
    const words = (s) =>
      new Set(
        String(s || "")
          .toLowerCase()
          .replace(/[^a-z0-9\s]/g, " ")
          .split(/\s+/)
          .filter((w) => w.length > 2)
      );
    const wa = words(a);
    const wb = words(b);
    if (!wa.size || !wb.size) return 0;
    let overlap = 0;
    wa.forEach((w) => {
      if (wb.has(w)) overlap++;
    });
    return overlap / Math.max(wa.size, wb.size);
  }



  // Finds which CSV column (by index) holds each field the rule set needs,
  // matching header names loosely (case-insensitive substring), most
  // specific patterns first so e.g. "Issue ID" doesn't get shadowed by a
  // later, broader match.
  function detectCsvColumnsV2(headers) {
    const norm = headers.map((h) => String(h || "").toLowerCase());
    const findIdx = (patterns, excludeIdx) => {
      for (const p of patterns) {
        const idx = norm.findIndex((h, i) => h.includes(p) && !(excludeIdx || []).includes(i));
        if (idx !== -1) return idx;
      }
      return -1;
    };
    // Issue URL (the actual tracker/ticket link for that Issue ID) is looked
    // up with more specific patterns FIRST, and excluded from the generic
    // page "URL" match below — otherwise, if a CSV has both an "Issue URL"
    // column and a plain "URL" (page) column, the generic "url" substring
    // match would grab whichever column happened to come first and treat
    // them as the same thing.
    const issueUrl = findIdx(["issue url", "issue_url", "ticket url", "jira link", "issue link", "bug link"]);
    const checkpoint = findIdx(["checkpoint", "check point", "wcag checkpoint", "wcag sc"]);
    return {
      issueId: findIdx(["issue id", "issue_id", "issueid"]),
      summary: findIdx(["summary", "title"]),
      description: findIdx(["description", "details"]),
      impact: findIdx(["impact", "severity"]),
      checkpoint,
      successCriteria: findIdx(
        ["success criteria", "success_criteria", "successcriteria", "wcag success criterion"],
        checkpoint !== -1 ? [checkpoint] : []
      ),
      testUnit: findIdx(["test unit", "test_unit", "testunit"]),
      url: findIdx(["page url", "url"], issueUrl !== -1 ? [issueUrl] : []),
      issueUrl,
      attachments: findIdx(["attachment"]),
      method: findIdx(["method"]),
    };
  }

  // Generic same-line "Label: value" extractor for Environment/Context
  // fields that aren't already covered by a dedicated helper (Platform URL,
  // Testing Application, Operating System as written in Environment).
  function extractLabeledField(text, label) {
    const re = new RegExp("^\\s*" + escapeRegExp(label) + "\\s*:\\s*(.*)$", "im");
    const m = String(text || "").match(re);
    return m ? m[1].trim() : "";
  }

  // Compares two URLs on origin+path only (query params and trailing slash
  // ignored), falling back to plain string cleanup if either isn't a valid URL.
  function normalizeBaseUrl(u) {
    const str = String(u || "").trim();
    try {
      const parsed = new URL(str);
      return (parsed.origin + parsed.pathname).replace(/\/$/, "").toLowerCase();
    } catch (e) {
      return str.replace(/[?#].*$/, "").replace(/\/$/, "").toLowerCase();
    }
  }

  // ---- S1: Summary Format ----
  function checkCsvS1Web(summary, project) {
    const wrapped = parseWrappedSummary(summary);
    if (!wrapped) {
      return { ok: false, detail: 'Doesn\'t match the wrapped "Description - Page (Element)" structure.' };
    }
    const expectsPrefix = project !== "yahoo";
    if (wrapped.hasAccessibilityPrefix !== expectsPrefix) {
      return {
        ok: false,
        detail: expectsPrefix
          ? 'Missing the "[Accessibility] -" prefix required for Adobe.'
          : 'Has an "[Accessibility] -" prefix, but Yahoo format doesn\'t use one.',
      };
    }
    if (!wrapped.elementsRaw || !wrapped.elementsRaw.trim()) {
      return { ok: false, detail: "Element name is entirely absent from the parenthetical." };
    }
    return { ok: true, detail: "" };
  }

  function checkCsvS1Native(summary, project) {
    const str = String(summary || "").trim();
    const isYahoo = project === "yahoo";
    // Adobe: "[Accessibility][Platform] - ..."; Yahoo: "[Platform] - ..." (no
    // "[Accessibility]" bracket at all, same convention as Yahoo Web).
    const pattern = isYahoo
      ? /^\[([^\]]*)\]\s*-\s*(.*)\(([^()]*)\)\s*$/i
      : /^\[Accessibility\]\[([^\]]*)\]\s*-\s*(.*)\(([^()]*)\)\s*$/i;
    const m = str.match(pattern);
    if (!m) {
      return {
        ok: false,
        detail: isYahoo
          ? 'Doesn\'t match "[Platform] - Description - Screen (Element)" structure, or platform tag is missing.'
          : 'Doesn\'t match "[Accessibility][Platform] - Description - Screen (Element)" structure, or platform tag is missing.',
      };
    }
    const tag = m[1].trim();
    if (!tag) return { ok: false, detail: "Platform tag is missing (e.g. [Win], [Mac], [Android], [iOS])." };
    if (isYahoo && tag.toLowerCase() === "accessibility") {
      return {
        ok: false,
        detail: 'Has an "[Accessibility]" bracket, but Yahoo Native format doesn\'t use one \u2014 expected just "[Platform] - ...".',
      };
    }
    if (!m[3].trim()) {
      return { ok: false, detail: "Element name is entirely absent from the parenthetical." };
    }
    return { ok: true, detail: "" };
  }

  // ---- S2: Attachment Present ----
  function checkCsvS2(attachments) {
    const val = String(attachments || "").trim();
    const ok = !!val && val.toLowerCase() !== "nan";
    return { ok, detail: ok ? "" : "Attachments column is empty." };
  }

  // ---- S3 (Web): Platform URL vs CSV URL ----
  function checkCsvS3Web(description, csvUrl) {
    const platformUrl = extractLabeledField(description, "Platform URL");
    if (!platformUrl) return { ok: false, detail: '"Platform URL:" not found in the Environment section.' };
    if (!csvUrl) return { ok: true, detail: "" };
    const ok = normalizeBaseUrl(platformUrl) === normalizeBaseUrl(csvUrl);
    return { ok, detail: ok ? "" : `Environment "${platformUrl}" \u2260 CSV URL "${csvUrl}".` };
  }

  // ---- S3 (Native): Context/Environment Consistency — CRITICAL ----
  // Same field requirements for Adobe and Yahoo (Testing Application,
  // Authentication State, Device, OS Version) — but Device: and the
  // OS-version label ("iOS Version:"/"Android Version:") are only required
  // for the mobile Native sub-types, not Desktop Native.
  function checkCsvS3Native(description, mode) {
    const hasEnv = /environment\s*:/i.test(description);
    const hasCtx = /context\s*:/i.test(description);
    if (!hasEnv || !hasCtx) {
      const missing = [];
      if (!hasEnv) missing.push("Environment");
      if (!hasCtx) missing.push("Context");
      return { ok: false, detail: `Missing section(s): ${missing.join(", ")}.`, critical: true };
    }

    const testingApp = extractLabeledField(description, "Testing Application");
    if (!testingApp) {
      return { ok: false, detail: "Testing Application (with version) not clearly stated in Environment.", critical: true };
    }

    const isMobile = mode.nativeTag === "iOS" || mode.nativeTag === "Android";
    if (isMobile) {
      const device = extractLabeledField(description, "Device");
      if (!device) {
        return { ok: false, detail: `Mobile Native (${mode.nativeTag}) issues must state a "Device:" line in Context.`, critical: true };
      }
      const versionLabel = `${mode.nativeTag} Version`;
      const osVersion = extractLabeledField(description, versionLabel);
      if (!osVersion) {
        return { ok: false, detail: `Missing "${versionLabel}:" in Context for ${mode.nativeTag} Native.`, critical: true };
      }
    } else {
      const parsedCtx = parseContextFromDetails(description);
      const envOs = extractLabeledField(description, "Operating System");
      const ctxOs = (parsedCtx && parsedCtx.os) || "";
      if (envOs && ctxOs && envOs.trim().slice(0, 3).toLowerCase() !== ctxOs.trim().slice(0, 3).toLowerCase()) {
        return { ok: false, detail: `Environment OS ("${envOs}") doesn't align with Context OS ("${ctxOs}").`, critical: true };
      }
    }

    return { ok: true, detail: "" };
  }

  // ---- S5 (Web): Context — OS and Browser ----
  // Yahoo Web Context requires a "Platform:" line and a "Test Method:" label
  // on the tool line; Adobe Web Context must NOT have either (bare tool line
  // instead) — same convention already enforced on the live-page Sanity side.
  function checkCsvS5Web(description, project) {
    const parsed = parseContextFromDetails(description);
    const osText = (parsed && parsed.os) || "";
    const browserText = (parsed && parsed.browser) || "";
    const hasOs = /windows|mac ?os/i.test(osText);
    const hasBrowserVersion = /(chrome|firefox|safari|edge)\b.*\d/i.test(browserText);
    const missing = [];
    if (!hasOs) missing.push("OS (Windows/macOS)");
    if (!hasBrowserVersion) missing.push("Browser with version");

    if (project === "yahoo") {
      if (!parsed || !parsed.hasPlatformLabel) missing.push('"Platform:" line (required for Yahoo Context)');
      if (!parsed || !parsed.hasTestMethodLabel) missing.push('"Test Method:" label (required for Yahoo Context, not a bare tool line)');
    } else if (parsed && (parsed.hasPlatformLabel || parsed.hasTestMethodLabel)) {
      missing.push('Adobe Context should have a bare tool line \u2014 no "Platform:" line or "Test Method:" label (those are Yahoo-only)');
    }

    return { ok: missing.length === 0, detail: missing.length ? `${missing.join("; ")}.` : "" };
  }

  // ---- S5 (Native): Context — OS and Testing Tool ----
  function checkCsvS5Native(description) {
    const parsed = parseContextFromDetails(description);
    const osText = ((parsed && parsed.os) || "") + " " + description;
    const toolText = ((parsed && parsed.tool) || "") + " " + description;
    const hasOs = /windows|mac ?os|android(\s*\d|\s*version)?|ios(\s*\d|\s*version)?|linux/i.test(osText);
    const hasTool = /nvda|jaws|voiceover|talkback|keyboard|deque|cca|axe auditor|axe devtools/i.test(toolText);
    const missing = [];
    if (!hasOs) missing.push("OS");
    if (!hasTool) missing.push("testing tool/method");
    return { ok: missing.length === 0, detail: missing.length ? `Missing: ${missing.join(", ")}.` : "" };
  }

  // ---- S5a (Native only): No Browser References — CRITICAL ----
  function checkCsvS5aNative(description) {
    const parsed = parseContextFromDetails(description);
    const ctxBlob = [parsed && parsed.os, parsed && parsed.browser, parsed && parsed.tool].filter(Boolean).join(" ");
    const m = ctxBlob.match(/\b(chrome|firefox|safari|edge|opera)\b/i);
    return {
      ok: !m,
      detail: m ? `Browser reference found ("${m[0]}") \u2014 native audits must not reference a browser.` : "",
      critical: true,
    };
  }

  // ---- S6: Issue Type vs Step 1 Consistency ----
  // For Automated issues, the spec says to evaluate this via S12b instead —
  // marked N/A here so it isn't double-counted.
  function checkCsvS6(description, isAutomated) {
    if (isAutomated) return { ok: true, detail: "", na: true };
    return checkStepsIssueTypeConsistency(description);
  }

  // ---- S7: Steps Numbering ----
  function checkCsvS7(description) {
    const numbers = extractStepNumbers(description);
    if (!numbers.length) return { ok: false, detail: "No numbered steps found." };
    const result = checkStepSequence(numbers);
    return { ok: result.ok, detail: result.ok ? "" : `Out of order/gaps: ${numbers.join(",")}.` };
  }

  // ---- S9: Screen Name vs Page Name/Test Unit ----
  function checkCsvS9(description, testUnit) {
    const screenName = extractScreenNameFromDetails(description);
    if (!screenName) return { ok: false, detail: 'No "Screen Name:" found.' };
    if (/,/.test(screenName)) return { ok: true, detail: "", na: true }; // multiple listed -> skip, per spec
    if (!testUnit) return { ok: true, detail: "" };
    const ok = screenName.trim().toLowerCase() === testUnit.trim().toLowerCase();
    return { ok, detail: ok ? "" : `Screen Name "${screenName}" \u2260 Test Unit "${testUnit}".` };
  }

  // ---- S10: WCAG Checkpoint Label (+ Severity capitalization) ----
  // The CSV's "Checkpoint" column holds the broader WCAG *Guideline* (e.g.
  // "2.4 Navigable" — only two segments), not the specific Success Criterion
  // — the real, specific SC (e.g. "2.4.7") lives inside Description under
  // "Applicable WCAG Success Criterion:". Handles both the same-line
  // convention ("...Criterion: 2.4.7 Focus Visible...") and a next-line
  // convention, and tolerates exports where section breaks collapse to runs
  // of spaces instead of real newlines.
  function extractApplicableWcagScCode(description) {
    const m = String(description || "").match(/applicable\s+wcag\s+success\s+criterion\s*:\s*\n?\s*([^\n]*)/i);
    if (!m) return null;
    return extractScCode(m[1]);
  }

  // hasSuccessCriteriaColumn distinguishes "column exists but this row's cell
  // is blank" (fail) from "this CSV doesn't have that column at all" (skip
  // the comparison entirely, rather than failing every single row on a
  // column that was never there).
  function checkCsvS10(description, successCriteria, hasSuccessCriteriaColumn) {
    const scCode = extractApplicableWcagScCode(description);
    const wcagLabel = extractWcagLabel(description);
    const issues = [];
    if (!scCode) {
      issues.push('couldn\'t read a WCAG number from "Applicable WCAG Success Criterion:" in Description');
    }
    if (!wcagLabel) issues.push("no WCAG_ label found in Labels");
    if (scCode && wcagLabel && wcagLabel.number !== scCode) {
      issues.push(`Applicable WCAG Success Criterion (${scCode}) \u2260 Labels WCAG_${wcagLabel.number}`);
    }
    if (hasSuccessCriteriaColumn) {
      const successCriteriaCode = extractScCode(successCriteria);
      if (!successCriteriaCode) {
        issues.push(`couldn't read a WCAG number from the "Success Criteria" column (found: "${successCriteria || "(empty)"}")`);
      } else if (scCode && successCriteriaCode !== scCode) {
        issues.push(`Applicable WCAG Success Criterion (${scCode}) \u2260 "Success Criteria" column (${successCriteriaCode})`);
      }
    }
    const severityToken = extractSeverityLabelToken(description);
    if (severityToken && !/^Severity[123]_Accessibility$/.test(severityToken)) {
      issues.push(`Severity label capitalization wrong ("${severityToken}")`);
    }
    return { ok: issues.length === 0, detail: issues.join("; ") };
  }

  // Loose ("semantic match ok") Step 1 opens-URL check for S12b — separate
  // from the live-page checkStepOneOpensUrl, which requires exact checkpoint-
  // specific wording; this rule explicitly allows fuzzy phrasing.
  function checkCsvStepOneSemanticUrlOpen(description) {
    const stepLines = scopeToStepsSection(description)
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[a-zA-Z0-9]*\s*\./.test(l));
    const first = stepLines.length ? stepLines[0].replace(/^[a-zA-Z0-9]*\s*\.\s*/, "").trim() : "";
    const ok = /\burl\b/i.test(first) && /\b(open|navigate|go\s+to|launch|access)\b/i.test(first);
    return { ok, detail: ok ? "" : `Step 1 ("${first || "(empty)"}") doesn't convey opening the URL.` };
  }

  // ---- S12: Automation Checks (only if Method = Automated) ----
  function checkCsvS12(description, platform, project) {
    const parsedCtx = parseContextFromDetails(description);
    const toolLine = (parsedCtx && parsedCtx.tool) || "";
    const stepsText = scopeToStepsSection(description);

    if (platform === "web") {
      const expectedToolLine = "chrome on windows using axe devtools chrome browser extension";
      // Yahoo's Context labels this line "Test Method:" (parseContextFromDetails
      // already strips that label into `tool` the same as Adobe's bare line,
      // so the expected wording itself doesn't change — just noted for clarity
      // in the failure message).
      const a_ok = toolLine.trim().toLowerCase() === expectedToolLine && !/nvda|screen reader|assistive|keyboard/i.test(toolLine);
      const b = checkCsvStepOneSemanticUrlOpen(description);
      const c_ok = /f12/i.test(stepsText) && /inspect/i.test(stepsText);
      const issues = [];
      if (!a_ok) {
        const fieldName = project === "yahoo" ? '"Test Method:" line' : "Context's last (bare) line";
        issues.push(
          `${fieldName} should be exactly "Chrome on Windows using axe DevTools Chrome browser extension" (found "${
            toolLine || "(empty)"
          }")`
        );
      }
      if (!b.ok) issues.push(b.detail);
      if (!c_ok) issues.push("No step mentions pressing F12 to open the browser inspect panel.");
      return { ok: issues.length === 0, detail: issues.join("; ") };
    }

    // Native
    const a_ok = /axe devtools|axe auditor/i.test(toolLine) && !/chrome|firefox|safari|edge|opera/i.test(toolLine);
    const stepLines = stepsText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => /^[a-zA-Z0-9]*\s*\./.test(l));
    const firstStep = stepLines.length ? stepLines[0].replace(/^[a-zA-Z0-9]*\s*\.\s*/, "").trim() : "";
    const b_ok = firstStep.length > 0;
    const c_ok = /\bscan\b/i.test(stepsText);
    const issues = [];
    if (!a_ok) issues.push(`Automation tool not clearly specified, or a browser was referenced (found "${toolLine || "(empty)"}")`);
    if (!b_ok) issues.push("Step 1 doesn't have a clear starting/scanning action.");
    if (!c_ok) issues.push("No step mentions running the automated scan.");
    return { ok: issues.length === 0, detail: issues.join("; ") };
  }

  // Runs the full S1-S12 (+S5a for native) rule set for one CSV row against
  // the selected mode (Adobe/Yahoo x Web/Native). Returns an ordered array
  // of { code, name, ok, detail, na?, critical? }. Adobe and Yahoo share the
  // same check numbers but differ in the expected formatting at several
  // points (Summary prefix, Context Platform:/Test Method: labels, and
  // whether Labels/WCAG_/Severity exist at all — Yahoo issues never have a
  // Labels section, so S10/S11 are marked N/A rather than failed).
  async function runCsvRowChecksV2(mode, fields) {
    const isNative = mode.platform === "native";
    const isYahoo = mode.project === "yahoo";
    const isAutomated = String(fields.method || "").trim().toLowerCase() === "automated";
    const results = [];

    const s1 = isNative ? checkCsvS1Native(fields.summary, mode.project) : checkCsvS1Web(fields.summary, mode.project);
    results.push({ code: "S1", name: "Summary Format", ...s1 });

    results.push({ code: "S2", name: "Attachment Present", ...checkCsvS2(fields.attachments) });

    const s3 = isNative ? checkCsvS3Native(fields.description, mode) : checkCsvS3Web(fields.description, fields.url);
    results.push({ code: "S3", name: isNative ? "Context/Environment Consistency" : "Platform URL", ...s3 });

    const s4 = checkAuthenticationState(fields.description);
    results.push({ code: "S4", name: "Authentication State", ok: s4.ok, detail: s4.detail });

    const s5 = isNative ? checkCsvS5Native(fields.description) : checkCsvS5Web(fields.description, mode.project);
    results.push({ code: "S5", name: isNative ? "OS + Testing Tool" : "OS + Browser", ...s5 });

    if (isNative) {
      results.push({ code: "S5a", name: "No Browser References", ...checkCsvS5aNative(fields.description) });
    }

    results.push({ code: "S6", name: "Issue Type vs Step 1", ...checkCsvS6(fields.description, isAutomated) });
    results.push({ code: "S7", name: "Steps Numbering", ...checkCsvS7(fields.description) });

    const s8 = checkResourceLinkLabel(fields.description);
    results.push({ code: "S8", name: "Resource Link", ok: s8.ok, detail: s8.detail });

    results.push({ code: "S9", name: "Screen Name vs Test Unit", ...checkCsvS9(fields.description, fields.testUnit) });

    // Yahoo issues have no Labels section at all — WCAG_/SeverityN_Accessibility
    // labels never exist, so these are N/A rather than perpetual failures.
    if (isYahoo) {
      results.push({ code: "S10", name: "WCAG Checkpoint Label", ok: true, detail: "N/A (Yahoo has no Labels section)", na: true });
      results.push({ code: "S11", name: "Severity/Impact Consistency", ok: true, detail: "N/A (Yahoo has no Labels section)", na: true });
    } else {
      results.push({
        code: "S10",
        name: "WCAG Checkpoint Label",
        ...checkCsvS10(fields.description, fields.successCriteria, fields.hasSuccessCriteriaColumn),
      });
      const s11 = checkSeverityImpactConsistency(fields.description, fields.impact);
      results.push({ code: "S11", name: "Severity/Impact Consistency", ok: s11.ok, detail: s11.detail });
    }
    if (!isAutomated) {
      results.push({ code: "S12", name: "Automation Checks", ok: true, detail: "N/A (Manual)", na: true });
    } else {
      results.push({ code: "S12", name: "Automation Checks", ...checkCsvS12(fields.description, mode.platform, mode.project) });
    }

    return results;
  }

  // Builds the exact "single summary table plus Flagged Issues section"
  // output the rule spec calls for, as plain markdown text (for Copy Report).
  function buildCsvReportMarkdown(mode, rowResults) {
    const isNative = mode.platform === "native";
    const codes = ["S1", "S2", "S3", "S4", "S5"]
      .concat(isNative ? ["S5a"] : [])
      .concat(["S6", "S7", "S8", "S9", "S10", "S11", "S12"]);

    const header = ["Issue ID", "Summary", "Method"].concat(codes);
    const lines = [];
    lines.push(`| ${header.join(" | ")} |`);
    lines.push(`| ${header.map(() => "---").join(" | ")} |`);

    rowResults.forEach((r) => {
      const cells = [r.issueId || String(r.rowIndex), (r.summary || "").slice(0, 40), r.method || ""];
      codes.forEach((code) => {
        const check = r.checks.find((c) => c.code === code);
        if (!check) {
          cells.push("N/A");
        } else if (check.na) {
          cells.push("N/A");
        } else if (check.ok) {
          cells.push("\u2705");
        } else {
          cells.push(`\u274C ${check.detail}`.replace(/\|/g, "/"));
        }
      });
      lines.push(`| ${cells.join(" | ")} |`);
    });

    lines.push("");
    lines.push("Flagged Issues Summary");
    lines.push("");
    const flagged = rowResults.filter((r) => r.checks.some((c) => !c.ok && !c.na));
    if (!flagged.length) {
      lines.push("No issues flagged \u2014 every row passed every applicable check.");
    } else {
      flagged.forEach((r) => {
        const failed = r.checks.filter((c) => !c.ok && !c.na);
        const critical = failed.filter((c) => c.critical);
        const rest = failed.filter((c) => !c.critical);
        lines.push(`- Issue ${r.issueId || r.rowIndex} (${(r.summary || "").slice(0, 50)}):`);
        critical.forEach((c) => lines.push(`  - \u26A0 CRITICAL \u2014 ${c.code} ${c.name}: ${c.detail}`));
        rest.forEach((c) => lines.push(`  - ${c.code} ${c.name}: ${c.detail}`));
      });
    }

    return lines.join("\n");
  }

  // Small stat card used by the dashboard (Total/Manual/Automated/Failure Rate).
  function buildStatCard(value, label, color) {
    const card = document.createElement("div");
    card.style.flex = "1 1 100px";
    card.style.minWidth = "100px";
    card.style.background = "var(--panel)";
    card.style.border = "1px solid var(--border)";
    card.style.borderRadius = "var(--radius)";
    card.style.padding = "8px 10px";
    card.style.textAlign = "center";

    const valueEl = document.createElement("div");
    valueEl.style.fontSize = "19px";
    valueEl.style.fontWeight = "700";
    valueEl.style.color = color || "var(--text)";
    valueEl.textContent = value;

    const labelEl = document.createElement("div");
    labelEl.style.fontSize = "10px";
    labelEl.style.color = "var(--text-dim)";
    labelEl.style.textTransform = "uppercase";
    labelEl.style.letterSpacing = "0.03em";
    labelEl.style.marginTop = "2px";
    labelEl.textContent = label;

    card.appendChild(valueEl);
    card.appendChild(labelEl);
    return card;
  }

  // Dashboard: Total / Manual / Automated / Failure Rate at a glance.
  function renderCsvDashboard(container, rowResults) {
    const total = rowResults.length;
    const automated = rowResults.filter((r) => String(r.method || "").trim().toLowerCase() === "automated").length;
    const manual = total - automated;
    const failedCount = rowResults.filter((r) => r.checks.some((c) => !c.ok && !c.na)).length;
    const failureRate = total ? Math.round((failedCount / total) * 100) : 0;

    const dash = document.createElement("div");
    dash.style.display = "flex";
    dash.style.flexWrap = "wrap";
    dash.style.gap = "8px";
    dash.style.marginBottom = "10px";

    dash.appendChild(buildStatCard(total, "Total Issues", "var(--accent)"));
    dash.appendChild(buildStatCard(manual, "Manual"));
    dash.appendChild(buildStatCard(automated, "Automated"));
    dash.appendChild(buildStatCard(`${failureRate}%`, "Failure Rate", failureRate > 0 ? "#b3261e" : "var(--ok)"));

    container.appendChild(dash);
  }

  // Fixed check-code order so failure groups always render in the same
  // S1...S12 sequence regardless of which rows/codes happened to fail.
  const CSV_CHECK_ORDER = ["S1", "S2", "S3", "S4", "S5", "S5a", "S6", "S7", "S8", "S9", "S10", "S11", "S12"];

  // Groups every failure by check type (S1, S2, ...) rather than by row, and
  // lists the affected Issue IDs under each — linked to the CSV's URL column
  // (when present) so the row can be opened directly from here.
  function renderCsvFailuresByType(container, rowResults) {
    const byCode = {};
    rowResults.forEach((r) => {
      r.checks.forEach((c) => {
        if (c.ok || c.na) return;
        if (!byCode[c.code]) byCode[c.code] = { name: c.name, critical: false, entries: [] };
        byCode[c.code].critical = byCode[c.code].critical || !!c.critical;
        byCode[c.code].entries.push({
          issueId: r.issueId || String(r.rowIndex),
          issueUrl: r.issueUrl,
          detail: c.detail,
        });
      });
    });

    const codes = Object.keys(byCode).sort((a, b) => CSV_CHECK_ORDER.indexOf(a) - CSV_CHECK_ORDER.indexOf(b));

    if (!codes.length) {
      const okLine = document.createElement("div");
      okLine.className = "count-badge";
      okLine.style.fontWeight = "700";
      okLine.textContent = "No failures \u2014 every row passed every applicable check.";
      container.appendChild(okLine);
      return;
    }

    codes.forEach((code) => {
      const group = byCode[code];
      const block = document.createElement("div");
      block.className = "errors-section";

      const heading = document.createElement("div");
      heading.className = "errors-heading";
      heading.textContent = `${group.critical ? "\u26A0 " : ""}${code} \u2014 ${group.name} (${group.entries.length} issue${
        group.entries.length === 1 ? "" : "s"
      })`;
      block.appendChild(heading);

      group.entries.forEach((e) => {
        const line = document.createElement("div");
        line.className = "count-badge status-error";

        if (e.issueUrl) {
          const link = document.createElement("a");
          link.href = e.issueUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = `#${e.issueId}`;
          link.style.color = "var(--accent)";
          link.style.fontWeight = "700";
          line.appendChild(link);
        } else {
          const idSpan = document.createElement("strong");
          idSpan.textContent = `#${e.issueId}`;
          line.appendChild(idSpan);
        }
        line.appendChild(document.createTextNode(": "));
        renderTextWithHighlightedQuotes(line, e.detail || "See check above.", true);
        block.appendChild(line);
      });

      container.appendChild(block);
    });
  }

  // Renders the dashboard followed by failures grouped by check type —
  // replaces the old one-block-per-row dump.
  function renderCsvResultsV2(container, rowResults) {
    container.innerHTML = "";
    renderCsvDashboard(container, rowResults);
    renderCsvFailuresByType(container, rowResults);
  }

  // ---------- JIRA Sanity (separate ruleset from the axe-Auditor CSV checks
  // above — validates JIRA ticket exports instead, entirely via user-defined
  // custom column checks; column names/values vary too much per project to
  // hardcode any fixed rules here). ----------

  // Renders the JIRA Sanity results table + Flagged Issues Summary, built
  // with DOM nodes (not innerHTML) since CSV cell content is untrusted text.
  function renderJiraResults(container, rowResults) {
    container.innerHTML = "";

    const passedCount = rowResults.filter((r) => r.checks.every((c) => c.ok)).length;
    const summary = document.createElement("div");
    summary.className = "count-badge";
    summary.textContent = `${passedCount}/${rowResults.length} issues passed all checks.`;
    container.appendChild(summary);

    const codes = rowResults.length ? rowResults[0].checks.map((c) => c.code) : [];
    const codeNames = rowResults.length ? rowResults[0].checks.map((c) => c.name) : [];

    if (codes.length) {
      const legend = document.createElement("div");
      legend.className = "count-badge";
      legend.style.marginTop = "4px";
      legend.textContent = "Legend: " + codes.map((code, i) => `${code} = ${codeNames[i]}`).join("  \u2022  ");
      container.appendChild(legend);
    }

    const table = document.createElement("table");
    table.style.width = "100%";
    table.style.borderCollapse = "collapse";
    table.style.fontSize = "12px";
    table.style.marginTop = "8px";

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    ["Issue ID", "Summary", ...codes].forEach((label, i) => {
      const th = document.createElement("th");
      th.textContent = label;
      const nameIdx = i - 2;
      if (nameIdx >= 0 && codeNames[nameIdx]) th.title = codeNames[nameIdx];
      th.style.padding = "4px";
      th.style.borderBottom = "1px solid var(--border)";
      th.style.textAlign = label === "Issue ID" || label === "Summary" ? "left" : "center";
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    rowResults.forEach((r) => {
      const tr = document.createElement("tr");

      const idCell = document.createElement("td");
      if (r.issueUrl) {
        const link = document.createElement("a");
        link.href = r.issueUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = r.issueId || String(r.rowIndex);
        idCell.appendChild(link);
      } else {
        idCell.textContent = r.issueId || String(r.rowIndex);
      }
      idCell.style.padding = "4px";
      idCell.style.borderBottom = "1px solid var(--border)";
      tr.appendChild(idCell);

      const summaryCell = document.createElement("td");
      summaryCell.textContent = (r.summary || "").slice(0, 40);
      summaryCell.style.padding = "4px";
      summaryCell.style.borderBottom = "1px solid var(--border)";
      tr.appendChild(summaryCell);

      r.checks.forEach((c) => {
        const td = document.createElement("td");
        td.textContent = c.ok ? "\u2705" : "\u274C";
        td.title = c.detail || "";
        td.style.padding = "4px";
        td.style.textAlign = "center";
        td.style.borderBottom = "1px solid var(--border)";
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    container.appendChild(table);

    const flagged = rowResults.filter((r) => r.checks.some((c) => !c.ok));
    if (flagged.length) {
      const heading = document.createElement("div");
      heading.style.marginTop = "10px";
      heading.style.fontWeight = "700";
      heading.style.fontSize = "12px";
      heading.textContent = "Flagged Issues Summary";
      container.appendChild(heading);

      flagged.forEach((r) => {
        const item = document.createElement("div");
        item.style.marginTop = "4px";
        item.style.fontSize = "12px";
        const failed = r.checks.filter((c) => !c.ok);
        const detailText = failed.map((c) => `${c.code} ${c.name} \u2014 ${c.detail}`).join("; ");
        const strong = document.createElement("strong");
        if (r.issueUrl) {
          const link = document.createElement("a");
          link.href = r.issueUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = r.issueId || r.rowIndex;
          strong.appendChild(link);
        } else {
          strong.textContent = r.issueId || r.rowIndex;
        }
        item.appendChild(strong);
        item.appendChild(document.createTextNode(` (${(r.summary || "").slice(0, 50)}): ${detailText}`));
        container.appendChild(item);
      });
    }
  }

  function buildJiraReportMarkdown(rowResults) {
    const checkNames = rowResults.length ? rowResults[0].checks.map((c) => `${c.code} ${c.name}`) : [];
    const header = ["Issue ID", "Summary", ...checkNames];
    const lines = [];
    lines.push(`| ${header.join(" | ")} |`);
    lines.push(`| ${header.map(() => "---").join(" | ")} |`);

    rowResults.forEach((r) => {
      const idLabel = r.issueId || String(r.rowIndex);
      const idCell = r.issueUrl ? `[${idLabel}](${r.issueUrl})` : idLabel;
      const cells = [idCell, (r.summary || "").slice(0, 40).replace(/\|/g, "/")];
      r.checks.forEach((c) => {
        cells.push(c.ok ? "\u2705" : `\u274C ${c.detail}`.replace(/\|/g, "/"));
      });
      lines.push(`| ${cells.join(" | ")} |`);
    });

    lines.push("");
    lines.push("Flagged Issues Summary");
    lines.push("");
    const flagged = rowResults.filter((r) => r.checks.some((c) => !c.ok));
    if (!flagged.length) {
      lines.push("No issues flagged \u2014 every row passed every check.");
    } else {
      flagged.forEach((r) => {
        const failed = r.checks.filter((c) => !c.ok);
        const idLabel = r.issueId || r.rowIndex;
        const idText = r.issueUrl ? `[${idLabel}](${r.issueUrl})` : idLabel;
        lines.push(`- Issue ${idText} (${(r.summary || "").slice(0, 50)}):`);
        failed.forEach((c) => lines.push(`  - ${c.code} ${c.name}: ${c.detail}`));
      });
    }

    const passedCount = rowResults.filter((r) => r.checks.every((c) => c.ok)).length;
    lines.push("");
    lines.push(`${passedCount}/${rowResults.length} issues passed all checks.`);

    return lines.join("\n");
  }

  // Best-effort Issue ID / Summary column detection for display purposes only
  // (not part of the C1-C4 checks themselves).
  function detectJiraDisplayColumns(headers) {
    const norm = headers.map((h) => String(h || "").toLowerCase());
    const findIdx = (patterns) => {
      for (const p of patterns) {
        const idx = norm.findIndex((h) => h.includes(p));
        if (idx !== -1) return idx;
      }
      return -1;
    };
    return {
      issueId: findIdx(["issue key", "issue id", "issue_id", "ticket id", "key", "id"]),
      summary: findIdx(["summary", "title"]),
      issueUrl: findIdx(["issue url", "issue_url", "ticket url", "jira link", "issue link", "url"]),
    };
  }

  // Spreadsheet-style column letters (0->A, 1->B, ..., 25->Z, 26->AA, ...)
  // for identifying which physical column to use when a CSV has duplicate
  // header names.
  function columnLetterFromIndex(idx) {
    let n = idx + 1;
    let letters = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      letters = String.fromCharCode(65 + rem) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return letters;
  }

  function findAllColumnIndexesCI(headers, name) {
    const norm = String(name || "").trim().toLowerCase();
    const result = [];
    headers.forEach((h, idx) => {
      if (String(h || "").trim().toLowerCase() === norm) result.push(idx);
    });
    return result;
  }

  // Runs one user-defined custom rule against a row. resolvedIdxs is usually
  // one column index, but can be more than one if the user selected multiple
  // duplicate-named columns — the rule passes if ANY selected column satisfies it.
  //   - Blank expected content -> "must not be empty" (e.g. Attachment, Summary).
  //   - Content with a comma -> "must contain ALL listed values" (e.g. Labels
  //     needing both "A11y_Audit_2026" and "Product=Frame_io" present).
  //   - Otherwise -> exact match, case-sensitive.
  function runCustomRuleCheck(rule, resolvedIdxs, row) {
    const values = resolvedIdxs.map((idx) => String(row[idx] || "").trim());
    let content = String(rule.content || "").trim();
    if (content.toLowerCase() === "should not be empty") content = "";

    if (!content) {
      const ok = values.some((v) => !!v);
      return { ok, detail: ok ? "" : `"${rule.columnName}" is empty.` };
    }

    if (content.includes(",")) {
      const required = content
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const ok = values.some((v) => required.every((req) => v.includes(req)));
      const missing = required.filter((req) => !values.some((v) => v.includes(req)));
      return {
        ok,
        detail: ok ? "" : `Missing required value(s) in "${rule.columnName}": ${missing.join(", ")}.`,
      };
    }

    const ok = values.some((v) => v === content);
    return {
      ok,
      detail: ok ? "" : `"${rule.columnName}" is "${values[0] || "(empty)"}", expected "${content}".`,
    };
  }

  // Parses pasted rule text in the format "Column, Content; Column, Content;
  // ...". Only the FIRST comma in each rule separates column name from
  // content — content itself may contain further commas (the "must contain
  // all of these values" case), which is why rules are joined with ";" and
  // not ",".
  function parsePastedRules(text) {
    const rules = [];
    String(text || "")
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((ruleStr) => {
        const commaIdx = ruleStr.indexOf(",");
        if (commaIdx === -1) return;
        const columnName = ruleStr.slice(0, commaIdx).trim();
        const content = ruleStr.slice(commaIdx + 1).trim();
        if (!columnName) return;
        rules.push({ id: `rule-${Date.now()}-${Math.random()}`, columnName, content });
      });
    return rules;
  }

  function renderJiraSanityUi() {
    const notice = document.createElement("div");
    notice.className = "template-notice";
    notice.textContent =
      "Validates JIRA ticket exports (not axe-Auditor exports) against checks you define \u2014 paste or build a table of column/expected-content rules below, since column names and value formats vary by project. Read-only, nothing is written back.";
    els.content.appendChild(notice);

    const fileRow = document.createElement("div");
    fileRow.className = "controls-row";

    const fileGroup = document.createElement("div");
    fileGroup.className = "upload-group";

    const fileLabel = document.createElement("label");
    fileLabel.className = "upload-btn";
    fileLabel.setAttribute("for", "jira-sanity-input");
    fileLabel.textContent = "Choose CSV";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".csv";
    fileInput.id = "jira-sanity-input";
    fileInput.hidden = true;

    const fileInfo = document.createElement("div");
    fileInfo.className = "excel-info";

    fileGroup.appendChild(fileLabel);
    fileGroup.appendChild(fileInput);
    fileGroup.appendChild(fileInfo);
    fileRow.appendChild(fileGroup);

    const removeBtn = document.createElement("button");
    removeBtn.className = "copy-btn";
    removeBtn.type = "button";
    removeBtn.textContent = "Remove File";
    removeBtn.style.display = "none";
    fileRow.appendChild(removeBtn);

    els.content.appendChild(fileRow);

    const statusMsg = document.createElement("div");
    statusMsg.className = "count-badge";
    els.content.appendChild(statusMsg);

    const mappingWrap = document.createElement("div");
    mappingWrap.style.marginTop = "8px";
    els.content.appendChild(mappingWrap);

    const actionRow = document.createElement("div");
    actionRow.className = "controls-row";
    actionRow.style.display = "none";

    const analyzeBtn = document.createElement("button");
    analyzeBtn.className = "action-btn";
    analyzeBtn.type = "button";
    analyzeBtn.textContent = "Analyze";
    actionRow.appendChild(analyzeBtn);

    const copyReportBtn = document.createElement("button");
    copyReportBtn.className = "copy-btn";
    copyReportBtn.type = "button";
    copyReportBtn.textContent = "Copy Report";
    copyReportBtn.style.display = "none";
    actionRow.appendChild(copyReportBtn);

    els.content.appendChild(actionRow);

    const resultsWrap = document.createElement("div");
    resultsWrap.style.marginTop = "8px";
    els.content.appendChild(resultsWrap);

    let headers = null;
    let rows = null;
    let lastRowResults = null;
    let jiraCustomRules = []; // { id, columnName, content }
    let jiraRuleResolution = {}; // rule.id -> [resolved column indexes]
    let jiraValidated = false;

    function resetAll() {
      headers = null;
      rows = null;
      lastRowResults = null;
      jiraRuleResolution = {};
      jiraValidated = false;
      fileInput.value = "";
      fileInfo.innerHTML = "";
      removeBtn.style.display = "none";
      mappingWrap.innerHTML = "";
      actionRow.style.display = "none";
      copyReportBtn.style.display = "none";
      resultsWrap.innerHTML = "";
      setStatus(statusMsg, "", false);
    }

    function renderMapping() {
      mappingWrap.innerHTML = "";

      // ---- Custom column checks (fully user-defined; the old fixed
      // Priority/Severity/Attachments checks were removed since their exact
      // column names and value formats vary too much per project to hardcode) ----
      const pasteLabel = document.createElement("div");
      pasteLabel.className = "inline-group-label";
      pasteLabel.textContent = "Paste fields to check:";
      mappingWrap.appendChild(pasteLabel);

      const pasteHint = document.createElement("div");
      pasteHint.className = "count-badge";
      pasteHint.textContent =
        'Format: "Column, Content; Column, Content; ..." \u2014 e.g. "Work Type, Bug; Summary, should not be empty; Labels, A11y_Audit_2026, Product=Frame_io". Use "should not be empty" (or just leave the content blank) for a not-empty check; a comma-separated list of values means the column must contain all of them.';
      mappingWrap.appendChild(pasteHint);

      const pasteTextarea = document.createElement("textarea");
      pasteTextarea.rows = 3;
      pasteTextarea.style.width = "100%";
      pasteTextarea.style.fontSize = "12px";
      pasteTextarea.style.marginTop = "4px";
      mappingWrap.appendChild(pasteTextarea);

      const pasteActionsRow = document.createElement("div");
      pasteActionsRow.className = "controls-row";
      pasteActionsRow.style.marginTop = "4px";

      const createTableBtn = document.createElement("button");
      createTableBtn.className = "action-btn";
      createTableBtn.type = "button";
      createTableBtn.textContent = "Create Table";
      pasteActionsRow.appendChild(createTableBtn);

      const resetPasteBtn = document.createElement("button");
      resetPasteBtn.className = "copy-btn";
      resetPasteBtn.type = "button";
      resetPasteBtn.textContent = "Reset";
      pasteActionsRow.appendChild(resetPasteBtn);

      mappingWrap.appendChild(pasteActionsRow);

      const pasteStatus = document.createElement("div");
      pasteStatus.className = "count-badge";
      mappingWrap.appendChild(pasteStatus);

      resetPasteBtn.addEventListener("click", () => {
        pasteTextarea.value = "";
        setStatus(pasteStatus, "", false);
      });

      const customHeading = document.createElement("div");
      customHeading.className = "inline-group-label";
      customHeading.style.marginTop = "10px";
      customHeading.style.marginBottom = "2px";
      customHeading.textContent =
        "Custom column checks (column name, case-insensitive; expected content, exact case \u2014 leave content blank for \u201Cmust not be empty\u201D, use a comma-separated list for \u201Cmust contain all of these\u201D):";
      mappingWrap.appendChild(customHeading);

      const customRulesTable = document.createElement("div");
      mappingWrap.appendChild(customRulesTable);

      function renderCustomRulesRows() {
        customRulesTable.innerHTML = "";
        jiraCustomRules.forEach((rule) => {
          const row = document.createElement("div");
          row.className = "inline-row";

          const colInput = document.createElement("input");
          colInput.type = "text";
          colInput.placeholder = "Column name (e.g. Work Type)";
          colInput.value = rule.columnName;
          colInput.style.flex = "1";
          colInput.addEventListener("input", () => {
            rule.columnName = colInput.value;
            jiraValidated = false;
            actionRow.style.display = "none";
          });

          const contentInput = document.createElement("input");
          contentInput.type = "text";
          contentInput.placeholder = "Expected content (e.g. Bug)";
          contentInput.value = rule.content;
          contentInput.style.flex = "1";
          contentInput.addEventListener("input", () => {
            rule.content = contentInput.value;
            jiraValidated = false;
            actionRow.style.display = "none";
          });

          const removeRowBtn = document.createElement("button");
          removeRowBtn.className = "copy-btn";
          removeRowBtn.type = "button";
          removeRowBtn.textContent = "Remove";
          removeRowBtn.addEventListener("click", () => {
            jiraCustomRules = jiraCustomRules.filter((r) => r.id !== rule.id);
            delete jiraRuleResolution[rule.id];
            jiraValidated = false;
            actionRow.style.display = "none";
            renderCustomRulesRows();
          });

          row.appendChild(colInput);
          row.appendChild(contentInput);
          row.appendChild(removeRowBtn);
          customRulesTable.appendChild(row);
        });
      }
      renderCustomRulesRows();

      const addRowBtn = document.createElement("button");
      addRowBtn.className = "copy-btn";
      addRowBtn.type = "button";
      addRowBtn.textContent = "+ Add Row";
      addRowBtn.style.marginTop = "4px";
      addRowBtn.addEventListener("click", () => {
        jiraCustomRules.push({ id: `rule-${Date.now()}-${Math.random()}`, columnName: "", content: "" });
        renderCustomRulesRows();
      });
      mappingWrap.appendChild(addRowBtn);

      createTableBtn.addEventListener("click", () => {
        const parsed = parsePastedRules(pasteTextarea.value);
        if (!parsed.length) {
          setStatus(
            pasteStatus,
            '\u26D4 Couldn\'t parse any rules \u2014 expected "Column, Content; Column, Content; ...".',
            true
          );
          return;
        }
        jiraCustomRules = parsed;
        renderCustomRulesRows();
        jiraValidated = false;
        actionRow.style.display = "none";

        if (headers && rows) {
          setStatus(pasteStatus, `Parsed ${parsed.length} rule(s) into the table below. Validating against the CSV\u2026`, false);
          runValidate();
        } else {
          setStatus(pasteStatus, `Parsed ${parsed.length} rule(s) into the table below. Upload a CSV, then click Validate.`, false);
        }
      });

      const validateBtn = document.createElement("button");
      validateBtn.className = "action-btn";
      validateBtn.type = "button";
      validateBtn.textContent = "Validate";
      validateBtn.style.marginTop = "8px";
      validateBtn.style.marginLeft = "8px";
      mappingWrap.appendChild(validateBtn);

      const validateStatus = document.createElement("div");
      validateStatus.className = "count-badge";
      mappingWrap.appendChild(validateStatus);

      const duplicateResolutionWrap = document.createElement("div");
      mappingWrap.appendChild(duplicateResolutionWrap);

      function renderDuplicateResolution(duplicateRules) {
        duplicateResolutionWrap.innerHTML = "";
        const checkboxGroups = [];

        duplicateRules.forEach(({ rule, matches }) => {
          const wrap = document.createElement("div");
          wrap.style.marginTop = "6px";
          const label = document.createElement("div");
          label.className = "count-badge status-error";
          label.style.fontWeight = "700";
          label.textContent = `"${rule.columnName}" matches multiple columns \u2014 choose which to check:`;
          wrap.appendChild(label);

          const boxes = [];
          matches.forEach((idx) => {
            const optLabel = document.createElement("label");
            optLabel.style.display = "inline-flex";
            optLabel.style.alignItems = "center";
            optLabel.style.gap = "4px";
            optLabel.style.marginRight = "10px";
            optLabel.style.fontSize = "11.5px";
            const cb = document.createElement("input");
            cb.type = "checkbox";
            cb.value = String(idx);
            optLabel.appendChild(cb);
            optLabel.appendChild(document.createTextNode(`Column ${columnLetterFromIndex(idx)} ("${headers[idx]}")`));
            wrap.appendChild(optLabel);
            boxes.push(cb);
          });

          checkboxGroups.push({ rule, boxes });
          duplicateResolutionWrap.appendChild(wrap);
        });

        const confirmBtn = document.createElement("button");
        confirmBtn.className = "action-btn";
        confirmBtn.type = "button";
        confirmBtn.textContent = "Confirm Selection";
        confirmBtn.style.marginTop = "8px";
        confirmBtn.addEventListener("click", () => {
          let allChosen = true;
          checkboxGroups.forEach(({ rule, boxes }) => {
            const chosen = boxes.filter((b) => b.checked).map((b) => parseInt(b.value, 10));
            if (!chosen.length) allChosen = false;
            jiraRuleResolution[rule.id] = chosen;
          });
          if (!allChosen) {
            setStatus(validateStatus, "Pick at least one column for every duplicated name before confirming.", true);
            return;
          }
          jiraValidated = true;
          duplicateResolutionWrap.innerHTML = "";
          setStatus(validateStatus, "CSV is ready for sanity.", false);
          actionRow.style.display = "";
        });
        duplicateResolutionWrap.appendChild(confirmBtn);
      }

      function runValidate() {
        duplicateResolutionWrap.innerHTML = "";
        jiraRuleResolution = {};

        if (!headers || !rows) {
          setStatus(validateStatus, "Upload a CSV first, then Validate.", true);
          jiraValidated = false;
          actionRow.style.display = "none";
          return;
        }

        const unmatched = [];
        const duplicateRules = [];

        jiraCustomRules
          .filter((r) => r.columnName.trim())
          .forEach((rule) => {
            const matches = findAllColumnIndexesCI(headers, rule.columnName);
            if (matches.length === 0) {
              unmatched.push(rule);
            } else if (matches.length === 1) {
              jiraRuleResolution[rule.id] = matches;
            } else {
              duplicateRules.push({ rule, matches });
            }
          });

        if (unmatched.length) {
          setStatus(
            validateStatus,
            `\u26D4 Column(s) not found in this CSV: ${unmatched.map((r) => r.columnName).join(", ")}.`,
            true
          );
          jiraValidated = false;
          actionRow.style.display = "none";
          return;
        }

        if (duplicateRules.length) {
          setStatus(
            validateStatus,
            "Multiple columns share the same name \u2014 pick which one(s) to check for each below, then Confirm Selection.",
            true
          );
          renderDuplicateResolution(duplicateRules);
          jiraValidated = false;
          actionRow.style.display = "none";
          return;
        }

        jiraValidated = true;
        setStatus(validateStatus, "CSV is ready for sanity.", false);
        actionRow.style.display = "";
      }

      validateBtn.addEventListener("click", runValidate);

      // Analyze only reappears after a successful Validate (see above) — hide
      // it here whenever the mapping is (re)built, e.g. on a fresh upload.
      actionRow.style.display = "none";
    }

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseCsv(text);
        if (!parsed.rows.length) {
          setStatus(statusMsg, "No data rows found in the CSV.", true);
          return;
        }
        headers = parsed.headers;
        rows = parsed.rows;

        fileInfo.innerHTML = "";
        const name = document.createElement("span");
        name.textContent = file.name;
        fileInfo.appendChild(name);
        removeBtn.style.display = "";

        resultsWrap.innerHTML = "";
        copyReportBtn.style.display = "none";
        lastRowResults = null;

        renderMapping();
        setStatus(
          statusMsg,
          `Loaded "${file.name}" (${rows.length} rows). Map the columns and add any custom checks below, then click Validate.`,
          false
        );
      } catch (err) {
        setStatus(statusMsg, "Couldn't read the file: " + err.message, true);
      }
    });

    removeBtn.addEventListener("click", resetAll);

    analyzeBtn.addEventListener("click", () => {
      if (!headers || !rows) {
        setStatus(statusMsg, "Choose a CSV file first.", true);
        return;
      }
      if (!jiraValidated) {
        setStatus(statusMsg, "Click Validate first.", true);
        return;
      }
      const displayCols = detectJiraDisplayColumns(headers);
      const activeRules = jiraCustomRules.filter((r) => r.columnName.trim() && jiraRuleResolution[r.id]);

      if (!activeRules.length) {
        setStatus(statusMsg, "No custom checks to run \u2014 add at least one row (or paste rules) before analyzing.", true);
        return;
      }

      const rowResults = rows.map((row, i) => {
        const checks = activeRules.map((rule, ruleIdx) => {
          const result = runCustomRuleCheck(rule, jiraRuleResolution[rule.id], row);
          return {
            code: `X${ruleIdx + 1}`,
            name: `Custom: ${rule.columnName}`,
            ok: result.ok,
            detail: result.detail,
          };
        });
        return {
          rowIndex: i + 2,
          issueId: displayCols.issueId !== -1 ? row[displayCols.issueId] || "" : "",
          summary: displayCols.summary !== -1 ? row[displayCols.summary] || "" : "",
          issueUrl: displayCols.issueUrl !== -1 ? row[displayCols.issueUrl] || "" : "",
          checks,
        };
      });

      lastRowResults = rowResults;
      renderJiraResults(resultsWrap, rowResults);
      copyReportBtn.style.display = "";

      const passedCount = rowResults.filter((r) => r.checks.every((c) => c.ok)).length;
      setStatus(statusMsg, `Analyzed ${rowResults.length} row(s). ${passedCount}/${rowResults.length} passed all checks.`, passedCount < rowResults.length);
    });

    copyReportBtn.addEventListener("click", () => {
      if (!lastRowResults) return;
      copyToClipboard(buildJiraReportMarkdown(lastRowResults), copyReportBtn);
    });
  }


  function renderJiraStatusMode() {
    const notice = document.createElement("div");
    notice.className = "template-notice";
    notice.textContent =
      "Upload the status files your internal logging tool produces (Auditor Issue ID / Jira Issue ID mapping) to catch duplicate/failed assignments, club several into one file, and compare summaries between your auditor export and JIRA export to catch mismatched linking. Everything here is read-only against your files \u2014 nothing is written back to the auditor or JIRA. Status files you add are remembered even after closing this window, so you can add a few now and more later before clubbing.";
    els.content.appendChild(notice);

    let statusFiles = []; // { id, name, headers, cols, rows: [{row, rowIndex}], validation, checked }
    let clubbedResult = null; // { headers, rows: [{row, rowIndex, sourceFile}], validation }
    let auditorExportFiles = []; // [{ name, cols, rows }] - multiple, since real usage spans several page exports
    let jiraExportData = null; // { headers, cols, rows }

    const STORAGE_KEY = "jiraStatusFiles";

    async function persistStatusFiles() {
      // Store only plain serializable fields (drop nothing here — everything
      // on these objects is already plain data, no File/DOM references).
      await storageSet(STORAGE_KEY, statusFiles);
    }

    // ---- File list ----
    const fileListHeading = document.createElement("div");
    fileListHeading.className = "inline-group-label";
    fileListHeading.textContent = "Status files:";
    els.content.appendChild(fileListHeading);

    const fileListWrap = document.createElement("div");
    els.content.appendChild(fileListWrap);

    const addFileRow = document.createElement("div");
    addFileRow.className = "controls-row";
    addFileRow.style.marginTop = "6px";

    const addFileLabel = document.createElement("label");
    addFileLabel.className = "upload-btn";
    addFileLabel.setAttribute("for", "jira-status-file-input");
    addFileLabel.textContent = "Add File(s)";

    const addFileInput = document.createElement("input");
    addFileInput.type = "file";
    addFileInput.accept = ".xlsx,.xls,.csv";
    addFileInput.multiple = true;
    addFileInput.id = "jira-status-file-input";
    addFileInput.hidden = true;

    const selectAllLabel = document.createElement("label");
    selectAllLabel.style.display = "inline-flex";
    selectAllLabel.style.alignItems = "center";
    selectAllLabel.style.gap = "4px";
    selectAllLabel.style.fontSize = "11.5px";
    selectAllLabel.style.fontWeight = "600";
    const selectAllCheckbox = document.createElement("input");
    selectAllCheckbox.type = "checkbox";
    selectAllLabel.appendChild(selectAllCheckbox);
    selectAllLabel.appendChild(document.createTextNode("Select All"));

    const clubBtn = document.createElement("button");
    clubBtn.className = "action-btn";
    clubBtn.type = "button";
    clubBtn.textContent = "Club All JIRA Issues";

    const clearAllBtn = document.createElement("button");
    clearAllBtn.className = "copy-btn";
    clearAllBtn.type = "button";
    clearAllBtn.textContent = "Clear";

    addFileRow.appendChild(addFileLabel);
    addFileRow.appendChild(addFileInput);
    addFileRow.appendChild(selectAllLabel);
    addFileRow.appendChild(clubBtn);
    addFileRow.appendChild(clearAllBtn);
    els.content.appendChild(addFileRow);

    const statusMsg = document.createElement("div");
    statusMsg.className = "count-badge";
    els.content.appendChild(statusMsg);

    // ---- Club results ----
    const clubResultsWrap = document.createElement("div");
    clubResultsWrap.className = "errors-section";
    clubResultsWrap.style.display = "none";
    els.content.appendChild(clubResultsWrap);

    // ---- Compare section ----
    const compareSection = document.createElement("div");
    compareSection.style.marginTop = "12px";
    compareSection.style.display = "none";
    els.content.appendChild(compareSection);

    function summarizeValidation(validation) {
      const parts = [];
      if (validation.duplicateJiraIds.length) {
        parts.push(`${validation.duplicateJiraIds.length} JIRA ID(s) linked to multiple Auditor IDs`);
      }
      if (validation.duplicateAuditorIds.length) {
        parts.push(`${validation.duplicateAuditorIds.length} Auditor ID(s) linked to multiple JIRA IDs`);
      }
      if (validation.failed.length) {
        parts.push(`${validation.failed.length} row(s) not marked Success`);
      }
      return parts;
    }

    // Renders the actual itemized list of every duplicate/failed row (not
    // just a rolled-up count), each labeled with its Auditor ID so specific
    // problem rows can be found directly instead of just knowing a count exists.
    function renderIssueDetails(container, validation, cols) {
      validation.duplicateJiraIds.forEach(({ jiraId, entries }) => {
        const line = document.createElement("div");
        line.className = "count-badge status-error";
        const auditorIds = entries.map((e) => e.row[cols.auditorId]).join(", ");
        const sources = entries[0].sourceFile ? ` (from: ${entries.map((e) => e.sourceFile).join(", ")})` : "";
        line.textContent = `Duplicate JIRA ID ${jiraId} \u2192 Auditor IDs: ${auditorIds}${sources}`;
        container.appendChild(line);
      });
      validation.duplicateAuditorIds.forEach(({ auditorId, entries }) => {
        const line = document.createElement("div");
        line.className = "count-badge status-error";
        const jiraIds = entries.map((e) => e.row[cols.jiraId]).join(", ");
        const sources = entries[0].sourceFile ? ` (from: ${entries.map((e) => e.sourceFile).join(", ")})` : "";
        line.textContent = `Duplicate Auditor ID ${auditorId} \u2192 JIRA IDs: ${jiraIds}${sources}`;
        container.appendChild(line);
      });
      validation.failed.forEach((r) => {
        const line = document.createElement("div");
        line.className = "count-badge status-error";
        const auditorId = cols.auditorId !== -1 ? r.row[cols.auditorId] : "?";
        const jiraId = cols.jiraId !== -1 ? r.row[cols.jiraId] : "?";
        const source = r.sourceFile ? ` (from: ${r.sourceFile})` : "";
        line.textContent = `Auditor ID ${auditorId} (JIRA ${jiraId}) not marked Success \u2014 Status: "${r.status}"${source}`;
        container.appendChild(line);
      });
    }

    function renderFileList() {
      fileListWrap.innerHTML = "";
      if (!statusFiles.length) {
        fileListWrap.innerHTML = '<div class="empty-state">No files added yet.</div>';
        return;
      }
      statusFiles.forEach((f) => {
        const row = document.createElement("div");
        row.className = "field-block";
        row.style.padding = "8px 10px";
        row.style.display = "flex";
        row.style.alignItems = "flex-start";
        row.style.gap = "8px";

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = f.checked;
        cb.style.marginTop = "2px";
        cb.addEventListener("change", () => {
          f.checked = cb.checked;
          selectAllCheckbox.checked = statusFiles.every((sf) => sf.checked);
          persistStatusFiles();
        });
        row.appendChild(cb);

        const info = document.createElement("div");
        info.style.flex = "1";

        const nameLine = document.createElement("div");
        nameLine.style.fontWeight = "600";
        nameLine.style.fontSize = "12.5px";
        nameLine.textContent = `${f.name} (${f.rows.length} rows)`;
        info.appendChild(nameLine);

        const problems = summarizeValidation(f.validation);
        if (problems.length) {
          const countLine = document.createElement("div");
          countLine.className = "count-badge status-error";
          countLine.textContent = `\u26D4 ${problems.join("; ")}:`;
          info.appendChild(countLine);
          renderIssueDetails(info, f.validation, f.cols);
        } else {
          const okLine = document.createElement("div");
          okLine.className = "count-badge";
          okLine.textContent = "\u2705 No issues found in this file.";
          info.appendChild(okLine);
        }
        row.appendChild(info);

        const removeBtn = document.createElement("button");
        removeBtn.className = "copy-btn";
        removeBtn.type = "button";
        removeBtn.textContent = "Remove";
        removeBtn.addEventListener("click", () => {
          statusFiles = statusFiles.filter((sf) => sf.id !== f.id);
          renderFileList();
          persistStatusFiles();
        });
        row.appendChild(removeBtn);

        fileListWrap.appendChild(row);
      });
    }
    renderFileList();

    // Restore previously-added status files from storage, if any.
    (async () => {
      const stored = await storageGet(STORAGE_KEY);
      if (stored && stored.length) {
        statusFiles = stored;
        renderFileList();
        selectAllCheckbox.checked = statusFiles.every((sf) => sf.checked);
        setStatus(statusMsg, `Restored ${statusFiles.length} previously-added file(s).`, false);
      }
    })();

    async function handleFilesAdded(fileList) {
      const files = Array.from(fileList || []);
      if (!files.length) return;
      let addedCount = 0;
      let errorCount = 0;

      for (const file of files) {
        setStatus(statusMsg, `Reading "${file.name}"\u2026`, false);
        try {
          const { headers, rows } = await readUploadedTableFile(file);
          const cols = detectStatusColumns(headers);
          if (cols.auditorId === -1 || cols.jiraId === -1) {
            setStatus(
              statusMsg,
              `\u26D4 "${file.name}" doesn't look like a status file \u2014 couldn't find "Auditor Issue ID"/"Jira Issue ID" columns. Skipped.`,
              true
            );
            errorCount++;
            continue;
          }
          const wrappedRows = rows.map((row, i) => ({ row, rowIndex: i + 2 }));
          const validation = validateStatusRows(cols, wrappedRows);
          statusFiles.push({
            id: `file-${Date.now()}-${Math.random()}`,
            name: file.name,
            headers,
            cols,
            rows: wrappedRows,
            validation,
            checked: true,
          });
          addedCount++;
        } catch (err) {
          setStatus(statusMsg, `Error reading "${file.name}": ${err.message}`, true);
          errorCount++;
        }
      }

      renderFileList();
      await persistStatusFiles();
      setStatus(
        statusMsg,
        `Added ${addedCount} file(s).${errorCount ? ` ${errorCount} file(s) had errors \u2014 see above.` : ""}`,
        errorCount > 0
      );
    }

    addFileInput.addEventListener("change", async () => {
      await handleFilesAdded(addFileInput.files);
      addFileInput.value = "";
    });

    selectAllCheckbox.addEventListener("change", () => {
      statusFiles.forEach((f) => (f.checked = selectAllCheckbox.checked));
      renderFileList();
      persistStatusFiles();
    });

    clearAllBtn.addEventListener("click", async () => {
      statusFiles = [];
      clubbedResult = null;
      auditorExportFiles = [];
      jiraExportData = null;
      await storageRemove(STORAGE_KEY);
      renderFileList();
      clubResultsWrap.innerHTML = "";
      clubResultsWrap.style.display = "none";
      compareSection.innerHTML = "";
      compareSection.style.display = "none";
      selectAllCheckbox.checked = false;
      setStatus(statusMsg, "Cleared everything.", false);
    });

    clubBtn.addEventListener("click", () => {
      const checkedFiles = statusFiles.filter((f) => f.checked);
      if (!checkedFiles.length) {
        setStatus(statusMsg, "Check at least one file to club.", true);
        return;
      }

      const baseCols = checkedFiles[0].cols;
      const combinedRows = [];
      checkedFiles.forEach((f) => {
        f.rows.forEach((r) => combinedRows.push({ ...r, sourceFile: f.name }));
      });

      const validation = validateStatusRows(baseCols, combinedRows);
      clubbedResult = {
        headers: [...checkedFiles[0].headers, "Source File"],
        cols: baseCols,
        rows: combinedRows,
        validation,
      };

      renderClubResults();
      compareSection.style.display = "";
      renderCompareSection();
    });

    function renderClubResults() {
      clubResultsWrap.innerHTML = "";
      clubResultsWrap.style.display = "";

      const heading = document.createElement("div");
      heading.className = "errors-heading";
      heading.textContent = "Clubbed Result";
      clubResultsWrap.appendChild(heading);

      const countLine = document.createElement("div");
      countLine.className = "count-badge";
      countLine.textContent = `${clubbedResult.rows.length} total row(s) from ${new Set(clubbedResult.rows.map((r) => r.sourceFile)).size} file(s).`;
      clubResultsWrap.appendChild(countLine);

      const problems = summarizeValidation(clubbedResult.validation);
      const statusLine = document.createElement("div");
      statusLine.className = "count-badge";
      if (problems.length) {
        statusLine.classList.add("status-error");
        statusLine.textContent = `\u26D4 Across the clubbed set: ${problems.join("; ")} (catches duplicates spanning different files, not just within one):`;
        clubResultsWrap.appendChild(statusLine);
        renderIssueDetails(clubResultsWrap, clubbedResult.validation, clubbedResult.cols);
      } else {
        statusLine.textContent = "\u2705 No duplicates or failures found across the clubbed set.";
        clubResultsWrap.appendChild(statusLine);
      }

      const downloadBtn = document.createElement("button");
      downloadBtn.className = "action-btn";
      downloadBtn.type = "button";
      downloadBtn.textContent = "Download Clubbed File";
      downloadBtn.style.marginTop = "8px";
      downloadBtn.addEventListener("click", () => {
        try {
          const aoa = clubbedResult.rows.map((r) => [...r.row, r.sourceFile]);
          downloadAsXlsx("clubbed-jira-status.xlsx", clubbedResult.headers, aoa);
        } catch (err) {
          setStatus(statusMsg, "Download error: " + err.message, true);
        }
      });
      clubResultsWrap.appendChild(downloadBtn);
    }

    // ---- Compare: Auditor export (Issue ID + Summary) vs JIRA export (Issue key + Summary) ----
    function renderCompareSection() {
      compareSection.innerHTML = "";

      const heading = document.createElement("div");
      heading.className = "inline-group-label";
      heading.textContent = "Compare (uses the clubbed result above):";
      compareSection.appendChild(heading);

      const uploadRow = document.createElement("div");
      uploadRow.className = "controls-row";
      uploadRow.style.marginTop = "6px";

      // Auditor Export supports multiple files, since real usage typically
      // spans several page exports — an Auditor ID only "not found" if it's
      // missing from ALL of them, not just whichever single file was uploaded.
      const auditorGroup = document.createElement("div");
      auditorGroup.className = "upload-group";
      const auditorLabel = document.createElement("label");
      auditorLabel.className = "upload-btn";
      auditorLabel.setAttribute("for", "jira-status-auditor-input");
      auditorLabel.textContent = "Upload Auditor Export CSV(s)";
      const auditorInput = document.createElement("input");
      auditorInput.type = "file";
      auditorInput.accept = ".csv,.xlsx,.xls";
      auditorInput.multiple = true;
      auditorInput.id = "jira-status-auditor-input";
      auditorInput.hidden = true;
      const auditorInfo = document.createElement("div");
      auditorInfo.className = "excel-info";
      auditorInfo.style.display = "block";
      auditorGroup.appendChild(auditorLabel);
      auditorGroup.appendChild(auditorInput);
      auditorGroup.appendChild(auditorInfo);
      uploadRow.appendChild(auditorGroup);

      const jiraGroup = document.createElement("div");
      jiraGroup.className = "upload-group";
      const jiraLabel = document.createElement("label");
      jiraLabel.className = "upload-btn";
      jiraLabel.setAttribute("for", "jira-status-jira-input");
      jiraLabel.textContent = "Upload JIRA Export CSV";
      const jiraInput = document.createElement("input");
      jiraInput.type = "file";
      jiraInput.accept = ".csv,.xlsx,.xls";
      jiraInput.id = "jira-status-jira-input";
      jiraInput.hidden = true;
      const jiraInfo = document.createElement("div");
      jiraInfo.className = "excel-info";
      jiraGroup.appendChild(jiraLabel);
      jiraGroup.appendChild(jiraInput);
      jiraGroup.appendChild(jiraInfo);
      uploadRow.appendChild(jiraGroup);

      compareSection.appendChild(uploadRow);

      const compareBtn = document.createElement("button");
      compareBtn.className = "action-btn";
      compareBtn.type = "button";
      compareBtn.textContent = "Compare";
      compareBtn.style.marginTop = "8px";
      compareSection.appendChild(compareBtn);

      const compareStatus = document.createElement("div");
      compareStatus.className = "count-badge";
      compareSection.appendChild(compareStatus);

      const tallyWrap = document.createElement("div");
      tallyWrap.style.marginTop = "8px";
      compareSection.appendChild(tallyWrap);

      const compareResultsWrap = document.createElement("div");
      compareResultsWrap.style.marginTop = "8px";
      compareSection.appendChild(compareResultsWrap);

      function refreshAuditorInfo() {
        if (!auditorExportFiles.length) {
          auditorInfo.textContent = "";
          return;
        }
        const totalRows = auditorExportFiles.reduce((sum, f) => sum + f.rows.length, 0);
        auditorInfo.textContent = `${auditorExportFiles.length} file(s) loaded, ${totalRows} row(s) total: ${auditorExportFiles.map((f) => f.name).join(", ")}`;
      }

      auditorInput.addEventListener("change", async () => {
        const files = Array.from(auditorInput.files || []);
        auditorInput.value = "";
        for (const file of files) {
          try {
            const { headers, rows } = await readUploadedTableFile(file);
            const cols = detectCsvColumnsV2(headers);
            if (cols.issueId === -1 || cols.summary === -1) {
              setStatus(compareStatus, `\u26D4 Couldn't find Issue ID/Summary columns in "${file.name}" \u2014 skipped.`, true);
              continue;
            }
            auditorExportFiles.push({ name: file.name, cols, rows });
          } catch (err) {
            setStatus(compareStatus, `Error reading "${file.name}": ${err.message}`, true);
          }
        }
        refreshAuditorInfo();
        if (files.length) setStatus(compareStatus, `Loaded ${auditorExportFiles.length} auditor export file(s) so far.`, false);
      });

      jiraInput.addEventListener("change", async () => {
        const file = jiraInput.files[0];
        if (!file) return;
        try {
          const { headers, rows } = await readUploadedTableFile(file);
          const norm = headers.map((h) => String(h || "").trim().toLowerCase());
          const keyIdx = norm.findIndex((h) => h === "issue key" || h === "key");
          const summaryIdx = norm.findIndex((h) => h === "summary");
          if (keyIdx === -1 || summaryIdx === -1) {
            setStatus(compareStatus, `\u26D4 Couldn't find "Issue key"/"Summary" columns in "${file.name}".`, true);
            return;
          }
          jiraExportData = { headers, cols: { key: keyIdx, summary: summaryIdx }, rows };
          jiraInfo.textContent = `${file.name} (${rows.length} rows)`;
          setStatus(compareStatus, "", false);
        } catch (err) {
          setStatus(compareStatus, "Error reading JIRA export: " + err.message, true);
        }
      });

      compareBtn.addEventListener("click", () => {
        if (!clubbedResult) {
          setStatus(compareStatus, "Club your status files first.", true);
          return;
        }
        if (!auditorExportFiles.length || !jiraExportData) {
          setStatus(compareStatus, "Upload at least one Auditor Export CSV and the JIRA Export CSV first.", true);
          return;
        }

        // Merges Issue ID -> Summary across every uploaded auditor export
        // file. If the same ID appears in more than one file, the last one
        // wins — that's an edge case worth knowing about but not blocking on.
        const auditorSummaryById = {};
        const auditorSourceById = {};
        auditorExportFiles.forEach((f) => {
          f.rows.forEach((row) => {
            const id = String(row[f.cols.issueId] || "").trim();
            if (id) {
              auditorSummaryById[id] = row[f.cols.summary] || "";
              auditorSourceById[id] = f.name;
            }
          });
        });

        const jiraSummaryByKey = {};
        jiraExportData.rows.forEach((row) => {
          const key = String(row[jiraExportData.cols.key] || "").trim();
          if (key) jiraSummaryByKey[key] = row[jiraExportData.cols.summary] || "";
        });

        const SIMILARITY_THRESHOLD = 0.4; // below this, summaries are treated as likely mismatched
        const results = [];
        const tally = {}; // sourceFile -> { total, matched, failed }

        clubbedResult.rows.forEach((r) => {
          const auditorId = String(r.row[clubbedResult.cols.auditorId] || "").trim();
          const jiraId = String(r.row[clubbedResult.cols.jiraId] || "").trim();
          if (!auditorId || !jiraId) return;

          const source = r.sourceFile || "(unknown file)";
          if (!tally[source]) tally[source] = { total: 0, matched: 0, failed: 0 };
          tally[source].total++;

          const auditorSummary = auditorSummaryById[auditorId];
          const jiraSummary = jiraSummaryByKey[jiraId];

          if (auditorSummary === undefined || jiraSummary === undefined) {
            tally[source].failed++;
            results.push({
              auditorId,
              jiraId,
              sourceFile: source,
              auditorSummary:
                auditorSummary === undefined
                  ? `(No Auditor Summary found for ID ${auditorId} in any of the ${auditorExportFiles.length} uploaded Auditor Export file(s) \u2014 check the ID exists in one of them.)`
                  : auditorSummary,
              jiraSummary:
                jiraSummary === undefined
                  ? `(No JIRA Summary found for ${jiraId} in the uploaded JIRA Export.)`
                  : jiraSummary,
              score: null,
              notFound: true,
            });
            return;
          }

          const score = textSimilarity(auditorSummary, jiraSummary);
          if (score < SIMILARITY_THRESHOLD) {
            tally[source].failed++;
            results.push({ auditorId, jiraId, sourceFile: source, auditorSummary, jiraSummary, score, notFound: false });
          } else {
            tally[source].matched++;
          }
        });

        // ---- Tally ----
        tallyWrap.innerHTML = "";
        const tallyHeading = document.createElement("div");
        tallyHeading.className = "errors-heading";
        tallyHeading.textContent = "Comparison Tally";
        tallyWrap.appendChild(tallyHeading);

        let grandTotal = 0;
        let grandMatched = 0;
        let grandFailed = 0;
        Object.entries(tally).forEach(([source, t]) => {
          grandTotal += t.total;
          grandMatched += t.matched;
          grandFailed += t.failed;
          const line = document.createElement("div");
          line.className = "count-badge";
          if (t.failed > 0) line.classList.add("status-error");
          line.textContent = `${source}: ${t.matched}/${t.total} mapped correctly, ${t.failed} failed.`;
          tallyWrap.appendChild(line);
        });
        const totalLine = document.createElement("div");
        totalLine.className = "count-badge";
        totalLine.style.fontWeight = "700";
        if (grandFailed > 0) totalLine.classList.add("status-error");
        totalLine.textContent = `Total: ${grandMatched}/${grandTotal} mapped correctly, ${grandFailed} failed.`;
        tallyWrap.appendChild(totalLine);

        // ---- Detailed mismatch list ----
        compareResultsWrap.innerHTML = "";
        if (!results.length) {
          setStatus(compareStatus, "\u2705 No summary mismatches found.", false);
          return;
        }

        setStatus(
          compareStatus,
          `\u26D4 ${results.length} potential mismatch(es) found (summary similarity below ${SIMILARITY_THRESHOLD}, or ID not found in one of the exports).`,
          true
        );

        results.forEach((r) => {
          const item = document.createElement("div");
          item.className = "field-block";
          item.style.padding = "8px 10px";
          item.style.fontSize = "12px";
          const idLine = document.createElement("div");
          idLine.style.fontWeight = "600";
          idLine.textContent = `Auditor ${r.auditorId} \u2194 ${r.jiraId} (from: ${r.sourceFile})${
            r.notFound ? "" : ` \u2014 similarity ${(r.score * 100).toFixed(0)}%`
          }`;
          item.appendChild(idLine);
          const auditorLine = document.createElement("div");
          auditorLine.textContent = `Auditor Summary: ${r.auditorSummary}`;
          item.appendChild(auditorLine);
          const jiraLine = document.createElement("div");
          jiraLine.textContent = `JIRA Summary: ${r.jiraSummary}`;
          item.appendChild(jiraLine);
          compareResultsWrap.appendChild(item);
        });
      });
    }
  }


  function renderCsvSanityMode() {
    const modeRow = document.createElement("div");
    modeRow.className = "inline-row";

    const modeLabel = document.createElement("label");
    modeLabel.className = "aligned-label-col";
    modeLabel.textContent = "Project:";
    modeLabel.setAttribute("for", "csv-sanity-mode-select");

    const modeSelect = document.createElement("select");
    modeSelect.id = "csv-sanity-mode-select";
    modeSelect.className = "inline-select";
    CSV_SANITY_MODES.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m.key;
      opt.textContent = m.label;
      if (m.key === csvSanityState.modeKey) opt.selected = true;
      modeSelect.appendChild(opt);
    });
    modeSelect.addEventListener("change", () => {
      const wasJira = !!getCsvSanityMode(csvSanityState.modeKey).isJira;
      csvSanityState.modeKey = modeSelect.value;
      const isJiraNow = !!getCsvSanityMode(csvSanityState.modeKey).isJira;
      // The JIRA UI is structurally different (column-mapping controls
      // instead of the fixed axe-Auditor layout), so only force a full
      // rebuild when crossing that boundary — switching between the
      // axe-Auditor sub-modes keeps any already-uploaded CSV/results in place.
      if (wasJira !== isJiraNow) render();
    });

    modeRow.appendChild(modeLabel);
    modeRow.appendChild(modeSelect);
    els.content.appendChild(modeRow);

    if (getCsvSanityMode(csvSanityState.modeKey).isJira) {
      renderJiraSanityUi();
      return;
    }

    const notice = document.createElement("div");
    notice.className = "template-notice";
    notice.textContent =
      "Upload a CSV export and click Analyze to run the full S1\u2013S12 rule set (S5a added for Native) across every row. Desktop Web uses Rule Set A; Native/Native iOS/Native Android all use Rule Set B \u2014 within each, Adobe and Yahoo formatting is checked separately (Summary prefix, Context Platform:/Test Method: labels, Labels/WCAG_/Severity presence). Read-only \u2014 nothing is written back. If your CSV has an \"Issue URL\" (or Ticket/Jira link) column, failed Issue IDs are shown as clickable links to that issue, opening in a new tab. Use Copy Report for the full markdown table + Flagged Issues Summary.";
    els.content.appendChild(notice);

    const fileRow = document.createElement("div");
    fileRow.className = "controls-row";

    const fileGroup = document.createElement("div");
    fileGroup.className = "upload-group";

    const fileLabel = document.createElement("label");
    fileLabel.className = "upload-btn";
    fileLabel.setAttribute("for", "csv-sanity-input");
    fileLabel.textContent = "Choose CSV";

    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.accept = ".csv";
    fileInput.id = "csv-sanity-input";
    fileInput.hidden = true;

    const fileInfo = document.createElement("div");
    fileInfo.className = "excel-info";

    fileGroup.appendChild(fileLabel);
    fileGroup.appendChild(fileInput);
    fileGroup.appendChild(fileInfo);
    fileRow.appendChild(fileGroup);

    const analyzeBtn = document.createElement("button");
    analyzeBtn.className = "action-btn";
    analyzeBtn.type = "button";
    analyzeBtn.textContent = "Analyze";
    fileRow.appendChild(analyzeBtn);

    const copyReportBtn = document.createElement("button");
    copyReportBtn.className = "copy-btn";
    copyReportBtn.type = "button";
    copyReportBtn.textContent = "Copy Report";
    copyReportBtn.style.display = "none";
    fileRow.appendChild(copyReportBtn);

    els.content.appendChild(fileRow);

    const statusMsg = document.createElement("div");
    statusMsg.className = "count-badge";
    els.content.appendChild(statusMsg);

    const resultsWrap = document.createElement("div");
    resultsWrap.style.marginTop = "8px";
    els.content.appendChild(resultsWrap);

    let csvText = null;
    let lastRowResults = null;
    let lastMode = null;

    fileInput.addEventListener("change", async () => {
      const file = fileInput.files[0];
      if (!file) return;
      try {
        csvText = await file.text();
      } catch (err) {
        setStatus(statusMsg, "Couldn't read the file: " + err.message, true);
        return;
      }
      fileInfo.innerHTML = "";
      const name = document.createElement("span");
      name.textContent = file.name;
      fileInfo.appendChild(name);
      resultsWrap.innerHTML = "";
      copyReportBtn.style.display = "none";
      lastRowResults = null;
      setStatus(statusMsg, `Loaded "${file.name}". Click Analyze to run Sanity across all rows.`, false);
    });

    analyzeBtn.addEventListener("click", async () => {
      if (!csvText) {
        setStatus(statusMsg, "Choose a CSV file first.", true);
        return;
      }
      setStatus(statusMsg, "Analyzing\u2026", false);
      resultsWrap.innerHTML = "";
      copyReportBtn.style.display = "none";

      try {
        const parsed = parseCsv(csvText);
        if (!parsed.rows.length) {
          setStatus(statusMsg, "No data rows found in the CSV.", true);
          return;
        }

        const columnMap = detectCsvColumnsV2(parsed.headers);
        if (columnMap.summary === -1 && columnMap.description === -1) {
          setStatus(
            statusMsg,
            '\u26D4 Couldn\'t find a "Summary" or "Description" column in the CSV header. Columns found: ' +
              parsed.headers.join(", "),
            true
          );
          return;
        }

        const mode = getCsvSanityMode(csvSanityState.modeKey);
        const rowResults = [];
        for (let i = 0; i < parsed.rows.length; i++) {
          const row = parsed.rows[i];
          const get = (idx) => (idx !== -1 ? row[idx] || "" : "");
          const fields = {
            issueId: get(columnMap.issueId),
            summary: get(columnMap.summary),
            description: get(columnMap.description),
            impact: get(columnMap.impact),
            checkpoint: get(columnMap.checkpoint),
            successCriteria: get(columnMap.successCriteria),
            hasSuccessCriteriaColumn: columnMap.successCriteria !== -1,
            testUnit: get(columnMap.testUnit),
            url: get(columnMap.url),
            issueUrl: get(columnMap.issueUrl),
            attachments: get(columnMap.attachments),
            method: get(columnMap.method),
          };

          const checks = await runCsvRowChecksV2(mode, fields);
          rowResults.push({
            rowIndex: i + 2, // +1 for the header row, +1 to make it 1-indexed
            issueId: fields.issueId,
            summary: fields.summary,
            method: fields.method,
            issueUrl: fields.issueUrl,
            checks,
          });
        }

        lastRowResults = rowResults;
        lastMode = mode;
        renderCsvResultsV2(resultsWrap, rowResults);
        copyReportBtn.style.display = "";
        const failedRowCount = rowResults.filter((r) => r.checks.some((c) => !c.ok && !c.na)).length;
        setStatus(
          statusMsg,
          `Analyzed ${parsed.rows.length} row(s) as ${mode.label}. ${failedRowCount} row(s) with failed checks.`,
          failedRowCount > 0
        );
      } catch (err) {
        setStatus(statusMsg, "Error analyzing CSV: " + err.message, true);
      }
    });

    copyReportBtn.addEventListener("click", () => {
      if (!lastRowResults || !lastMode) return;
      const markdown = buildCsvReportMarkdown(lastMode, lastRowResults);
      copyToClipboard(markdown, copyReportBtn);
    });
  }
})();