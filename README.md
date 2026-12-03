# FlashFix — What $10 of inference can do

Built for the [Xava Builders Challenge](https://xavainf.com/builders-challenge)
($1,350 in prizes — 1st $1,000, 2nd $250, 3rd $100 — closes 7 Dec 2026, 14:00 UTC).

Paste any text. Fix it, shorten it, or translate it (FR ↔ EN) — on the cheapest model
in the Xava catalog — while a **live budget meter** proves the whole thing costs
almost nothing. The meter is the point: the challenge asks what you can build with
$10 of inference, so FlashFix shows the price of every call, in dollars, from the
real `usage` the API returns. No estimates.

**Try it with no key:** demo mode is on by default. Three example chips
(Messy email, Long paragraph, French note) fill the editor and run instantly
with simulated replies, priced with the real catalog — the call log is
pre-seeded with 3 demo calls ($0.000149 total, $9.999851 remaining). Paste
your Xava key in Settings for live calls; a key disables demo automatically.

## The $10 math (verified 2026-12-03, public catalog)

| Model | Input / 1M | Output / 1M |
|---|---|---|
| `meta/llama-3.2-1b-instruct` (default, cheapest of 140 text models) | $0.027 | $0.201 |
| `openai/gpt-5-nano` | $0.05 | $0.40 |
| `qwen/qwen3-30b-a3b-fp8` | $0.0509 | $0.335 |

A typical call (500 tokens in, 150 out) on the default model costs **$0.000044** —
about **250,000 calls fit in $10**. Prices read from `GET https://xavainf.com/v1/models`,
not estimated.

## Use it

1. Open the demo (GitHub Pages) or open `index.html` locally.
2. **No key?** Demo mode is on — click an example chip (Messy email, Long
   paragraph, French note) and watch the meter move. Simulated replies, real
   catalog prices, $0 spent.
3. For live calls: Settings → paste your Xava API key (it stays in your browser,
   `localStorage` only). Pasting a key switches demo off automatically.
4. Paste text, pick an action. The meter updates with the real cost of each call and
   blocks any call that would push spend over the $10 cap. If a live call fails,
   a “Retry as demo” button falls back to a simulated reply.

Get a key: sign in at [xavainf.com](https://xavainf.com) → create an API key →
top up (credits are prepaid). The API is OpenAI-compatible:
`POST https://xavainf.com/v1/chat/completions` with `Authorization: Bearer <key>`.

## Files

- `index.html` — the whole app (static, no backend, no build step).
- `styles.css` — “Electric ledger” design tokens (light + dark), components, motion.
- `assets/` — logo, hero illustration (640×360, 8 layers) and 7 Lucide-style SVG
  icons; `assets/favicon.svg` is the bolt.
- `app.js` — request builder, catalog pricing, budget guard, demo mode
  (`demoReply`/`demoUsage`/`EXAMPLES`, simulated replies priced with the real
  catalog), browser UI. Imports cleanly in Node for tests.
- `tests/test.mjs` — unit tests: catalog prices, cost math, budget guard,
  request shape, reply parsing, demo replies + demo pricing.
  Run with `node --test tests/test.mjs`.

## Tests

```
$ node --test tests/test.mjs
# 23 pass, 0 fail
```

Live integration was verified against NVIDIA NIM (free, same OpenAI-compatible
request shape as Xava): prompt « Fix the grammar… Text: Hello wrld, this is a
testt. » → reply « Hello world, this is a test. », usage 50 in / 96 out.
The Xava request itself is validated in shape; running it against Xava needs a
topped-up key (see above).

## Stack

- Xava Inference API (`https://xavainf.com/v1`, OpenAI-compatible).
- Vanilla HTML/JS — zero dependencies, zero build, zero hosting cost (GitHub Pages).
