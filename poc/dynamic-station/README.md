# A station whose rendering is decided, not written

A Tend station (a station, today) is a list of rows drawn from some state. Today a hand-written `board.ts` and a pile of prompts decide what each row says. This proof of concept moves that decision behind a port: the station declares its verbs, its instructions and its questions, hands over the facts, and whoever answers — a model, a rules baseline, or one day Jev — comes back with a render that must pass a typed contract. A wrong answer is not a crash: the answerer gets the numbered list of what was wrong and two more tries.

## Run it

```sh
bun test poc/dynamic-station          # the offline contract, feedback, baseline and Jev plan
bun poc/dynamic-station/serve.ts      # http://127.0.0.1:5188 — pick a source, a model, a reasoning level
bun poc/dynamic-station/eval.ts       # every fixture through the ladder; writes EVAL.md
```

`eval.ts` takes `--models a,b` and `--runs 3`. `POC_LIVE=1 bun test poc/dynamic-station` also runs the one test that calls the endpoint. The key lives in `poc/dynamic-station/.env` as `OPENCODE_GO_KEY` (git-ignored) or in the environment.

## The pieces

| file | what it holds |
| --- | --- |
| `questions.ts` | the question vocabulary — `choice`, `score`, `noul`, `text` — and the Effect `Schema` derived from each one, so a bound is declared once |
| `render-schema.ts` | the render contract (`plates`, `rows`, `omitted`, `note`) built from those questions, plus the cross-field checks and the numbered feedback |
| `decider.ts` | the port: `Decider`, `Brief`, `Decision`, `Attempt`, and the JSON-out-of-prose reader |
| `llm-decider.ts` | a model behind the station: system prompt = instructions + questions in words + one example; up to three attempts, each retry carrying the last answer and what was wrong with it |
| `rules-decider.ts` | the deterministic floor — the same brief answered the way a station is written today |
| `jev-decider.ts` | the plan for Jev: which questions it answers, which fields need templates; refuses to run |
| `models.ts` | what each rung of the ladder accepts, learned by probing |
| `opencode.ts` | the endpoint: one session id per process, a descriptive agent, one place for every knob |
| `station.ts`, `fixtures.ts` | the example station (Pull requests) and eight worlds, with what a person would expect to see |
| `serve.ts`, `page.ts` | the page in Tend's look, and the attempts panel under it |
| `eval.ts` | the ladder, scored; writes `EVAL.md` |

## The port

```ts
type Decider = { name: string; decide(brief: Brief, state: unknown): Promise<Decision> }
type Decision = { render: Render; attempts: Attempt[] }
type Attempt = { model: string; latencyMs: number; usage: Usage; raw: string; errors: string[] }
```

`Brief` carries what the station declares (its name, its verbs, its suggested plates, its instructions, the row ids it is handing over) and the questions themselves. `state` is facts only — what GitHub says and what Tend remembers. Nothing in the state names a plate.

## How Jev slots in

Jev answers typed questions and writes nothing. `jev-decider.ts` plans the mapping and refuses to run without `TYPESAFE_API_KEY`:

| question | under Jev |
| --- | --- |
| `plate`, `state`, `lead.verb` | `choice` — Jev answers directly, with probabilities |
| `attention` | `score` on the rubric `nothing to do · someday · soon · now` |
| `needsYou` | `noul` — 0 to 1 |
| `word` | a template: the station's word for the chosen state, or a `choice` among the words this station prints |
| `name` | a template: the row's own title, verbatim |
| `second` | a `choice` among the reason phrases the facts already hold — the failing check, the worker's own `why`, the ask and its age |
| `chip` | a `choice` from the station's chip vocabulary, kept or dropped by a `noul` per chip |
| `lead.label` | a template: the station's label for the chosen verb |

So five typed questions a row plus one for the page — `questionsPerDecision(brief)` counts them — and four fields the station fills itself. The interesting move is that a text question does not have to become a template: where the phrasing is already in the facts, it becomes a choice among them, which is the one shape Jev is good at. Questions in one call are independent, which suits this: nothing a row answers depends on another row's answer except the plate ordering, which is asked once.

## What the ladder said

See `EVAL.md` for the table. The climb stopped on the third rung:

| model | valid 1st | plate | state | verb | p50 | tokens | run-to-run | decent |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| rules (floor) | 100% | 100% | 100% | 100% | 0ms | 0 | 100% | — |
| glm-5.3-flash | 96% | 98% | 98% | 98% | 4728ms | 1626 | 64% | no |
| deepseek-v4-flash | 100% | 83% | 81% | 93% | 17340ms | 4379 | 75% | no |
| **deepseek-v4.1-flash** | **100%** | **95%** | **93%** | **100%** | **1771ms** | **1534** | **86%** | **yes** |

**`deepseek-v4.1-flash` with `thinking: {"type":"disabled"}`** is the choice: it never left the contract, it is the fastest rung measured, and it is the first one steady enough run to run. The surprise is that the contract was never the hard part — every rung answered inside it almost always, and the retry loop was rarely needed. What separates the rungs is steadiness: `glm-5.3-flash` agrees with a person 98% of the time and still moves a third of its rows between plates when asked twice, at temperature 0. `kimi-k2.7-code`, `glm-5.3` and the premium `kimi-k3` were never run, because the climb stops at the first decent rung.

Probing the endpoint taught the table in `models.ts`: `response_format: {"type":"json_object"}` is accepted by every rung; `reasoning_effort` is accepted-and-ignored by the deepseek and qwen flashes, which answer to `thinking: {"type":"disabled"}` instead; `glm-5.3` answers to `reasoning_effort: "low"`; `kimi-k2.7-code` and `kimi-k3` 400 on any temperature but 1, so their answers vary run to run; `kimi-k3`'s reasoning never reaches zero.

## Known limits

- The eval's expectations allow more than one right answer per row, because a person would. Plate agreement is therefore a soft measure, not a test.
- Determinism is measured, not assumed: temperature 0 where the model allows it, and run-to-run agreement is one of the scored columns.
- One station, one shape of state. Nothing here proves a station whose rows are not pull requests, though nothing in `questions.ts`, `render-schema.ts` or `decider.ts` knows what a pull request is.
- Latency is the honest cost: a six-row board is 8–12 s and about 3k tokens with the cheapest rung, against a millisecond for the rules baseline. A real station would decide on a change, cache the render, and fall back to rules while a decision is in flight.
- `second` lines are only as specific as the facts handed over. Where the state is thin, the model reaches for filler.

## Acceptable use

OpenCode Go is a coding-agent subscription with a monthly cap, not a general inference endpoint. This PoC keeps to experiments: eight fixtures, at most three runs, compact prompts, the premium rung capped at two runs, token usage logged per call. Anything beyond experiments belongs on an API meant for it.
