# UPK-185 — PR comments: quieter leaves, a loading phrase and a sign-off that change each time, and no "(running as @brian)"

ID: UPK-185
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-278 (report 161). Tend's progress comment on get-theo-ai/monorepo#4136 put 🌿 on every one of 10 step lines, five of them "skipped", so the leaf said nothing. "Write the review: filed" repeated the header. The header and the `༄🍃🍂` sign-off were the same fixed text on every comment, and "Tend (running as @brianjmeier)" repeated what GitHub already shows. Brian asked for fewer emoji, and for the running header and the sign-off to change each time, the way Tend's loading phrases do.

## What

- The voice is "Tend": `voiceOf` is gone, and lanes.ts's held and won't-re-review comments drop "(running as @me)". `voice.test.ts` refuses "running as" in every comment and station source.
- Only the header carries a leaf: 🌱 running, 🌿 finished (a posted review either way), 🍂 stopped, ☘️ waiting on Brian. Steps are plain text; steps to come are left to the tally. In the body 🍃 marks an experiment, 🍁 the mutation result, 🍂 a step that stopped (`outcome: "stopped: <why>"`). Steps not rerun (`not rerun:`, `skipped:`, `unchanged since`) fold into one "Not rerun, <reason>: …" line per reason, each keeping its own note. The done "Write the review" step is left to the header.
- `LOADING_PHRASES`, in the voice of the kit's leaf phrases but about reading code. The running header is "🌱 Tend is <phrase> in head <sha> · N of M steps", for review and fix runs. `phraseOf(head, edit)` picks it from the head and the comment's edit count (kept with the comment), so the same edit renders the same and the next one never repeats it.
- A finished comment (progress or posted review) ends with one line, "Bye for now, I'll <verb> away <sign-off>" (`closingOf`): a verb from `CLOSING_VERBS` and a sign-off from `SIGN_OFFS` (༄🍃, ༄🍂🍃, 🍃༄🍂, ༄˖°🍂, ༄🍃🍂), both picked from the comment's marker (a posted review: its close marker and effect id). A running comment has no closing line.
- Thread replies: `🌿 Fixed in`, `🌿 No change:`, `☘️ Asked @brian:`.
- `report-progress.md`, the review-pr skill's tend-mode.md (ai-sharing) and the PRs README describe the new rendering and outcomes.

Tests: `run-comment.test.ts` (one leaf on a finished comment, the folded line, phrase and sign-off picks, the four approved examples as goldens, consecutive edits), `voice.test.ts`, `reply-outcome.test.ts`, `progress-comment.test.ts`, `ticks.test.ts`.

## Comments

- Fixed in the commit that carries `R-278 · UPK-185`. A posted review whose GitHub response was lost just before the reload renders a different body now, so the next pass may not match it and post it again; only an effect pending across this reload is affected.
- Brian's addendum (the "Bye for now" closing line) landed as a second commit carrying `R-278 · UPK-185`, on top of f3d0249.
