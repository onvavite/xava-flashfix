// FlashFix — core logic (browser + Node).
// OpenAI-compatible chat completions, priced from the real Xava catalog.
// Prices verified 2026-12-03 from GET https://xavainf.com/v1/models (317 models).
// Units are USD per 1M tokens.

export const BUDGET_USD = 10;

export const MODELS = {
  "meta/llama-3.2-1b-instruct": {
    label: "Xava · Llama 3.2 1B (cheapest in catalog)",
    input: 0.027, output: 0.201,
  },
  "openai/gpt-5-nano": {
    label: "Xava · GPT-5 Nano",
    input: 0.05, output: 0.4,
  },
  "qwen/qwen3-30b-a3b-fp8": {
    label: "Xava · Qwen3 30B A3B",
    input: 0.0509, output: 0.335,
  },
};

export const DEFAULT_MODEL = "meta/llama-3.2-1b-instruct";
export const DEFAULT_BASE_URL = "https://xavainf.com/v1";

export const PROMPTS = {
  fix: "Fix the grammar, spelling and punctuation of the text below. Return only the corrected text, nothing else.",
  shorten: "Rewrite the text below in about half the length, keeping every key fact. Return only the shortened text, nothing else.",
  translate:
    "Detect whether the text below is French or English, then translate it to the other language. Return only the translation, nothing else.",
};

/** Cost of one call from real API usage. Never estimated: usage comes from the response.
 *  A missing usage block is a hard error — silently pricing a call at $0 would
 *  under-report spend and defeat the budget guard. */
export function callCost(modelId, usage) {
  const m = MODELS[modelId];
  if (!m) throw new Error(`Unknown model for pricing: ${modelId}`);
  if (
    !usage ||
    typeof usage.prompt_tokens !== "number" ||
    typeof usage.completion_tokens !== "number"
  ) {
    throw new Error("Missing usage in API reply — cannot price this call");
  }
  const promptTokens = usage.prompt_tokens;
  const completionTokens = usage.completion_tokens;
  if (promptTokens < 0 || completionTokens < 0) throw new Error("Negative token count");
  return (promptTokens * m.input + completionTokens * m.output) / 1_000_000;
}

/** Upper bound on output tokens per call — makes the worst-case cost computable pre-call. */
export const MAX_OUTPUT_TOKENS = 800;

/** Rough input-token estimate (chars / 4). Guard-only heuristic, never used for billing. */
export function estimateTokens(text) {
  return Math.ceil(String(text).length / 4);
}

/** Worst-case cost of a call, known BEFORE spending anything (bounded output). */
export function worstCaseCost(modelId, mode, text) {
  const system = PROMPTS[mode] ?? "";
  const promptTokens = estimateTokens(system) + estimateTokens(text) + 16;
  return callCost(modelId, { prompt_tokens: promptTokens, completion_tokens: MAX_OUTPUT_TOKENS });
}

/** Resolve a persisted model id; fall back to the default when unknown or stale. */
export function resolveModel(id) {
  return MODELS[id] ? id : DEFAULT_MODEL;
}

/** Read a persisted number; corrupt values (NaN, Infinity) heal to the fallback. */
export function readNumber(raw, fallback = 0) {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** How many calls of this size fit in the remaining budget. */
export function callsLeft(spentUsd, costPerCall) {
  if (costPerCall <= 0) return Infinity;
  return Math.max(0, Math.floor((BUDGET_USD - spentUsd) / costPerCall));
}

/** Budget guard: refuse a call that would push spend over the $10 cap. */
export function wouldExceedBudget(spentUsd, nextCost) {
  return spentUsd + nextCost > BUDGET_USD;
}

export function buildRequest(modelId, mode, text) {
  if (!PROMPTS[mode]) throw new Error(`Unknown mode: ${mode}`);
  if (!text || !text.trim()) throw new Error("Empty text");
  return {
    model: modelId,
    messages: [
      { role: "system", content: PROMPTS[mode] },
      { role: "user", content: text },
    ],
    max_tokens: MAX_OUTPUT_TOKENS,
  };
}

export function parseReply(data) {
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Empty or malformed reply from API");
  }
  return content.trim();
}

