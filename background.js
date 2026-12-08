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

async function findToolWindow() {
  const wins = await chrome.windows.getAll({ populate: true });
  return wins.find((w) => (w.tabs || []).some((t) => (t.url || t.pendingUrl || "").split("#")[0] === POPUP_URL)) || null;
}

async function openOrFocus() {
  const existing = await findToolWindow();
  if (existing) {
    await chrome.windows.update(existing.id, { focused: true, drawAttention: true, state: existing.state === "minimized" ? "normal" : existing.state });
    return;
  }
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
