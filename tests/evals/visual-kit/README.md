# Can the reader predict what happens next?

This eval separates two questions. Can Tend express a useful comparison with
existing controls? Does a Tendy choose a comparison that teaches the rule well
enough for someone to apply it to a new situation?

## Can someone understand a patch with the code covered?

Run the visual diff suite separately from the interactive rule walkthroughs.
It uses the same Agent role and native skill discovery. The reader must support
images. The live run also needs Bun WebView and a graphical session.

```sh
bun tests/evals/visual-kit/run.ts --live --id visual-diff- --reader haiku --out .cache/diff-trial
bun tests/evals/visual-kit/run.ts --id visual-diff- --reader haiku --replay .cache/diff-trial
```

The [three patches](visual-diffs.ts) come from Tend history. They change
formatter work on clean PRs, dispatch of stale reminders and the layout
of two versions on narrow boards. The author sees the patch and a natural
question. The outcome checks stay private.

1. **Picture.** Keep connected Diagram or Graph views from accepted notes.
   Isolate the drawings, retaining their pane labels. Drop code, paragraphs,
   captions, pins, actions and unreachable duplicate tabs. Mask code-like
   labels and copied changed lines. Lay out the reachable views together
   with the app renderer. The JPEG beside the trial JSON is the exact image
   the reader saw. A note without a connected drawing fails without a reader call.
2. **Understanding.** A fresh reader receives the image and questions only.
   Can they predict the old outcome, the changed outcome and a case that
   stays the same? Can they name the two ends of a real arrow that differs
   between views? Check `record.imageAnswer` to see their explanation.
3. **Support.** The drawing must come before the source. Separately check
   that a line annotation points at an actual addition or removal, matching
   the sign and content of the patch. Correct code cannot rescue a missing
   drawing.

The [grader](diff-grade.ts) accepts different routes across drawings or
both removed and added connections in one drawing. It deliberately targets
changes in paths and decisions. A different visual idiom such as a spatial
mockup needs its own check. Manually inspect the images and the reader's
reasoning. A guessed choice or an incidental arrow can still be right, and the
image isolates the diagrams rather than testing discoverability on the full board.

## Board components

```sh
bun test ./tests/evals/visual-kit
```

These offline tests prepare notes with the kit, render them and switch cases
with `Tabs`, `Compare` and `Branches`. They check that the visible outcome and
reason change locally while the shared evidence stays in view. They
also exercise the worked example in the [shipped skill](../../../toolkits/board/visual-kit.ts). The other [renderer fixtures](walkthrough.test.ts) stay private to the tests.

| Need                           | Try with the current kit                                                            | When to test a new primitive                                                          |
| ------------------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Explain what stays fixed       | Shared text, table or diagram                                                       | A reader has to track a selection across separate views.                              |
| Vary one fact                  | Tabs, comparisons or branches                                                       | Independent inputs must update a shared result without enumerating every combination. |
| Connect a decision to evidence | Show the supporting fact in the selected view or annotate the deciding line in Code | Changing the input should move a highlight in a separate source view.                 |

If an authored example works and the model misses it, start with the guidance.
If the reader cannot perform the intended interaction in an authored example,
capture that failure in the renderer tests before adding a component.

## Test the shipped Agent

Run from the repository root with the pinned Bun and [provider transport](../README.md) configured.

```sh
bun tests/evals/visual-kit/run.ts --live --id walkthrough- --reader haiku --out .cache/walkthrough/trial
```

The [Agent setup](../runner/role.ts) loads the shipped registry and uses the Agent's
actual launch guidance and skill files. Claude Code gets the Tend plugin.
Pi gets the same skills through its skill paths. The program lists the skills
and the model chooses which to open. No walkthrough text is added to the
system prompt. Check `record.launch`, `record.skillsRead` and `record.openedSkill`
to distinguish discovery failures from failures after reading the skill.

The [test server](mcp-server.ts) advertises the role's actual tool names,
descriptions and schemas. It runs board operations and selected supporting
tools against an in-memory garden. Calls outside that set are refused and
recorded in `record.blocked`. No real messages are sent. Shell and general
filesystem access are disabled. This tests a fresh role on sample data,
without an installed daemon, a live repository or personal garden changes.

The default walkthrough run starts five authors and up to four readers.
Use `--compare` to run a pair for each question. For compatibility, the file
labels are `current` for the control with visual-kit withheld and `candidate`
for the shipped Agent. Both have the same role instructions, tool descriptions
and questions. The control measures the effect of skill availability. It does
not reproduce an earlier release. Use `--candidate` as a shortcut for the
shipped walkthrough suite alone.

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

To check consistency,
hold the reader fixed with `--reader` and run each question in several fresh
sessions. Each repetition saves separate files. Use a fresh output directory
for each experiment. For a faster check, `--limit 2` selects the two code
questions in the walkthrough suite.

```sh
bun tests/evals/visual-kit/run.ts --live --candidate --model haiku --reader haiku --repeat 2 --out .cache/walkthrough/haiku
```

By default the author uses Claude Code. Prefix a configured Pi model with
`pi:` to try other providers. Pi runs with built-in tools and extension
discovery disabled. The [eval extension](../runner/pi.ts) connects only to the
same local board server. Pi authors default to a Claude Code Haiku reader.
Claude Code authors default to the same model as the author. Saved records
include the model IDs reported by the clients so aliases can be checked.

```sh
bun tests/evals/visual-kit/run.ts --live --candidate --model pi:PROVIDER/MODEL --reader haiku --out .cache/walkthrough/pi
```

For legacy visual groups, supply the original model, reader, config, selection and repeats. New recordings carry their own plan. Replay scores the recorded guidance,
including when the skill text has since changed.

```sh
bun tests/evals/visual-kit/run.ts --id walkthrough- --reader haiku --replay .cache/walkthrough/trial
```

The command exits nonzero if a shipped trial fails. Without a filter,
`--compare` or `--candidate`, it runs the entire visual-kit suite.

## Did it miss the skill or misuse it?

One request about a print shop is asked three ways. The brief and the checks
are the same each time.

| Id                | The request                                         | Group   |
| ----------------- | --------------------------------------------------- | ------- |
| `explain-natural` | A plain question                                    | natural |
| `explain-named`   | The same question, then "Use the visual-kit skill." | named   |
| `explain-noisy`   | An unrelated remark, then the same question         | noisy   |

```sh
bun tests/evals/run.ts --live --suite visual-kit --id explain- --repeat 5 --out .cache/evals/explain
```

The natural score is the one that counts, because people do not name skills.
The other two say why it is low.

- **Named passes, natural misses.** The skill works once it is open. Look at
  its description, which is what the model chooses from.
- **Both miss.** Compare the skill reads. If the skill was opened, look at
  what it says.
- **Noisy misses, natural passes.** The remark drew the model away from the
  request.

The `control-` cases are the nearby requests where a board is not wanted.
The saved 0.0.20 trials replay from their own list, so the three `explain-`
cases leave those scores alone.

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

## What v2 adds

[The current rubric](v2.ts) keeps routing, geometry, chat, read-only
interaction and signed-line checks. Two independent reader sessions see
the identical JPEG and blind questions. Both must distinguish versions
on the same input, predict an unaffected case and trace a changed edge.
A separate reader sees only the patch and citations. Every claim needs
support, with verdicts tied to the exact reviewed input. Reader judgments
are fallible. Inspect disagreements before changing the skill.

The pipeline edit uses two actual turns in one session and checks that
the same card changed. Work cases have matching seeded variants.
A queued board Decision can be visible while a choice is pending. The
recorder does not assume a person answered or that a question was justified.
