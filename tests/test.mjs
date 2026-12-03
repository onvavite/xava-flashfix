import test from "node:test";
import assert from "node:assert/strict";
import {
  BUDGET_USD, MODELS, DEFAULT_MODEL, MAX_OUTPUT_TOKENS, callCost, callsLeft,
  wouldExceedBudget, buildRequest, parseReply, formatUsd,
  worstCaseCost, resolveModel, readNumber, estimateTokens,
  EXAMPLES, demoReply, demoUsage, PROMPTS,
} from "../app.js";

test("catalog prices match the verified Xava catalog (2026-12-03)", () => {
  assert.equal(MODELS["meta/llama-3.2-1b-instruct"].input, 0.027);
  assert.equal(MODELS["meta/llama-3.2-1b-instruct"].output, 0.201);
  assert.equal(MODELS["openai/gpt-5-nano"].input, 0.05);
  assert.equal(MODELS["openai/gpt-5-nano"].output, 0.4);
  assert.equal(DEFAULT_MODEL, "meta/llama-3.2-1b-instruct");
  assert.equal(BUDGET_USD, 10);
});

test("callCost prices real usage, never estimates", () => {
  // Typical call: 500 in + 150 out on the cheapest model.
  const cost = callCost(DEFAULT_MODEL, { prompt_tokens: 500, completion_tokens: 150 });
  const expected = (500 * 0.027 + 150 * 0.201) / 1_000_000;
  assert.equal(cost, expected);
  assert.ok(cost < 0.0001, `typical call must cost < $0.0001, got ${cost}`);
  // Zero usage costs zero.
  assert.equal(callCost(DEFAULT_MODEL, { prompt_tokens: 0, completion_tokens: 0 }), 0);
  // Unknown model is a hard error, not a silent fallback.
  assert.throws(() => callCost("nope/model", { prompt_tokens: 1, completion_tokens: 1 }), /Unknown model/);
  assert.throws(() => callCost(DEFAULT_MODEL, { prompt_tokens: -1, completion_tokens: 0 }), /Negative/);
});

test("callsLeft: ~250k typical calls fit in $10", () => {
  const typical = callCost(DEFAULT_MODEL, { prompt_tokens: 500, completion_tokens: 150 });
  const n = callsLeft(0, typical);
  assert.ok(n > 200_000, `expected >200k calls, got ${n}`);
  assert.equal(callsLeft(9.9999, typical), Math.floor(0.0001 / typical));
  assert.equal(callsLeft(10, typical), 0);
  assert.equal(callsLeft(11, typical), 0);
});

test("budget guard stops exactly at the $10 cap", () => {
  assert.equal(wouldExceedBudget(9.9999, 0.0002), true);
  assert.equal(wouldExceedBudget(9.9999, 0.0001), false);
  assert.equal(wouldExceedBudget(10, 0), false);
  assert.equal(wouldExceedBudget(0, 10.000001), true);
});

test("buildRequest matches the Xava docs shape (POST /v1/chat/completions)", () => {
  const body = buildRequest(DEFAULT_MODEL, "fix", "Hello wrld");
  assert.equal(body.model, DEFAULT_MODEL);
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[0].role, "system");
  assert.equal(body.messages[1].role, "user");
  assert.equal(body.messages[1].content, "Hello wrld");
  for (const mode of ["fix", "shorten", "translate"]) {
    assert.ok(buildRequest(DEFAULT_MODEL, mode, "x").messages[0].content.length > 10);
  }
  assert.throws(() => buildRequest(DEFAULT_MODEL, "nope", "x"), /Unknown mode/);
  assert.throws(() => buildRequest(DEFAULT_MODEL, "fix", "   "), /Empty text/);
});

test("parseReply rejects empty or malformed replies", () => {
  assert.equal(parseReply({ choices: [{ message: { content: "  ok  " } }] }), "ok");
  assert.throws(() => parseReply({ choices: [{ message: { content: " " } }] }), /Empty/);
  assert.throws(() => parseReply({ choices: [] }), /Empty/);
  assert.throws(() => parseReply({}), /Empty/);
});

test("formatUsd shows 6 decimals for the meter", () => {
  assert.equal(formatUsd(0.00004365), "$0.000044");
  assert.equal(formatUsd(10), "$10.000000");
});