export function formatUsd(n) {
  return "$" + n.toFixed(6);
}

// ---- Demo mode (no key needed) ----
// Simulated replies, priced with the REAL catalog via callCost + demoUsage.
// A demo reply is never presented as a model reply: the UI badges it DEMO.

export const EXAMPLES = [
  {
    id: "messy-email",
    mode: "fix",
    label: "Messy email",
    input:
      "I recieved the package yesterday and it was completly broken. The screen has a crack in the corner and two of the buttons dosnt work anymore. I would like too know how too return it for a full refund.",
    output:
      "I received the package yesterday and it was completely broken. The screen has a crack in the corner and two of the buttons do not work anymore. I would like to know how to return it for a full refund.",
  },
  {
    id: "long-paragraph",
    mode: "shorten",
    label: "Long paragraph",
    input:
      "Ten dollars does not sound like much money for artificial intelligence, but when each call costs only a fraction of a cent, that small amount stretches much further than most people expect. A short fix, a quick rewrite, or a translation from one language to another uses only a few hundred tokens, and the cheapest model in the catalog charges almost nothing for those tokens. That means the same ten dollars can pay for hundreds of thousands of ordinary edits, which is enough to fix every email, note, and message a person writes for a very long time, all while a live meter shows the real price of every single call.",
    output:
      "Ten dollars of inference is far more usable than expected: a fix, rewrite, or translation costs a fraction of a cent, so the same ten dollars covers hundreds of thousands of ordinary edits. The app shows each call's real cost on a live meter, and the budget is a hard cap.",
  },
  {
    id: "french-note",
    mode: "translate",
    label: "French note",
    input:
      "Bonjour, je m'appelle Marie et je viens de Lyon, j'aime les longues promenades en montagne quand il fait beau",
    output:
      "Hello, my name is Marie and I come from Lyon. I love long walks in the mountains when the weather is nice.",
  },
];

const DEMO_WORDS = {
  // EN -> FR (demo dictionary, common words only)
  the: "le", cat: "chat", dog: "chien", and: "et", a: "un", an: "un",
  house: "maison", book: "livre", hello: "bonjour", thank: "merci",
  you: "tu", love: "aime", i: "je", am: "suis", is: "est", are: "êtes",
  // FR -> EN
  bonjour: "hello", chat: "cat", chien: "dog", et: "and", un: "a",
  une: "a", maison: "house", livre: "book", merci: "thank you",
  je: "I", tu: "you", il: "he", elle: "she", nous: "we", vous: "you",
  suis: "am", es: "are", est: "is", sommes: "are", "êtes": "are",
  sont: "are", aime: "love", oui: "yes", non: "no", le: "the", la: "the",
};

function demoFixGeneric(text) {
  let s = String(text).replace(/\s+/g, " ").trim();
  if (!s) return "";
  s = s.charAt(0).toUpperCase() + s.slice(1);
  if (!/[.!?]$/.test(s)) s += ".";
  return s;
}

function demoShortenGeneric(text) {
  const sentences = String(text).split(/(?<=[.!?])\s+/).filter((s) => s.trim());
  if (sentences.length <= 1) return String(text).trim();
  const keep = Math.max(1, Math.ceil(sentences.length / 2));
  return sentences.slice(0, keep).join(" ");
}

function demoTranslateGeneric(text) {
  const words = String(text).split(/(\s+)/);
  let matched = false;
  const out = words.map((w) => {
    const key = w.toLowerCase();
    const rep = DEMO_WORDS[key];
    if (rep === undefined) return w;
    matched = true;
    if (/^[A-ZÀ-Þ]/.test(w)) return rep.charAt(0).toUpperCase() + rep.slice(1);
    return rep;
  });
  return matched ? out.join("") : String(text);
}

/** Deterministic simulated reply for demo mode. Exact example inputs return
 *  hand-written outputs; anything else gets a simple rule-based transform. */
