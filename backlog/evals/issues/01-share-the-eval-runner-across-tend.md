ID: EVAL-1
Status: in-review
Landed: adbedc7
Priority: low
Type: task
Created: 2026-12-20
Project: evals

# Make it easy to add behavior evals across Tend

## Why

A prompt can work when an eval hands it to the model and fail when the
agent has to discover a skill. We want to catch that gap wherever Tend
relies on an agent's judgment. The launch, isolation, recording and replay
code lived alongside the
[visual-kit eval](../../../tests/evals/visual-kit/README.md).

## Scope

Start with a second behavior outside boards, such as deciding whether to
ask the person or continue independently. Use the two suites to identify
what to share. Keep each suite's examples, evidence and grading rules local.

- Run the chosen role with its real launch instructions, skill discovery
  and tool descriptions. Keep external writes isolated and record attempted
  actions so a refusal cannot hide a bad decision.
- Make model selection, repeats, recording and offline replay reusable.
  Identify the build, model, skills available and skills actually read.
  Distinguish a failed run from a failed behavior.
- Give contributors one short example of adding a scenario, a nearby case
  where the behavior would be wrong, and a check of the observable outcome.

## Separate discovery from execution

In one visual-kit run, all 14 explanations where the agent opened the skill
passed. All six where it skipped the skill failed. The agent chose when to
open it, so the split alone cannot tell us why.

Use the prompt variations in OpenAI’s [Testing Agent Skills Systematically
with Evals](https://developers.openai.com/blog/eval-skills). Pair a natural
request with the same request naming the skill. Add a version with distracting
context and a nearby request where the skill should stay closed. Keep the
natural request's score separate from the named diagnostic.

Record skill reads, tool calls and the resulting work. Report selection,
correctness and unintended actions separately. Use deterministic checks for
observable behavior and a structured rubric for judgments that need a reader.
Save real misses as regression cases after removing private details.

## Verification

Run both suites independently and together. Demonstrate a regression that
only one suite catches. Replay the saved trials without network access and
recover the same scores. Add a third scenario without editing the shared
runner. Confirm the tests sent no external messages and touched no real PRs.

## Component review

See [the contributor guide and frozen scores](../../../tests/evals/README.md).
The implementation covers shared launch and replay, queue receipts,
visual and listener checks, and an independent ask-or-proceed suite.
New model comparisons and human calibration remain separate experiments.

## Comments

- 2026-12-22: The shared runner and the ask-or-proceed suite landed in #197. The prompt variations are now in visual-kit too: `explain-natural`, `explain-named` and `explain-noisy` ask one request three ways, each scored apart, and the `control-` cases are the nearby requests where the skill stays closed. They wait for review. The frozen release scenarios are unchanged.
- Left, as an experiment of its own that needs an account: live scores for the three, with `bun tests/evals/run.ts --live --suite visual-kit --id explain- --repeat 5 --out NEW_DIRECTORY`.
- 2026-12-22: Added a `slack-voice` suite: nine requests for a Slack message, graded on Tendy's opening and emoji against a pretend workspace that has all of them, a few or none. The runner now records a proxied MCP server's answer as an answer instead of a transport error. On Haiku it passed 0 of 9 while the skill asked the Tendy to find the emoji, and 16 of 18 once the Slack send did it in code.