test("callCost throws when usage is missing — never silently $0 (Hermes review #2)", () => {
  assert.throws(() => callCost(DEFAULT_MODEL, undefined), /Missing usage/);
  assert.throws(() => callCost(DEFAULT_MODEL, {}), /Missing usage/);
  assert.throws(() => callCost(DEFAULT_MODEL, { prompt_tokens: 10 }), /Missing usage/);
  // Explicit zero usage is still valid and costs zero.
  assert.equal(callCost(DEFAULT_MODEL, { prompt_tokens: 0, completion_tokens: 0 }), 0);
});

test("worst-case cost is bounded pre-call and tiny (Hermes review #1)", () => {
  const worst = worstCaseCost(DEFAULT_MODEL, "fix", "Hello world, this is a test.");
  assert.ok(worst > 0 && worst < 0.001, `worst case must be < $0.001, got ${worst}`);
  // Even a 10 000-char text stays far below the cap.
  assert.ok(worstCaseCost(DEFAULT_MODEL, "shorten", "x".repeat(10_000)) < 0.001);
  // The guard can therefore refuse BEFORE any money is spent.
  assert.equal(wouldExceedBudget(9.9999, worstCaseCost(DEFAULT_MODEL, "fix", "hello")), true);
  assert.equal(wouldExceedBudget(0, worstCaseCost(DEFAULT_MODEL, "fix", "hello")), false);
});

test("buildRequest bounds output tokens (max_tokens)", () => {
  assert.equal(buildRequest(DEFAULT_MODEL, "fix", "Hello").max_tokens, MAX_OUTPUT_TOKENS);
  assert.equal(MAX_OUTPUT_TOKENS, 800);
});

test("resolveModel falls back on stale or unknown persisted ids (Hermes review #3)", () => {
  assert.equal(resolveModel(DEFAULT_MODEL), DEFAULT_MODEL);
  assert.equal(resolveModel("removed/model"), DEFAULT_MODEL);
  assert.equal(resolveModel(""), DEFAULT_MODEL);
  assert.equal(resolveModel(null), DEFAULT_MODEL);
});

test("readNumber heals corrupt persisted values (Hermes review #4)", () => {
  assert.equal(readNumber("12.5"), 12.5);
  assert.equal(readNumber("NaN"), 0);
  assert.equal(readNumber("Infinity"), 0);
  assert.equal(readNumber(null), 0);
  assert.equal(readNumber(undefined, 7), 7);
  assert.equal(readNumber("abc"), 0);
});

test("estimateTokens is a guard-only heuristic", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("abcd"), 1);
  assert.equal(estimateTokens("abcde"), 2);
});

// ---- Mission 1: demo mode + examples (13 new tests appended, none above touched) ----
const exampleByMode = (m) => EXAMPLES.find((e) => e.mode === m);

test("EXAMPLES has 3 entries covering fix, shorten and translate", () => {
  assert.equal(EXAMPLES.length, 3);
  assert.deepEqual(EXAMPLES.map((e) => e.mode).sort(), ["fix", "shorten", "translate"]);
  for (const ex of EXAMPLES) {
    assert.ok(typeof ex.id === "string" && ex.id.length > 0, `missing id: ${JSON.stringify(ex)}`);
    assert.ok(typeof ex.label === "string" && ex.label.length > 0, `missing label: ${JSON.stringify(ex)}`);
    assert.ok(typeof ex.input === "string" && ex.input.trim().length > 0, `missing input: ${JSON.stringify(ex)}`);
  }
  // Ids are unique, so the example chips can map back to an example.
  assert.equal(new Set(EXAMPLES.map((e) => e.id)).size, 3);
});

test("demoReply returns the hand-written corrected text for the fix example", () => {
  const ex = exampleByMode("fix");
  // 5 real typos in the input: recieved, completly, dosnt, and two "too" for "to".
  assert.match(ex.input, /recieved/);
  assert.match(ex.input, /completly/);
  assert.match(ex.input, /dosnt/);
  assert.equal(
    demoReply("fix", ex.input),
    "I received the package yesterday and it was completely broken. The screen has a crack in the corner and two of the buttons do not work anymore. I would like to know how to return it for a full refund."
  );
});