export function demoReply(mode, text) {
  if (!PROMPTS[mode]) throw new Error(`Unknown mode: ${mode}`);
  const canned = EXAMPLES.find((e) => e.mode === mode && e.input === text);
  if (canned) return canned.output;
  if (mode === "fix") return demoFixGeneric(text);
  if (mode === "shorten") return demoShortenGeneric(text);
  return demoTranslateGeneric(text);
}

/** Simulated usage for a demo call, priced by callCost with real catalog
 *  prices. Prompt estimate mirrors worstCaseCost (system + text + 16). */
export function demoUsage(mode, text) {
  return {
    prompt_tokens: estimateTokens(PROMPTS[mode]) + estimateTokens(text) + 16,
    completion_tokens: estimateTokens(demoReply(mode, text)),
  };
}

/** Pre-seeded demo ledger rows (DESIGN.md §6.3, exact token counts).
 *  Costs are computed with the real catalog via callCost:
 *  312/298 -> $0.000068, 480/96 -> $0.000032, 210/214 -> $0.000049,
 *  total $0.000149, remaining $9.999851. Display-only seed. */
export const DEMO_SEED_ROWS = [
  { action: "fix", model: DEFAULT_MODEL, prompt_tokens: 312, completion_tokens: 298, time: "09:41" },
  { action: "shorten", model: DEFAULT_MODEL, prompt_tokens: 480, completion_tokens: 96, time: "09:40" },
  { action: "translate", model: DEFAULT_MODEL, prompt_tokens: 210, completion_tokens: 214, time: "09:39" },
];

export function demoSeedTotal() {
  return DEMO_SEED_ROWS.reduce(
    (sum, r) => sum + callCost(r.model, { prompt_tokens: r.prompt_tokens, completion_tokens: r.completion_tokens }),
    0
  );
}

// ---- Browser UI (skipped under Node) ----
const isBrowser = typeof document !== "undefined";

