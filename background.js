// Where the tool opens: a SIDE PANEL by default (it stays beside the auditor page and
// never goes behind it), or a separate floating window (Settings -> Where the tool opens).
//
// Floating window: only ONE is ever open. MV3 service workers are stopped after a short
// idle time and forget their variables, so the window is found again by looking at the
// open windows (not by a remembered id).

const WINDOW_WIDTH = 520;
const WINDOW_HEIGHT = 700;
const POPUP_URL = chrome.runtime.getURL("popup.html");

let opening = null; // a click while a window is still being created reuses that same creation

// Copies of the tool that are currently open, reported by each copy over a port
// (see single-instance.js). The OLDEST copy is the one that stays.
const instances = new Map(); // id -> { port, startedAt, windowId }

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "tool-instance") return;
  let myId = null;
  port.onMessage.addListener((m) => {
    if (!m || m.type !== "hello") return;
    myId = m.id;
    const owner = [...instances.entries()]
      .filter(([id, v]) => id !== m.id && v.port)
      .sort((x, y) => x[1].startedAt - y[1].startedAt || (x[0] < y[0] ? -1 : 1))[0];
    if (owner && (owner[1].startedAt < m.startedAt || (owner[1].startedAt === m.startedAt && owner[0] < m.id))) {
      // A copy older than this one is already open: this one is the duplicate.
      try { port.postMessage({ type: "duplicate" }); } catch (e) { /* ignore */ }
      if (owner[1].windowId != null) {
        chrome.windows.update(owner[1].windowId, { focused: true, drawAttention: true }).catch(() => {});
      }
      return;
    }
    // Any NEWER copy that registered first (e.g. after a service-worker restart) is the duplicate.
    for (const [id, v] of [...instances.entries()]) {
      if (id !== m.id && v.startedAt > m.startedAt) {
        try { v.port.postMessage({ type: "duplicate" }); } catch (e) { /* ignore */ }
        instances.delete(id);
      }
    }
    instances.set(m.id, { port, startedAt: m.startedAt, windowId: m.windowId });
  });
  port.onDisconnect.addListener(() => { if (myId && instances.get(myId) && instances.get(myId).port === port) instances.delete(myId); });
});

async function findToolWindow() {
  // 1) a copy that reported in over its port
  for (const v of instances.values()) {
    if (v.port && v.windowId != null) {
      try { return await chrome.windows.get(v.windowId); } catch (e) { /* closed */ }
    }
  }
  // 2) extension contexts (also finds copies that have not reported in yet)
  try {
    if (chrome.runtime.getContexts) {
      const ctxs = await chrome.runtime.getContexts({ documentUrls: [POPUP_URL] });
      for (const c of ctxs) {
        if (c.windowId != null && c.windowId >= 0) {
          try { return await chrome.windows.get(c.windowId); } catch (e) { /* ignore */ }
        }
      }
    }
  } catch (e) { /* older Chrome */ }
  // 3) scan the open windows
  const wins = await chrome.windows.getAll({ populate: true, windowTypes: ["normal", "popup"] });
  return wins.find((w) => (w.tabs || []).some((t) => (t.url || t.pendingUrl || "").split("#")[0] === POPUP_URL)) || null;
}

async function openOrFocus() {
  const existing = await findToolWindow();
  if (existing) {
    await chrome.windows.update(existing.id, { focused: true, drawAttention: true, state: existing.state === "minimized" ? "normal" : existing.state });
    return;
  }
  // A side panel copy already open? Don't open a window on top of it.
  if (instances.size) return;
  await chrome.windows.create({ url: POPUP_URL, type: "popup", width: WINDOW_WIDTH, height: WINDOW_HEIGHT });
}

// Side panel mode: Chrome opens the panel itself when the icon is clicked.
// Window mode (or a Chrome without side panels): the click handler below runs instead.
async function applyMode() {
  try {
    const { openMode } = await chrome.storage.local.get("openMode");
    if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: openMode !== "window" });
    }
  } catch (e) { /* the window fallback still works */ }
}
applyMode();
chrome.runtime.onInstalled.addListener(applyMode);
chrome.runtime.onStartup.addListener(applyMode);
chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes.openMode) applyMode(); });

chrome.action.onClicked.addListener(() => {
  if (!opening) {
    opening = openOrFocus().catch(() => {}).finally(() => { opening = null; });
  }
  return opening;
});