test("demoReply returns the hand-written half-length rewrite for the shorten example", () => {
  const ex = exampleByMode("shorten");
  const out = demoReply("shorten", ex.input);
  assert.equal(
    out,
    "Ten dollars of inference is far more usable than expected: a fix, rewrite, or translation costs a fraction of a cent, so the same ten dollars covers hundreds of thousands of ordinary edits. The app shows each call's real cost on a live meter, and the budget is a hard cap."
  );
  // Roughly half the length: shorter than the input, but still a full paragraph.
  const words = (s) => s.trim().split(/\s+/).length;
  assert.ok(words(out) > 30, `expected a substantive rewrite, got ${words(out)} words`);
  assert.ok(words(out) < 0.7 * words(ex.input), `expected ~half length, got ${words(out)}/${words(ex.input)}`);
});

test("demoReply returns the hand-written FR→EN translation for the translate example", () => {
  const ex = exampleByMode("translate");
  assert.match(ex.input, /^[A-Za-zÀ-ÿ ,']*$/);
  assert.equal(
    demoReply("translate", ex.input),
    "Hello, my name is Marie and I come from Lyon. I love long walks in the mountains when the weather is nice."
  );
});

test("demoReply never presents a simulated reply as a real model reply", () => {
  for (const mode of ["fix", "shorten", "translate"]) {
    for (const ex of EXAMPLES) {
      const out = demoReply(mode, ex.input).toLowerCase();
      assert.ok(!/real model|actual api|gpt-5|llama-3/.test(out), `demoReply must not claim to be a model: ${out}`);
    }
  }
});

test("demoReply runs any text through a generic transform in every mode", () => {
  const messy = "  this   text   is messy and has   no punctuation at the end ";
  const fixed = demoReply("fix", messy);
  assert.equal(fixed, "This text is messy and has no punctuation at the end.");
  assert.ok(fixed.length < messy.length, "fix must trim and collapse whitespace");

  const shortened = demoReply("shorten", "One fact here. Another fact follows. A third one too. A fourth closes it.");
  assert.ok(shortened.length > 0 && shortened.length < "One fact here. Another fact follows. A third one too. A fourth closes it.".length);
  assert.match(shortened, /One fact here/);

  const translated = demoReply("translate", "the cat and a dog");
  assert.ok(translated.length > 0);
});

test("demoReply translate returns the input unchanged when no word is known", () => {
  const unknown = "Zzz qqq Www";
  assert.equal(demoReply("translate", unknown), unknown);
});

test("demoUsage returns positive integer tokens priced under $0.0001", () => {
  for (const ex of EXAMPLES) {
    const usage = demoUsage(ex.mode, ex.input);
    assert.equal(Number.isInteger(usage.prompt_tokens), true, `prompt_tokens not an int: ${JSON.stringify(usage)}`);
    assert.equal(Number.isInteger(usage.completion_tokens), true, `completion_tokens not an int: ${JSON.stringify(usage)}`);
    assert.ok(usage.prompt_tokens > 0 && usage.completion_tokens > 0, `tokens must be positive: ${JSON.stringify(usage)}`);
    const cost = callCost(DEFAULT_MODEL, usage);
    assert.ok(cost > 0 && cost < 0.0001, `demo call must cost < $0.0001, got ${cost}`);
    // Priced with the real catalog, not an invented table.
    assert.equal(cost, (usage.prompt_tokens * MODELS[DEFAULT_MODEL].input + usage.completion_tokens * MODELS[DEFAULT_MODEL].output) / 1_000_000);
  }
});

test("demoUsage mirrors worstCaseCost's prompt estimate (system + text + 16)", () => {
  for (const ex of EXAMPLES) {
    const usage = demoUsage(ex.mode, ex.input);
    const expected = estimateTokens(PROMPTS[ex.mode]) + estimateTokens(ex.input) + 16;
    assert.equal(usage.prompt_tokens, expected);
    assert.equal(usage.completion_tokens, estimateTokens(demoReply(ex.mode, ex.input)));
  }
});

test("demoUsage stays priced on every catalog model, not only the default", () => {
  for (const modelId of Object.keys(MODELS)) {
    for (const ex of EXAMPLES) {
      const cost = callCost(modelId, demoUsage(ex.mode, ex.input));
      assert.ok(cost >= 0 && cost < 0.001, `demo call on ${modelId} cost ${cost}`);
    }
  }
});
