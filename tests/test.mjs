import test from "node:test";
import assert from "node:assert/strict";
import {
  BUDGET_USD, MODELS, DEFAULT_MODEL, callCost, callsLeft,
  wouldExceedBudget, buildRequest, parseReply, formatUsd,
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
