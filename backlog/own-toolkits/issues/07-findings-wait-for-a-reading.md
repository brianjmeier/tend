ID: OWN-07
Status: needs-triage
Type: task
Created: 2026-11-20
Spec: [Your own toolkits](../spec.md), built by [the plan](../plan.md)

# Comments and threads wait for a cheap reading before the Fixer is woken

**Why**: `pr.owes` makes a debt of every comment since the head and every unresolved thread, and the Fixer's listener mails each to the Fixer, so its model wakes for all of them. Whether a comment asks for a change is judgement, and it does not need that model.

**What**: A `pr` setting, read first. With it on, comments and threads come back from `pr.owes` as unread, not as debts. A Tendy in a new role, the reader, has two tools: `pr.unread` gives the next one (the reviewer, the place, their words) and `pr.judge` records `needs-change`, `needs-answer` or `nothing` with one sentence. A judged finding becomes a debt or is moved aside. The Fixer's own listener then tells the Fixer as it does today. The reader never names a Tendy and has no tool that could.

**How**: Verdicts are kept on the pull request's record, beside its claim. The Fixer starts the reader beside itself, once, when its pull request has something unread, and the reader's listener mails the reader when there is more. The reader runs on a cheap model by a ladder that serves its role. Tests: a verdict reaches the holder though the reader's input never held its name; told once per head; `nothing` wakes no one; a finding judged after its holder ended.

**Ref**: `toolkits/pr/owes.ts:42`, `toolkits/pr/record.ts:35`, `toolkits/pr/rulings.ts`, `roles/fixer/index.ts:90`, `apps/daemon/src/models/routing.ts:84`.

## Comments

- 2026-11-22: the reader's two tools are a part the `pr` toolkit hands to the reader it starts, so the `reader` role holds no tool of its own and no other Tendy is listed them. PR-2 in the plan.
- 2026-11-22: PR-1 is built without its setting: `pr.readFirst` is declared with the reader, PR-2, since with it on and no reader every comment stayed unread for good.
- 2026-11-24: PR-2 is built, reviewed by an agent that did not build it, fixed, and on `main`. With `pr.readFirst` on, a Fixer's unread findings are read by one reader inside its garden, which judges only the finding it was last shown; a finding not read in ten minutes is owed unread. The setting is off unless turned on. Left: the reader still holds its program's own tools behind Safety, so the setting is not yet recommended.
