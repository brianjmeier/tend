ID: EVAL-1
Status: backlog
Priority: low
Type: task
Created: 2026-12-20
Project: evals

# Make it easy to add behavior evals across Tend

## Why

A prompt can work when an eval hands it to the model and fail when the
agent has to discover a skill. We want to catch that gap wherever Tend
relies on an agent's judgment. Today the launch, isolation, recording and
replay code lives alongside the [visual-kit eval](../../../tests/evals/visual-kit/README.md).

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

## Verification

Run both suites independently and together. Demonstrate a regression that
only one suite catches. Replay the saved trials without network access and
recover the same scores. Add a third scenario without editing the shared
runner. Confirm the tests sent no external messages and touched no real PRs.
