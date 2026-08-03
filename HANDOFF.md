# Tend handoff — 2026-08-03

**The law and the plan are one file: [`docs/rebuild-plan.md`](docs/rebuild-plan.md).
Read it before anything.** This handoff carries everything that is
deliberately NOT in it — process, state, and the review in flight — so a
new session continues with full context.

## Where things stand

- Branch `claude/fresh-canvas`, tree clean. Demolition is complete: the
  tree is `ui/` (whole) + `src-tauri/` (whole) + a 4-file `src/` with a
  stub daemon. Gates: **332 bun / 0 fail · 67 cargo / 0 fail · tsc clean ·
  the app builds and opens to an empty canvas** (intended, not a defect).
- The installed **0.1.7** app (built from the archive branch) keeps
  daily-driving Brian's work. `~/.config/tend/` is OUT OF BOUNDS; no
  installs until the daily-driver cutover ships.
- Archive: `claude/two-props-daily-driver` @ `da96f33b` = the full
  pre-demolition tree. Salvage from it deliberately (plan §13); read it
  for archaeology; never touch the branch.

## The review in flight

Brian is reading the plan in Zed, section by section, and correcting the
framing until it is exactly his idea. **The rhythm: he critiques → fix the
plan → commit → he reloads.** Every correction so far became a rule —
apply them to any new text before he has to:

- The plan states only what we want: **no history, no reasons, no
  rejected alternatives, no negative-space framing** ("talks a lot about
  what Tend is not… let's not add unnecessary context").
- **No coupling to examples; interfaces over implementations** (terminal
  adapters are user-side code; "Tend's own code holds no privileged
  implementation of anything a user could implement").
- **No defaults** ("default params are in a lot of cases a smell") —
  machine and terminal are always written.
- **No invented kinds** ("Satellite" was deleted: daemons have roles, not
  types).
- **shadcn = the distribution model only** — `tend/ui` is Tend's own
  design system; users are handed full code, never a props-only API.
- **The wire is RPC in substance; HTTP is only the framing** — kill any
  REST reading on sight.

The second fresh-eyes pass ran 2026-08-03 (36 questions over the whole
plan) and its answers are folded. Brian ruled three on the spot: **the
law is now SIX verbs** (revive joined it), draws persist across daemon
restarts (the writer writes through to the state directory), and
component source lands in the user's config only by an explicit copy
act. A fourth closed 2026-08-03: the word "capability" is **retired** —
it read as "what something can do" to every cold reader, so the
glossary entry is now **Credential** (same modeling: socket path +
session-scoped token, injected at spawn), and §4's powers-sense uses
stay reworded plain ("a new power", "a section").

The §14 resolution round (2026-08-03) closed almost everything: the
command `input` language is a **JSON Schema subset** (spec in §6 —
shorthand or object nodes, `optional?`, `enum`, arrays, nested objects,
nothing else); the default card's `DefaultCardDraw` is **pinned in §9
now** (title / chips / tone, either slot, agent's in the hand); the
terminal stays **inside the machine config**; the daily driver ships
as **0.1.0**
(Brian's inline edit — not 0.2.0; the handshake judges by inequality so
it still retires 0.1.7); **one-file authoring is dropped entirely**, not
parked; and the `Tend<Region = unknown, Card = unknown>` type-parameter
defaults **stay** (absence states a fact — no declared shapes IS
unknown). The snapshot shape closed last: Brian asked how
`terminal: "zellij"` works for arbitrary terminals; the answer (the
adapter's self-declared `Terminal.id`, compared never interpreted) is
written into §7/§10 and annotated in the snapshot block itself, and he
approved. **§14 is retired — the plan states "Everything in it is
decided," and it is.**

Fresh-eyes round 3 (2026-08-03, over the finished plan) asked 42
questions; all are folded. Brian ruled three: **the user's draws land
in the context's slot** (two slots stay two; the user speaks in their
context's voice); **closures run concurrently** (only the loop never
overlaps itself); and **the cutover is a fresh start that deletes
`~/.config/tend/` whole** — contexts written new, empty state document,
0.1.7's zellij universe wound down by hand once. That last one amends
the standing constraint: the config dir is out of bounds UNTIL the
cutover, where it is deliberately wiped.

A final operational re-ruling (2026-08-03): **Fable 5 builds the
rebuild — not Opus subagents** — and the plan states requirements, not
an order: §13 is renamed "The build — requirements, not an order," the
M0–M5 ordinals are gone, and the builder sequences the work itself,
test-driving wherever tests can lead. Prescribing order and process
from the planning side is exactly what Brian said can backfire. Notable pins from the fold, flagged for
Brian's veto-eye: credential env names `TEND_SOCKET` /
`TEND_SESSION_TOKEN`; the frame-kind list and its re-derivation order;
`host.sync` / `host.activate` / `tools` procedure names; the devbox
stated as `dev-brian`, linux x64.

## Operating model (Brian-set, unchanged)

- **Fable orchestrates, reviews, consults; Brian vetoes every decision
  and every user-facing word.** For the rebuild itself Brian ruled:
  **Fable 5 implements — not Opus subagents** — deciding its own build
  order, TDD-leaning. Align before building — never build on a framing
  he hasn't confirmed. When he answers a question with his own third
  option, his words go into the plan near-verbatim.
- **The fresh-eyes trick works**: three no-context Fable passes ran —
  29 questions (glossary), 36 (whole plan), 42 (finished plan, all
  2026-08-03) — all folded. If the Agent tool's pane spawn dies ("fork
  failed: Device not configured"), the working fallback is headless
  `claude -p --model claude-fable-5` run from the scratchpad dir.
- Decision rounds via structured questions with a recommendation first.

## Session-learned rules (beyond plan §12)

- Absolute paths everywhere (a zoxide shim resets cwd between commands).
  Never push. `rm -rf` is hook-blocked — `git rm -r` removes directories.
  Conventional hand-voice commits ending
  `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- **Commit with explicit pathspec** (`git commit <paths> -m …`) whenever a
  subagent shares the worktree — a bare `git commit` sweeps their staged
  files into your commit (it happened once, harmlessly: `234ee817`).
- `bun test` from the worktree root; judge by 0 fail, never totals; one
  hung test file poisons every later file.
- Memory: `tend-five-verbs-fresh-canvas` is the arc's memory file — keep
  it current when direction changes.

## Next steps, in order

1. **The rebuild begins in a brand-new session** whose only inputs
   are `docs/rebuild-plan.md` and the tree. **Fable 5 builds it** —
   chartering its own tickets, sequencing them itself, test-driving
   wherever tests can lead — and Brian vetoes. The planning session
   does not implement — that separation is deliberate.
