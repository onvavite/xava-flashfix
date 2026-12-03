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

// ---- Browser UI (skipped under Node) ----
const isBrowser = typeof document !== "undefined";

if (isBrowser) {
  const $ = (id) => document.getElementById(id);
  const store = {
    get spent() { return readNumber(localStorage.getItem("ff.spent"), 0); },
    set spent(v) { localStorage.setItem("ff.spent", String(v)); },
    get calls() { return Math.trunc(readNumber(localStorage.getItem("ff.calls"), 0)); },
    set calls(v) { localStorage.setItem("ff.calls", String(v)); },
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
  $("apiKey").addEventListener("change", (e) => localStorage.setItem("ff.key", e.target.value.trim()));

  function render() {
    const spent = store.spent;
    $("spent").textContent = formatUsd(spent);
    $("calls").textContent = String(store.calls);
    $("left").textContent = formatUsd(Math.max(0, BUDGET_USD - spent));
    const bar = $("bar");
    bar.style.width = Math.min(100, (spent / BUDGET_USD) * 100) + "%";
    bar.classList.toggle("hot", spent / BUDGET_USD > 0.8);
  }
  render();

  $("reset").addEventListener("click", () => {
    store.spent = 0; store.calls = 0; $("log").innerHTML = ""; $("costline").textContent = "";
    render();
  });

  document.querySelectorAll("button[data-mode]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const mode = btn.dataset.mode;
      const text = $("input").value;
      const out = $("output");
      const key = $("apiKey").value.trim();
      const base = $("baseUrl").value.trim().replace(/\/$/, "");
      const model = modelSel.value;
      out.textContent = "";
      out.classList.remove("err");
      $("costline").textContent = "";
      const fail = (msg) => { out.textContent = msg; out.classList.add("err"); };
      if (!key) { fail("Add your API key first (Settings). It never leaves your browser except to call the API."); return; }
      let body;
      try { body = buildRequest(model, mode, text); }
      catch (e) { fail(e.message); return; }
      // Pre-call guard: refuse BEFORE spending, on the bounded worst-case cost.
      const worst = worstCaseCost(model, mode, text);
      if (wouldExceedBudget(store.spent, worst)) {
        fail(`Stopped before spending: even the worst case of this call (${formatUsd(worst)}) would exceed the $10 budget. Remaining: ${formatUsd(Math.max(0, BUDGET_USD - store.spent))}.`);
        return;
      }
      btn.disabled = true;
      out.textContent = "Working…";
      try {
        const res = await fetch(`${base}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
        const reply = parseReply(data);
        const cost = callCost(model, data.usage); // throws when usage is missing: never $0 by default
        store.spent = store.spent + cost;
        store.calls = store.calls + 1;
        out.textContent = reply;
        $("costline").textContent =
          `This call: ${formatUsd(cost)} (${data.usage?.prompt_tokens ?? "?"} in / ${data.usage?.completion_tokens ?? "?"} out tokens, ${model}). ` +
          `≈ ${callsLeft(store.spent, cost).toLocaleString()} calls like this one still fit in $10.`;
        const li = document.createElement("li");
        li.textContent = `${new Date().toLocaleTimeString()} · ${mode} · ${formatUsd(cost)} · ${model}`;
        $("log").prepend(li);
        render();
      } catch (e) {
        fail(`Error: ${e.message}`);
      } finally {
        btn.disabled = false;
      }
    });
  });
}
