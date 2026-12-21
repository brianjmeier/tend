# Can the reader predict what happens next?

This eval separates two questions. Can Tend express a useful comparison with
existing controls? Does a Tendy choose a comparison that teaches the rule well
enough for someone to apply it to a new situation?

## Board components

```sh
bun test ./tests/evals/visual-kit
```

These offline tests prepare notes with the kit, render them and switch cases
with `Tabs`, `Compare` and `Branches`. They check that the visible outcome and
reason change locally while the shared evidence stays in view. The authored
notes are [test fixtures](walkthrough.test.ts). Neither model sees them.

| Need                           | Try with the current kit                                                            | When to test a new primitive                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Explain what stays fixed       | Shared text, table or diagram                                                       | A reader has to track a selection across separate views.                              |
| Vary one fact                  | Tabs, comparisons or branches                                                       | Independent inputs must update a shared result without enumerating every combination. |
| Connect a decision to evidence | Show the supporting fact in the selected view or annotate the deciding line in Code | Changing the input should move a highlight in a separate source view.                 |

If an authored example works and the model misses it, start with the guidance.
If the reader cannot perform the intended interaction in an authored example,
capture that failure in the renderer tests before adding a component.

## Prompt comparison

Run from the repository root with the pinned Bun and Claude Code signed in.

```sh
bun tests/evals/visual-kit/run.ts --compare --out .cache/walkthrough/trial
```

For each question the harness starts two fresh author sessions with identical
tools, context and user wording. Only the candidate receives the
[experimental role guidance](walkthrough-prompt.ts). Its worked example uses
a different subject from the test cases. The shipped prompt stays unchanged.
The default comparison makes ten author calls and up to eight additional
reader calls. It uses the local test garden and no live PR tools.

The [scenarios](walkthroughs.ts) cover ambiguous delivery, branch ownership,
human authorization and a print shop's paper use. A short factual question
checks whether the model knows when to leave the board alone. To test a new
domain add raw facts, a natural question and a fresh prediction with plausible
alternatives. Supply a short source excerpt when the question asks for code.
Keep the answer key and worked answers out of the author's input.

The reader gets only the submitted note content and a new question. It has
no tools, original prompt, chat transcript, answer key or indication of which
prompt produced the note. The reader can abstain. To pass it must choose the
correct outcome and quote a supporting passage found on the board.

Use `--candidate` to run the experimental prompt alone. To check consistency,
hold the reader fixed with `--reader` and run each question in several fresh
sessions. Each repetition saves separate files. Use a fresh output directory
for each experiment. For a faster check, `--limit 2` selects the two code
questions in the walkthrough suite.

```sh
bun tests/evals/visual-kit/run.ts --candidate --model haiku --reader haiku --repeat 2 --out .cache/walkthrough/haiku
```

By default the author uses Claude Code. Prefix a configured Pi model with
`pi:` to try other providers. Pi runs with built-in tools and extension
discovery disabled. The [eval extension](pi-board.ts) connects only to the
same local board server. Pi authors default to a Claude Code Haiku reader.
Claude Code authors default to the same model as the author. Saved records
include the model IDs reported by the clients so aliases can be checked.

```sh
bun tests/evals/visual-kit/run.ts --candidate --model pi:PROVIDER/MODEL --reader haiku --out .cache/walkthrough/pi
```

To regrade saved responses without model calls, use the same authors, reader,
config, selection and repeat count. Replay scores the recorded guidance,
including when the candidate text has since changed.

```sh
bun tests/evals/visual-kit/run.ts --compare --replay .cache/walkthrough/trial
```

The command exits nonzero if a candidate fails. With neither `--compare` nor
`--candidate` it checks the current prompt across all scenarios unless filtered.

## Interpreting results

The [grader](walkthrough-grade.ts) checks four properties independently.

- **Interaction** requires different content in at least two locally selectable
  views. Different labels or wrappers around the same text do not count.
- **Read-only exploration** keeps practice separate from real questions and
  action buttons, including those in earlier accepted notes.
- **Evidence** applies only to source questions. An annotation must point to a
  supplied line. A short excerpt inside a case works.
- **Transfer** checks the reader's prediction and verifies that its quote
  occurs in the note. This measures a model's ability to apply the example.

The existing checks for acceptance within two attempts, concise chat and diagram
geometry still apply. The grader prescribes no title, case count, wording or
section order. Inspect `record.attempts`, `record.readerReply` and the final
note together. A quote can be genuine but irrelevant. The reader sees structured
content across all panes. Human comprehension, discoverability and phone layout
still need a visual review.