if (isBrowser) {
  const $ = (id) => document.getElementById(id);
  const store = {
    get spent() { return readNumber(localStorage.getItem("ff.spent"), 0); },
    set spent(v) { localStorage.setItem("ff.spent", String(v)); },
    get calls() { return Math.trunc(readNumber(localStorage.getItem("ff.calls"), 0)); },
    set calls(v) { localStorage.setItem("ff.calls", String(v)); },
    get demo() { return localStorage.getItem("ff.demo") !== "0"; },
    set demo(v) { localStorage.setItem("ff.demo", v ? "1" : "0"); },
    get seeded() { return localStorage.getItem("ff.seeded") === "1"; },
    set seeded(v) { localStorage.setItem("ff.seeded", v ? "1" : "0"); },
  };

  const modelSel = $("model");
  for (const [id, m] of Object.entries(MODELS)) {
    const o = document.createElement("option");
    o.value = id; o.textContent = `${m.label} — $${m.input}/$${m.output} per 1M`;
    modelSel.appendChild(o);
  }
  modelSel.value = resolveModel(localStorage.getItem("ff.model"));
  $("baseUrl").value = localStorage.getItem("ff.base") || DEFAULT_BASE_URL;
  $("apiKey").value = localStorage.getItem("ff.key") || "";
  modelSel.addEventListener("change", () => localStorage.setItem("ff.model", modelSel.value));
  $("baseUrl").addEventListener("change", (e) => localStorage.setItem("ff.base", e.target.value.trim()));
  $("apiKey").addEventListener("change", (e) => {
    const key = e.target.value.trim();
    localStorage.setItem("ff.key", key);
    if (key) { store.demo = false; } // a key disables demo automatically
    syncDemoToggle();
    syncNoKeyBanner();
  });

  // ---- Theme (manual toggle + system default) ----
  const themeBtn = $("themeToggle");
  const applyTheme = (t) => {
    document.documentElement.dataset.theme = t;
    localStorage.setItem("ff.theme", t);
    themeBtn.setAttribute("aria-label", t === "dark" ? "Switch to light mode" : "Switch to dark mode");
    themeBtn.querySelector(".icon-sun").hidden = t !== "dark";
    themeBtn.querySelector(".icon-moon").hidden = t === "dark";
  };
  applyTheme(
    localStorage.getItem("ff.theme") ||
      (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
  );
  themeBtn.addEventListener("click", () =>
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));

  // ---- Demo toggle ----
  const demoBtn = $("demoToggle");
  function demoMode() { return store.demo; }
  function syncDemoToggle() {
    demoBtn.setAttribute("aria-pressed", String(demoMode()));
    demoBtn.classList.toggle("active", demoMode());
    document.body.classList.toggle("demo-on", demoMode());
    $("demoBadge").hidden = !demoMode();
  }
  demoBtn.addEventListener("click", () => { store.demo = !demoMode(); syncDemoToggle(); });
  syncDemoToggle();

  // ---- No-key banner ----
  function syncNoKeyBanner() {
    $("noKeyBanner").hidden = Boolean($("apiKey").value.trim());
  }
  syncNoKeyBanner();

  // ---- Ledger (table) ----
  const logBody = $("log");
  function logRowHTML(n, action, model, usage, cost, demo) {
    const shortModel = model.replace("meta/", "").replace("openai/", "").replace("qwen/", "");
    return `<td>${n}</td><td>${action}${demo ? ' <span class="demo-tag">DEMO</span>' : ""}</td>` +
      `<td title="${model}">${shortModel}</td><td>${usage.prompt_tokens}</td>` +
      `<td>${usage.completion_tokens}</td><td>${formatUsd(cost)}</td>` +
      `<td>${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</td>`;
  }
  function addLogRow(action, model, usage, cost, demo, timeLabel) {
    const n = logBody.rows.length + 1;
    const tr = document.createElement("tr");
    tr.innerHTML = logRowHTML(n, action, model, usage, cost, demo);
    if (timeLabel) tr.lastElementChild.textContent = timeLabel;
    tr.classList.add("row-flash");
    logBody.prepend(tr);
    // Renumber (newest first, # counts down the list).
    [...logBody.rows].forEach((row, i) => { row.cells[0].textContent = String(logBody.rows.length - i); });
    $("logEmpty").hidden = true;
    renderTotal();
  }
  function renderTotal() {
    $("logTotal").textContent =
      `Total spent ${formatUsd(store.spent)} · ${store.calls} call${store.calls === 1 ? "" : "s"} · ${formatUsd(Math.max(0, BUDGET_USD - store.spent))} remaining in $10`;
  }
  function seedLedger() {
    if (store.seeded) return;
    store.spent = demoSeedTotal();
    store.calls = DEMO_SEED_ROWS.length;
    store.seeded = true;
    // Seed rows are display-only history: DEMO_SEED_ROWS is newest-first
    // (Fix 09:41 on top), appended in source order.
    for (const r of DEMO_SEED_ROWS) {
      const usage = { prompt_tokens: r.prompt_tokens, completion_tokens: r.completion_tokens };
      const cost = callCost(r.model, usage);
      const tr = document.createElement("tr");
      tr.dataset.seed = "1";
      tr.innerHTML = logRowHTML(0, r.action, r.model, usage, cost, true);
      tr.lastElementChild.textContent = r.time;
      logBody.appendChild(tr);
    }
    [...logBody.rows].forEach((row, i) => { row.cells[0].textContent = String(logBody.rows.length - i); });
    $("logEmpty").hidden = true;
  }
  $("clearDemo").addEventListener("click", () => {
    let refunded = 0; let removed = 0;
    [...logBody.querySelectorAll("tr[data-seed]")].forEach((tr) => {
      refunded += Number(tr.cells[5].textContent.replace("$", "")) || 0;
      tr.remove(); removed++;
    });
    if (removed) {
      store.spent = Math.max(0, store.spent - refunded);
      store.calls = Math.max(0, store.calls - removed);
      store.seeded = false;
      render(); renderTotal();
      if (!logBody.rows.length) $("logEmpty").hidden = false;
    }
  });

  // ---- Meter ----
  function render() {
    const spent = store.spent;
    $("spent").textContent = formatUsd(spent);
    $("calls").textContent = String(store.calls);
    $("left").textContent = formatUsd(Math.max(0, BUDGET_USD - spent));
    const bar = $("bar");
    bar.style.width = Math.min(100, (spent / BUDGET_USD) * 100) + "%";
    bar.classList.toggle("hot", spent / BUDGET_USD > 0.8);
    renderTotal();
  }

  // ---- Editor: word count + live estimate + translate direction ----
  const inputEl = $("input");
  const looksFrench = (t) => /[àâäéèêëîïôöùûüç]|\b(bonjour|merci|les|des|une|est|avec|pour|dans|sur|pas|être|avoir|je|tu|nous|vous|aux|ces|qui|que)\b/i.test(t);
  function syncEditorMeta() {
    const text = inputEl.value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const est = text.trim()
      ? callCost(modelSel.value, {
          prompt_tokens: estimateTokens(PROMPTS.fix) + estimateTokens(text) + 16,
          completion_tokens: Math.max(1, Math.ceil(estimateTokens(text) / 2)),
        })
      : 0;
    $("wordCount").textContent = text.trim()
      ? `${words} word${words === 1 ? "" : "s"} · ~${formatUsd(est)} estimated`
      : "";
    const trBtn = document.querySelector('button[data-mode="translate"]');
    const trLabel = trBtn && trBtn.querySelector(".btn-label");
    if (trLabel) trLabel.textContent = `Translate → ${looksFrench(text) ? "EN" : "FR"}`;
  }
  inputEl.addEventListener("input", syncEditorMeta);
  modelSel.addEventListener("change", syncEditorMeta);

  // ---- Example chips ----
  const chipsEl = $("examples");
  for (const ex of EXAMPLES) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.dataset.example = ex.id;
    b.textContent = ex.label;
    b.addEventListener("click", () => {
      inputEl.value = ex.input;
      syncEditorMeta();
      runAction(ex.mode);
    });
    chipsEl.appendChild(b);
  }
  // Pre-fill the editor with the first example so the page is never empty.
  if (!inputEl.value) { inputEl.value = EXAMPLES[0].input; syncEditorMeta(); }

  // ---- Result actions ----
  const outEl = $("output");
  $("copyBtn").addEventListener("click", async () => {
    if (!outEl.textContent) return;
    try { await navigator.clipboard.writeText(outEl.textContent); } catch { /* clipboard unavailable */ }
    $("copyBtn").classList.add("copied");
    $("copyBtn").querySelector(".label").textContent = "Copied";
    setTimeout(() => {
      $("copyBtn").classList.remove("copied");
      $("copyBtn").querySelector(".label").textContent = "Copy";
    }, 1500);
  });
  $("useAsInputBtn").addEventListener("click", () => {
    if (!outEl.textContent) return;
    inputEl.value = outEl.textContent;
    outEl.textContent = "";
    $("costline").textContent = "";
    syncResultButtons();
    syncEditorMeta();
    inputEl.focus();
  });
  function syncResultButtons() {
    const has = Boolean(outEl.textContent.trim());
    $("copyBtn").hidden = !has;
    $("useAsInputBtn").hidden = !has;
  }

  // ---- Reset ----
  $("reset").addEventListener("click", () => {
    localStorage.removeItem("ff.spent");
    localStorage.removeItem("ff.calls");
    localStorage.removeItem("ff.seeded");
    logBody.innerHTML = "";
    outEl.textContent = "";
    $("costline").textContent = "";
    $("liveError").hidden = true;
    seedLedger();
    render();
    syncResultButtons();
  });

  // ---- The two call paths (never mixed: live is priced from real usage,
  //      demo is simulated locally and priced from demoUsage) ----
  function budgetCheck(model, mode, text) {
    const worst = worstCaseCost(model, mode, text);
    if (wouldExceedBudget(store.spent, worst)) {
      return `Stopped before spending: even the worst case of this call (${formatUsd(worst)}) would exceed the $10 budget. Remaining: ${formatUsd(Math.max(0, BUDGET_USD - store.spent))}.`;
    }
    return null;
  }

  async function callLive(mode, text) {
    const key = $("apiKey").value.trim();
    const base = $("baseUrl").value.trim().replace(/\/$/, "");
    const model = modelSel.value;
    let body;
    try { body = buildRequest(model, mode, text); }
    catch (e) { return { error: e.message }; }
    const blocked = budgetCheck(model, mode, text);
    if (blocked) return { error: blocked };
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
    const reply = parseReply(data);
    const cost = callCost(model, data.usage); // throws when usage is missing: never $0 by default
    return { reply, usage: data.usage, cost, model };
  }

  function callDemo(mode, text) {
    const model = modelSel.value;
    const blocked = budgetCheck(model, mode, text);
    if (blocked) return { error: blocked };
    const reply = demoReply(mode, text);
    const usage = demoUsage(mode, text);
    const cost = callCost(model, usage); // real catalog prices, simulated tokens
    return { reply, usage, cost, model, demo: true };
  }

  function showResult(result, mode) {
    const cost = result.cost;
    store.spent = store.spent + cost;
    store.calls = store.calls + 1;
    outEl.textContent = result.reply;
    outEl.classList.remove("err");
    $("costline").textContent = result.demo
      ? `Demo answer — simulated locally, $0 real spend. This call: ${formatUsd(cost)} (${result.usage.prompt_tokens} in / ${result.usage.completion_tokens} out tokens, ${result.model}). ≈ ${callsLeft(store.spent, cost).toLocaleString()} calls like this one still fit in $10. Add your Xava key for live calls.`
      : `This call: ${formatUsd(cost)} (${result.usage?.prompt_tokens ?? "?"} in / ${result.usage?.completion_tokens ?? "?"} out tokens, ${result.model}). ≈ ${callsLeft(store.spent, cost).toLocaleString()} calls like this one still fit in $10.`;
    addLogRow(mode, result.model, result.usage, cost, Boolean(result.demo));
    render();
    syncResultButtons();
  }

  async function runAction(mode) {
    const text = inputEl.value;
    const out = outEl;
    out.textContent = "";
    out.classList.remove("err");
    $("costline").textContent = "";
    $("liveError").hidden = true;
    const btn = document.querySelector(`button[data-mode="${mode}"]`);
    const fail = (msg) => { out.textContent = msg; out.classList.add("err"); };
    if (!text || !text.trim()) { fail("Paste some text first — or try an example below."); return; }
    // No key + live mode = auto-switch to demo, never a dead button.
    if (!demoMode() && !$("apiKey").value.trim()) {
      store.demo = true;
      syncDemoToggle();
      $("costline").textContent = "No key yet — running as a demo answer instead. Add your Xava key for live calls.";
    }
    if (btn) btn.disabled = true;
    out.textContent = "Fixing…";
    try {
      const result = demoMode() ? callDemo(mode, text) : await callLive(mode, text);
      if (result.error) { fail(result.error); return; }
      showResult(result, mode);
    } catch (e) {
      // Live call failed: keep the log and the last result, offer demo retry.
      const errBox = $("liveError");
      errBox.hidden = false;
      errBox.querySelector(".live-error-text").textContent =
        `Live call failed (${e.message}). Demo mode is still on — fix your key in Settings.`;
      errBox.querySelector("#retryDemo").onclick = () => {
        errBox.hidden = true;
        const r = callDemo(mode, text);
        if (r.error) { fail(r.error); return; }
        showResult(r, mode);
      };
      fail(`Error: ${e.message}`);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  document.querySelectorAll("button[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => runAction(btn.dataset.mode));
  });

  // ---- First paint ----
  seedLedger();
  render();
  syncResultButtons();
  syncEditorMeta();
}
