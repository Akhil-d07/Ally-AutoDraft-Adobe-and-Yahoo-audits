// Grammar check using Chrome's built-in, on-device AI. No API key, and the text
// never leaves the computer. Everything here fails soft: if the browser has no
// built-in AI, or anything goes wrong, the tool simply works as before.
//
// Engines, in order of preference:
//   1. Proofreader API   (made for exactly this job)
//   2. Prompt API        (LanguageModel, asked to fix grammar only)
//
// Exposes window.GrammarCheck = { detect, check, validateCorrection, diffWords }.
(function () {
  "use strict";

  const LANG = ["en"];
  const SYSTEM_PROMPT =
    "You are a proofreader for accessibility bug reports. Fix spelling, grammar and punctuation ONLY. " +
    "Keep the wording, meaning, word order, capitalisation of product, app and UI names, quoted text, " +
    "numbers and URLs exactly as they are. Do not add or remove information. " +
    "Reply with the corrected text only: no quotes around it, no explanation. " +
    "If nothing needs fixing, reply with the text unchanged.";

  // ---- pure helpers (unit-tested) -----------------------------------------

  const wordsOf = (t) => String(t || "").split(/\s+/).filter(Boolean);

  // Things the model must never change: "quoted text", numbers, URLs, and
  // CamelCase / ALL-CAPS tokens such as TalkBack, VoiceOver, NVDA, WCAG.
  function protectedTokens(text) {
    const rx = /"[^"]*"|“[^”]*”|(?<=^|\s)'[^'\n]+'(?=$|[\s.,;:!?])|https?:\/\/\S+|\b\d[\d.,:]*\b|\b[A-Z][a-z]+[A-Z][A-Za-z0-9]*\b|\b[A-Z]{2,}\b/g;
    const found = String(text || "").match(rx) || [];
    glossary.forEach((g) => { if (g && String(text || "").indexOf(g) !== -1) found.push(g); });
    return found;
  }

  // Decides whether a model reply is a safe correction of `original`.
  // Returns { ok, corrected, changed, reason }.
  function validateCorrection(original, reply) {
    const orig = String(original || "").trim();
    let corrected = String(reply == null ? "" : reply).trim();
    // Models sometimes wrap the answer in quotes or add a label.
    corrected = corrected.replace(/^(corrected( text)?|output)\s*:\s*/i, "");
    if (corrected.length > 1 && /^["“].*["”]$/.test(corrected) && !/^["“]/.test(orig)) {
      corrected = corrected.slice(1, -1).trim();
    }
    if (!orig) return { ok: false, corrected: orig, changed: false, reason: "empty input" };
    if (!corrected) return { ok: false, corrected: orig, changed: false, reason: "empty reply" };
    if (corrected === orig) return { ok: true, corrected: orig, changed: false, reason: "" };
    if (/\n/.test(corrected) && !/\n/.test(orig)) {
      return { ok: false, corrected: orig, changed: false, reason: "reply had extra lines" };
    }
    const ow = wordsOf(orig).length;
    const cw = wordsOf(corrected).length;
    if (cw < ow * 0.75 || cw > ow * 1.25 + 1) {
      return { ok: false, corrected: orig, changed: false, reason: "reply changed the length too much" };
    }
    // Every protected token in the original must survive unchanged.
    const remaining = protectedTokens(corrected).slice();
    for (const tok of protectedTokens(orig)) {
      const i = remaining.indexOf(tok);
      if (i === -1) return { ok: false, corrected: orig, changed: false, reason: `changed protected text (${tok})` };
      remaining.splice(i, 1);
    }
    // Most words must be shared, otherwise it was rewritten rather than corrected.
    const norm = (w) => w.toLowerCase().replace(/^[^\w]+|[^\w]+$/g, "");
    const A = wordsOf(orig).map(norm);
    const B = new Set(wordsOf(corrected).map(norm));
    const shared = A.filter((w) => B.has(w)).length;
    if (A.length >= 4 && shared / A.length < 0.6) {
      return { ok: false, corrected: orig, changed: false, reason: "reply looks rewritten, not corrected" };
    }
    return { ok: true, corrected, changed: true, reason: "" };
  }

  // Word-level diff: [{ t: "text", k: "same" | "del" | "add" }]
  function diffWords(a, b) {
    const x = wordsOf(a);
    const y = wordsOf(b);
    const dp = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
    for (let i = x.length - 1; i >= 0; i--) {
      for (let j = y.length - 1; j >= 0; j--) {
        dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    const out = [];
    let i = 0, j = 0;
    while (i < x.length && j < y.length) {
      if (x[i] === y[j]) { out.push({ t: x[i], k: "same" }); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: x[i++], k: "del" });
      else out.push({ t: y[j++], k: "add" });
    }
    while (i < x.length) out.push({ t: x[i++], k: "del" });
    while (j < y.length) out.push({ t: y[j++], k: "add" });
    return out;
  }

  // ---- Steps / Expected results / Actual results -------------------------------
  //
  // The prose lines of those three Details sections, one item per line, so each
  // can be corrected and applied on its own. Element bullets ("- Search button")
  // are names, not sentences, so they are skipped, as are very short lines.
  const SECTION_HEADERS = [
    "description", "environment", "context", "steps to reproduce", "expected results", "actual results",
    "affected user population", "applicable wcag success criterion", "code snippet",
    "remediation recommendation", "resource link", "reference link", "references", "screen name", "labels",
  ];
  const CHECKED_SECTIONS = { "steps to reproduce": "Step", "expected results": "Expected results", "actual results": "Actual results" };
  const MAX_DETAIL_LINES = 40;

  function headerName(line) {
    const t = String(line || "").trim();
    if (!t.endsWith(":")) return null;
    const name = t.slice(0, -1).trim().toLowerCase();
    return SECTION_HEADERS.indexOf(name) !== -1 ? name : null;
  }

  // -> [{ key, section, label, original, prefix, suffix, rawLine, lineIndex }]
  function extractDetailLines(details) {
    const lines = String(details || "").split("\n");
    const items = [];
    const perSection = {};
    let current = null;
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const hdr = headerName(raw);
      if (hdr) { current = hdr; continue; }
      if (!current || !CHECKED_SECTIONS[current]) continue;
      if (!raw.trim() || /^\s*-\s/.test(raw)) continue; // blank line or element bullet
      let prefix = "";
      let body = raw;
      if (current === "steps to reproduce") {
        const m = raw.match(/^(\s*[A-Za-z0-9]*\s*\.\s*)(.*)$/);
        if (m) { prefix = m[1]; body = m[2]; }
      }
      const suffix = (body.match(/\s*$/) || [""])[0];
      const text = body.slice(0, body.length - suffix.length);
      if (wordsOf(text).length < 3) continue;
      perSection[current] = (perSection[current] || 0) + 1;
      const n = perSection[current];
      let label = CHECKED_SECTIONS[current];
      if (current === "steps to reproduce") {
        const marker = prefix.replace(/[\s.]/g, "");
        label = "Step " + (marker || n);
      } else if (n > 1) {
        label += " (line " + n + ")";
      }
      items.push({ key: current + ":" + i, section: current, label, original: text, prefix, suffix, rawLine: raw, lineIndex: i });
      if (items.length >= MAX_DETAIL_LINES) break;
    }
    // A results section with several lines labels its first one "(line 1)" too, for consistency.
    items.forEach((it) => {
      if (it.section !== "steps to reproduce" && perSection[it.section] > 1 && !/\(line/.test(it.label)) it.label += " (line 1)";
    });
    return items;
  }

  // Returns the new Details text with `item`'s line replaced by `corrected`,
  // or null when that line is no longer there (Details changed since the check).
  function applyDetailCorrection(details, item, corrected) {
    const lines = String(details || "").split("\n");
    let idx = lines[item.lineIndex] === item.rawLine ? item.lineIndex : -1;
    if (idx === -1) {
      // The line may have moved (an earlier fix or edit): find it inside the same section.
      const same = extractDetailLines(details).filter((x) => x.section === item.section && x.rawLine === item.rawLine);
      if (same.length) idx = same[0].lineIndex;
    }
    if (idx === -1) return null;
    lines[idx] = item.prefix + corrected + item.suffix;
    return lines.join("\n");
  }


  // ---- Offline rule-based checker (always available, no AI, no download) --------
  //
  // Fixes the mistakes that really show up in bug reports. Conservative on purpose:
  // quoted text, URLs, numbers, product names and anything in the user's glossary
  // are never touched.
  let glossary = [];
  function setGlossary(list) {
    glossary = (Array.isArray(list) ? list : []).map((w) => String(w).trim()).filter(Boolean);
  }
  const glossaryHas = (w) => glossary.some((g) => g.toLowerCase() === String(w).toLowerCase());

  const MISSPELLINGS = {
    teh: "the", recieve: "receive", recieved: "received", recieves: "receives", seperate: "separate",
    occured: "occurred", occurs: "occurs", accesible: "accessible", accessable: "accessible",
    acessible: "accessible", annouce: "announce", annouces: "announces", announcment: "announcement",
    anounced: "announced", anounces: "announces", dosent: "doesn't", doesnt: "doesn't", dont: "don't",
    cant: "can't", wont: "won't", isnt: "isn't", arent: "aren't", wasnt: "wasn't", didnt: "didn't",
    couldnt: "couldn't", shouldnt: "shouldn't", wouldnt: "wouldn't", hasnt: "hasn't", havent: "haven't",
    thier: "their", wich: "which", whcih: "which", becuase: "because", beacuse: "because",
    focussed: "focused", focusses: "focuses", scrren: "screen", screeen: "screen", sceen: "screen",
    buton: "button", buttom: "button", bottun: "button", lable: "label", lables: "labels",
    heading: "heading", hading: "heading", navigaton: "navigation", navigtion: "navigation",
    informaton: "information", informtion: "information", availabe: "available", avaiable: "available",
    properly: "properly", propery: "property", progam: "program", fucntion: "function", funtion: "function",
    functionalty: "functionality", functinality: "functionality", conetnt: "content", contnet: "content",
    corrrectly: "correctly", correclty: "correctly", correctely: "correctly", currenty: "currently",
    sucessfully: "successfully", succesfully: "successfully", succesful: "successful", successfull: "successful",
    alternativ: "alternative", alterative: "alternative", discription: "description", descripton: "description",
    exisiting: "existing", existig: "existing", visibile: "visible", visble: "visible", viewpot: "viewport",
    keybord: "keyboard", keyborad: "keyboard", kyeboard: "keyboard", mesage: "message", messsage: "message",
    anouncement: "announcement", anounce: "announce", enviroment: "environment", enviornment: "environment",
    dialouge: "dialogue", paramter: "parameter", atribute: "attribute", attirbute: "attribute",
    sholud: "should", shoud: "should", woudl: "would", coudl: "could", adn: "and", ot: "to",
    tehn: "then", thsi: "this", thta: "that", taht: "that", wiht: "with", whihc: "which",
    abve: "above", abov: "above", mentoned: "mentioned", mentiond: "mentioned", mentionned: "mentioned",
    provid: "provide", provied: "provided", consitent: "consistent", inconsistant: "inconsistent",
    reponsive: "responsive", responsie: "responsive", recomendation: "recommendation", recomendations: "recommendations",
    remidiation: "remediation", remediaton: "remediation", sucess: "success", sucessful: "successful",
    seperately: "separately", definately: "definitely", untill: "until", writting: "writing",
    begining: "beginning", beggining: "beginning", occassionally: "occasionally", neccessary: "necessary",
    necesary: "necessary", wierd: "weird", acheive: "achieve", beleive: "believe", reciever: "receiver",
  };
  delete MISSPELLINGS.heading; delete MISSPELLINGS.properly; delete MISSPELLINGS.occurs;

  // Verbs that are written with a third-person "s" after "does not" / "do not" etc.
  const BASE_AFTER_NEG = {
    announces: "announce", reads: "read", focuses: "focus", receives: "receive", moves: "move",
    exposes: "expose", provides: "provide", conveys: "convey", has: "have", gets: "get", shows: "show",
    displays: "display", opens: "open", closes: "close", contains: "contain", includes: "include",
    indicates: "indicate", identifies: "identify", works: "work", exists: "exist", appears: "appear",
    allows: "allow", reflects: "reflect", matches: "match", maintains: "maintain", moves: "move",
    traps: "trap", skips: "skip", lands: "land", goes: "go", stays: "stay", changes: "change",
    updates: "update", takes: "take", makes: "make", finds: "find", uses: "use", sets: "set",
  };
  const BASE_NEG_AUX = "(?:does not|doesn't|do not|don't|did not|didn't|cannot|can not|can't|will not|won't|should not|shouldn't|must not|would not|wouldn't)";
  const PAST_AFTER_NEG = {
    announced: "announce", read: "read", focused: "focus", received: "receive", moved: "move", exposed: "expose",
    provided: "provide", conveyed: "convey", got: "get", shown: "show", showed: "show", displayed: "display",
    opened: "open", closed: "close", contained: "contain", included: "include", indicated: "indicate",
    identified: "identify", worked: "work", appeared: "appear", allowed: "allow", reflected: "reflect",
  };
  const AFTER_BE_BASE = { announce: "announced", read: "read", focus: "focused", expose: "exposed", provide: "provided", convey: "conveyed", display: "displayed", associate: "associated", programmatically: null };

  // Splits text into [protected, plain, protected, plain ...] so rules only touch plain parts.
  function splitProtected(text) {
    const rx = /"[^"]*"|“[^”]*”|(?<=^|\s)'[^'\n]+'(?=$|[\s.,;:!?])|https?:\/\/\S+|\b[\w.-]+@[\w.-]+\.\w+\b|\b\w+(?:\.\w+){1,}\/\S*|`[^`]*`/g;
    const parts = [];
    let last = 0;
    let m;
    while ((m = rx.exec(text))) {
      if (m.index > last) parts.push({ t: text.slice(last, m.index), keep: false });
      parts.push({ t: m[0], keep: true });
      last = m.index + m[0].length;
    }
    if (last < text.length) parts.push({ t: text.slice(last), keep: false });
    return parts;
  }

  function matchCase(from, to) {
    if (from === from.toUpperCase() && from.length > 1) return to.toUpperCase();
    if (from[0] === from[0].toUpperCase()) return to[0].toUpperCase() + to.slice(1);
    return to;
  }

  function fixPlain(seg, opts) {
    let s = seg;
    // repeated words: "the the" -> "the"
    s = s.replace(/\b([A-Za-z]+)(\s+)\1\b/gi, (m, w) => (/^(had|that|is)$/i.test(w) || glossaryHas(w) ? m : w));
    // known misspellings
    s = s.replace(/\b([A-Za-z]+)\b/g, (m, w) => {
      if (glossaryHas(w)) return m;
      if (/^[A-Z]{2,}$/.test(w) || /[a-z][A-Z]/.test(w)) return m; // acronyms, CamelCase names
      const fix = MISSPELLINGS[w.toLowerCase()];
      return fix ? matchCase(w, fix) : m;
    });
    // "does not announces" -> "does not announce"
    s = s.replace(new RegExp("\\b(" + BASE_NEG_AUX + ")\\s+([A-Za-z]+)\\b", "gi"), (m, aux, v) => {
      const lv = v.toLowerCase();
      if (BASE_AFTER_NEG[lv]) return aux + " " + matchCase(v, BASE_AFTER_NEG[lv]);
      if (/^(does|do|did)/i.test(aux) && PAST_AFTER_NEG[lv] && lv !== "read" && lv !== "got") return aux + " " + matchCase(v, PAST_AFTER_NEG[lv]);
      return m;
    });
    // "is not announce" -> "is not announced"
    s = s.replace(/\b(is|are|was|were|be|been|being)(\s+not)?\s+([A-Za-z]+)\b/gi, (m, be, neg, v) => {
      const lv = v.toLowerCase();
      const fix = AFTER_BE_BASE[lv];
      if (fix && fix !== lv && !glossaryHas(v)) return be + (neg || "") + " " + matchCase(v, fix);
      return m;
    });
    // a / an
    s = s.replace(/\b(a|an)(\s+)([A-Za-z][A-Za-z-]*)/gi, (m, art, sp, next) => {
      if (glossaryHas(next) || /^[A-Z]{2,}\b/.test(next)) return m; // acronyms: "an NVDA", "a URL"
      const lw = next.toLowerCase();
      const vowelSound = /^(?:[aeiou]|hour|honest|honor|heir)/.test(lw) && !/^(?:uni(?!n)|use|usa|user|usual|eu|one|once|ubiq)/.test(lw);
      const want = vowelSound ? "an" : "a";
      return art.toLowerCase() === want ? m : matchCase(art, want) + sp + next;
    });
    // spacing around punctuation
    s = s.replace(/[ \t]{2,}/g, " ");
    s = s.replace(/,(?=[A-Za-z])/g, ", ");
    s = s.replace(/[ \t]+([,.;:!?])(?=\s|$)/g, "$1");
    s = s.replace(/([a-z]{2,})\.(?=[A-Z][a-z])/g, "$1. ");
    s = s.replace(/\.{2,}(?!\.)/g, (m) => (m.length === 2 ? "." : m));
    // lone lowercase "i"
    s = s.replace(/\bi\b(?=\s|'|$)/g, "I");
    // sentence starts: capitalise after ". " (not after "e.g." style abbreviations)
    s = s.replace(/([a-z]{3,}[.!?]\s+)([a-z])/g, (m, a, b) => a + b.toUpperCase());
    return s;
  }

  // Corrects one line of text with the rules above. Quoted text, URLs etc. are kept as they are.
  function ruleCorrect(text, opts) {
    const orig = String(text || "");
    let out = splitProtected(orig).map((p) => (p.keep ? p.t : fixPlain(p.t, opts))).join("");
    // first letter of the line
    if (!(opts && opts.keepFirst)) out = out.replace(/^(\s*)([a-z])/, (m, sp, c) => sp + c.toUpperCase());
    // trailing spaces
    out = out.replace(/[ \t]+$/g, "");
    return out;
  }

  // texts: [string]. Same result shape as check().
  function checkRules(texts) {
    return texts.map((t) => ({ original: t, ...validateCorrection(t, ruleCorrect(t)), engine: "rules" }));
  }

  // Runs the rules, then (when Chrome's AI is ready) lets the AI refine the rule-corrected text.
  // Lets the AI refine results that the rules already produced (`base`, from checkRules).
  // Falls back to the rule result for any line the AI changed unsafely.
  async function refine(base, texts, { engine, onProgress } = {}) {
    const refined = await check(base.map((r, i) => (r.ok ? r.corrected : texts[i])), { engine, onProgress });
    return texts.map((t, i) => {
      const ai = refined[i];
      if (ai && ai.ok) {
        const v = validateCorrection(t, ai.corrected);
        if (v.ok) return { original: t, ...v, engine: "ai" };
      }
      return base[i];
    });
  }

  async function checkAll(texts, { engine, onProgress } = {}) {
    const base = checkRules(texts);
    if (!engine) return base;
    return refine(base, texts, { engine, onProgress });
  }

  // Why the AI isn't available, in plain words, plus how to switch it on.
  async function diagnose() {
    const info = { proofreader: "missing", languageModel: "missing", detail: [] };
    try {
      if (typeof self.Proofreader !== "undefined") {
        info.proofreader = await self.Proofreader.availability({ expectedInputLanguages: LANG });
      }
    } catch (e) { info.proofreader = "error: " + (e && e.message || e); }
    try {
      if (typeof self.LanguageModel !== "undefined") {
        info.languageModel = await self.LanguageModel.availability(promptOpts());
      }
    } catch (e) { info.languageModel = "error: " + (e && e.message || e); }
    return info;
  }

  // ---- engine access -------------------------------------------------------

  const promptOpts = () => ({ expectedInputs: [{ type: "text", languages: LANG }], expectedOutputs: [{ type: "text", languages: LANG }] });

  // -> { engine: "proofreader" | "prompt" | null, state: "unsupported" | "downloadable" | "downloading" | "available" }
  async function detect() {
    try {
      if (typeof self.Proofreader !== "undefined" && self.Proofreader.availability) {
        const s = await self.Proofreader.availability({ expectedInputLanguages: LANG });
        if (s && s !== "unavailable") return { engine: "proofreader", state: s };
      }
    } catch (e) { /* try the next engine */ }
    try {
      if (typeof self.LanguageModel !== "undefined" && self.LanguageModel.availability) {
        const s = await self.LanguageModel.availability(promptOpts());
        if (s && s !== "unavailable") return { engine: "prompt", state: s };
      }
    } catch (e) { /* unsupported */ }
    return { engine: null, state: "unsupported" };
  }

  function monitorFor(onProgress) {
    return (m) => m.addEventListener("downloadprogress", (e) => { if (onProgress) onProgress(e.loaded); });
  }

  // texts: [string]. Returns [{ original, corrected, changed, ok, reason }] in the same order.
  // Throws on engine failure (the caller shows it and carries on).
  async function check(texts, { engine, onProgress } = {}) {
    const det = engine ? { engine } : await detect();
    if (!det.engine) throw new Error("not supported in this Chrome");
    const results = [];
    if (det.engine === "proofreader") {
      const pr = await self.Proofreader.create({ expectedInputLanguages: LANG, monitor: monitorFor(onProgress) });
      try {
        for (const text of texts) {
          const r = await pr.proofread(text);
          results.push({ original: text, ...validateCorrection(text, r && r.correctedInput) });
        }
      } finally { if (pr.destroy) pr.destroy(); }
      return results;
    }
    const base = { ...promptOpts(), initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }], monitor: monitorFor(onProgress) };
    let session;
    try { session = await self.LanguageModel.create({ ...base, temperature: 0, topK: 1 }); }
    catch (e) { session = await self.LanguageModel.create(base); }
    try {
      for (const text of texts) {
        const clone = session.clone ? await session.clone() : session;
        const reply = await clone.prompt(text);
        if (clone !== session && clone.destroy) clone.destroy();
        results.push({ original: text, ...validateCorrection(text, reply) });
      }
    } finally { if (session.destroy) session.destroy(); }
    return results;
  }

  window.GrammarCheck = { detect, check, checkRules, checkAll, refine, diagnose, setGlossary, ruleCorrect, validateCorrection, diffWords, protectedTokens, extractDetailLines, applyDetailCorrection };
})();
