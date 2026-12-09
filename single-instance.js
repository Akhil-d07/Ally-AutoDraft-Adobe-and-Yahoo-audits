// Only ONE copy of the tool is ever live (icon click, keyboard shortcut, side panel or window).
// Each copy tells the background it is open ("hello"). The OLDEST copy wins; a newer copy is
// told it is a duplicate, closes itself and the older one is brought to the front.
// If the background service worker restarts, copies reconnect with their original start time,
// so the same copy still wins.
(function () {
  if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.connect) return;
  const ID = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const STARTED = Date.now();
  let port = null;
  let closing = false;

  function showNotice() {
    try {
      document.body.innerHTML = "";
      const box = document.createElement("div");
      box.setAttribute("role", "alert");
      box.style.cssText = "padding:16px;font:14px/1.4 system-ui,sans-serif";
      box.textContent = "A11y Auto Drafter is already open. This copy was closed \u2014 use the one that is already open.";
      document.body.appendChild(box);
    } catch (e) { /* ignore */ }
  }

  async function closeThisCopy() {
    if (closing) return;
    closing = true;
    showNotice();
    try {
      const win = await chrome.windows.getCurrent();
      if (win && win.type === "popup") { chrome.windows.remove(win.id); return; }
      if (chrome.sidePanel && chrome.sidePanel.close && win) { await chrome.sidePanel.close({ windowId: win.id }); return; }
    } catch (e) { /* fall through */ }
    try { window.close(); } catch (e) { /* the notice above stays */ }
  }

  async function hello() {
    if (closing) return;
    let windowId = null;
    try { const w = await chrome.windows.getCurrent(); windowId = w && w.id; } catch (e) { /* ignore */ }
    try {
      port = chrome.runtime.connect({ name: "tool-instance" });
    } catch (e) { return; }
    port.onMessage.addListener((m) => { if (m && m.type === "duplicate") closeThisCopy(); });
    port.onDisconnect.addListener(() => { port = null; if (!closing) setTimeout(hello, 300); });
    port.postMessage({ type: "hello", id: ID, startedAt: STARTED, windowId });
  }
  hello();
  window.__toolInstanceId = ID;
})();
