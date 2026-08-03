# Map: two value props — say them, then make prop 1 daily-driver real

Label: wayfinder:map
Charted: 2026-07-31, from the approved plan (question round + 3 design agents).

## Destination

Brian uses Tend daily for real work. Both value propositions — (1) a UI for
workflows, (2) agent↔human visual communication — are stated on the README, in
the code, and on the landing page; prop 1 is hardened (sessions survive
restarts, upgrades are painless, watchers are visible, ad-hoc contexts are
light); prop 2 is deferred and sits behind a settings flag.

## Notes

- **This map carries execution** (explicit override of wayfinder's plan-only
  default, per Brian: "use it to get where we want to get"). Most tickets are
  `task` slices of the approved build plan; the big decisions are already
  resolved (tickets 01–03).
- **Operating model (Brian, 2026-07-31): subagents are the sessions.** The main
  conversation drives the map and spawns **one subagent per ticket** (Opus
  implements, Fable orchestrates + reviews). Each subagent: resume from the
  latest `tend/tmp/handoff-two-props-*.md` (ticket spec alone if none), claim
  the ticket (`Status: claimed`), implement to green, commit, resolve the
  ticket (`## Answer` + `Status: resolved` + map Decisions-so-far pointer),
  then write the next handoff (`tend/tmp/handoff-two-props-<next>.md`).
  **A subagent never makes a new decision** — anything beyond the ticket's
  spec returns to the main conversation as an open question for Brian; key
  user-facing copy is reported verbatim for his veto.
- Work happens in the worktree `/Users/brianmeier/dev/tend-wt-canvas/tend`,
  branch `claude/two-props-daily-driver` (branched off the frozen canvas
  checkpoint `claude/shared-canvas-poc` @ `045cbd4f`). **Never push.**
- Gates per landing step: `bun test` (835 as of ticket 06 — the count grows per
  ticket; judge by `0 fail`, never chase totals), `bun run check-types`;
  Rust-touching steps add `bun run build:sidecar && bun run build && cargo test`
  (97, from `src-tauri/`). Conventional commits in the repo's hand-voice style,
  ending `Co-Authored-By: Claude Fable 5 <noreply@anthropic.com>`.
- Preferred order: 04 → 05 → 06 → 07 → 08 → 09 → 10 → 11 (only 04→05 and 10→11
  are hard edges), then 13 (builder program = user config, chartered
  2026-08-01); 12 (hero animation) is unordered polish. One ticket per
  subagent; installs needed the TERM-old-daemon ritual until ticket 09 landed
  (now: just quit the old app first).
- The two-prop framing must reconcile with doctrine everywhere it's stated:
  *Tend renders your workflow; it never defines one* (core-direction: "workflows
  are user configuration, never Tend product concepts"; board-api §0 bans
  workflow vocabulary in the protocol).
- Companion doc: the approved plan at
  `~/.claude/plans/federated-skipping-badger.md` (tickets are self-contained;
  the plan adds narrative).

## Decisions so far

- [01 — Landing leads with workflows](issues/01-landing-lead.md) — restructure:
  hero + early sections tell prop 1; the board becomes a later act (craft kept).
- [02 — Board flag now, board-scoped](issues/02-board-flag-scope.md) — settings
  flag hides the shared board + board agent tools; presentation strips, intake,
  statuses, generic artifacts stay.
- [03 — All four daily-driver frictions in scope](issues/03-daily-driver-frictions.md)
  — session revival, painless upgrades, lightweight ad-hoc contexts, watcher
  durability/visibility.
- [04 — Say it: README, code strings, docs](issues/04-say-it-readme-code-docs.md)
  — one framing now carried by README, CONTEXT, core-direction, AGENTS, six
  code strings and the Context Builder's opening line: Tend renders the
  workflow its user wrote, and is where that work's agents and their person
  see each other.
- [05 — Landing restructure: workflow-led](issues/05-landing-restructure.md) —
  the page now opens "You write the workflow. Tend gives it a screen." and
  spends two sections on contexts, a session moving, take-over and daemon
  persistence before the board's act; the CLI, session-link and Pi-required
  claims are gone.
- [06 — Sessions survive restarts](issues/06-session-revival.md) — the record
  keeps the launch it was created from (pre-capability-env) and `revive`
  restarts the same session in place, writing nothing; clearing the Zellij
  corpse first is load-bearing, not hygiene — attaching over one resurrects a
  suspended pane and runs nothing (verified against zellij 0.44.3).
- [07 — Contexts-dir backup hazard](issues/07-contexts-dir-hazard.md) — context
  discovery skips directories starting with `.` or containing `.bak`
  (case-insensitive), so a backup kept inside the contexts directory stops
  duplicating every id at once; duplicate-id handling untouched, and a name like
  `workers-backup` is still a context someone meant.
- [08 — Board flag, board-scoped](issues/08-board-flag.md) — `boardEnabled:
  false` in settings.json is the whole toggle (no Settings UI, and a default-on
  file omits the key so a downgrade still reads it); the renderer gates by
  dropping the board artifact from what a session has written, so chips, window
  column and auto-reveal collapse together, and the pi extension simply never
  registers `board_update`/`board_look` — intake, presentation, statuses and
  `tend_render_artifact` untouched. *(Default and Settings-UI call reversed by
  [14](issues/14-board-default-off-experimental.md).)*
- [09 — Painless upgrades](issues/09-upgrade-handshake.md) — the probe now acts
  on the build id it always decoded: a daemon of another build (or one too old
  to name one) is retired through its pid lock — TERM, then KILL — and replaced,
  once per mismatch, with the socket rather than the process table as the
  verdict, so a daemon that keeps answering is still adopted; homes are joined
  skew and all, because a daemon on someone else's box is not this shell's to
  end; and TERM now interrupts the sidecar's fiber, so the socket and lock it
  used to leave behind actually go away.

- [10 — Watcher durability + visibility](issues/10-watcher-durability.md) —
  `toolkit.run(effect, { label })` and a failure queue that carries the cause's
  first line, so a dead behavior says which one it was and why
  (`poll pull requests: gh auth token expired`) on the issue `detail` rail the
  renderer already had; and `supervisedLoop` on the `tend` surface so an author
  no longer has to choose between a context that dies on one bad poll and a
  `catchAll` that hides every one — defects escape, weather backs off (doubling
  to 8× or five minutes, never under the interval), health is reported only when
  it changes, and `giveUpAfter` hands the last error back to core. The three pr
  watchers adopted it; watcher stays a userland word.

- [11 — Lightweight ad-hoc contexts](issues/11-adhoc-starter-types.md) — a
  one-off context is a copy, not a design: `examples/contexts/starter` is one
  command and one button opening the same plain login shell, installed with
  `cp -R` because a scaffold guesses at the decision the author was about to
  make; `scripts/install-context-types.ts` writes a marker-guarded `tsconfig`
  and a types-only `node_modules` *beside* `contexts/`, with the `tend` package
  generated by declaration emit off `src/context-surface.ts` so the names an
  author may import and the names the daemon injects stay one list read twice;
  shared launch plumbing stays docs-only (`~/.config/tend/profiles/`, reached by
  relative import — no registry, no manifest, no launch helpers on the `tend`
  surface); and the Context Builder now sizes the job before it designs one,
  spending three questions and a copy on the small ones.

- [13 — The builder's program is user configuration](issues/13-builder-program-is-config.md)
  — the Context Builder starts the program written at
  `<profiles>/context-builder/tend.builder.ts` — the sibling of the contexts
  directory, derived rather than configured, loaded per builder start through
  the same bundler a context is built by, so installing one needs no restart —
  and starts nothing at all otherwise: "No Context Builder program is
  installed." and "The Context Builder program could not be loaded." are two
  codes because they are two jobs, and there is no compiled-in fallback behind
  either. The sidecar's `examples/` import and core's `piContextBuilderAdapter`
  are gone, `examples/profiles/context-builder` is the `cp -R` that restores
  pi, and `src/core-imports.test.ts` pins that no shipped file imports from
  `examples/` again.

- [12 — Animated session hand-off in the hero](issues/12-hero-handoff-animation.md)
  — the page's central claim stops being only a sentence: in the hero mockup
  `Checkout implementation` says *done here — passing it to review*, lifts out
  of Workers leaving an open slot, crosses the canvas drawing its path, and
  lands in PR Reviewers as the same card — same title, same agent, same
  `Running` stamp — while the counts move with the event and the floating
  session window's breadcrumb turns from `Workers /` to `PR Reviewers /`, which
  is what proves the thing that moved is the thing still running; no state
  changes and no stamp is invented, because what transfers is control, not
  work. Reduced motion and stacked columns hold the rest state, the way every
  other animation on that page goes quiet.

- [14 — The board defaults off and calls itself experimental](issues/14-board-default-off-experimental.md)
  — prop 2's resting position flips: `boardEnabled` absent means **off** in the
  Rust settings (the serde default omits *false* and writes `true`), in the
  renderer's `decodeNativeSettings` (which now resolves the default at the
  decode boundary rather than handing readers an ambiguous key), and in the pi
  extension — where a settings file it cannot even read now leaves the board
  tools unregistered, because an unreadable file must not hand an agent an
  experimental surface. 08's file-only call is reversed: there is one checkbox
  at the foot of the Settings dialog reading **Shared board (experimental)**,
  and `readSettingsForm` reads it instead of carrying the draft's value
  through. Nothing migrates anyone's settings.json — a file with no key just
  goes dark on the next build.

- [15 — Simplify the app: hand voice retreats to the agent](issues/15-simplify-app-design.md)
  — Brian, with a screenshot of the live app: the sketch went too far and got
  hard to read. The hand keeps exactly three homes — the agent's own session
  line, the wordmark, and the board's drawn marks — and every configured
  surface prints: margin notes in firm small sans with their tone, stamps as
  one straight chip recipe (unreachable joined the family), authored buttons
  as real buttons with the freehand SVG frame deleted, checkboxes as clean
  squares. The rule inverted at its root: `canvasMarkVoice` sketches only
  elements stamped `author: "agent"`, so context-authored presentation prints
  by definition. Implemented by Fable inline (Brian: no Opus for design).

- [16 — The landing shows what a fresh install shows](issues/16-align-landing-with-app.md)
  — the hero drops every board surface (chips, peek, "full board ↗" — the
  keep-the-peek call was superseded by 14's default flip), its chrome mirrors
  15's app one-for-one, ticket 12's mover flies without its board chip, §03
  says the redrawn line (the app prints, the agent's words handwrite) and §04
  discloses the board as experimental and off by default. The page's own
  narrative margin notes stay hand — there the page is the narrator, not the
  app.

- [17 — Limitless session presentation](issues/17-limitless-session-presentation.md)
  — Brian, in two rounds, threw out the answer the findings had earned: the gap
  is real (the outside world is session-granular, a context's authoring surface
  is region-granular) but a group/rank/depth/marks vocabulary is an interface
  coupled to the examples that prompted it. *"The context just allows the user
  to render whatever and the Tend SDK provides the primities."* Then, bigger:
  *"something closer to a React Library that provides components… the user is
  given the current view as the default view but is free to pass a custom one.
  FULL LIBERTY!"* — and `presentation.text`, dormant since it was written,
  retires. Chartered as 18.

- [18 — The context view library](issues/18-session-annotations.md) — a context
  may ship `tend.view.tsx` beside its `tend.context.ts` and own its region's
  interior; absent leaves today's rendering, which is now *itself* built from
  the exported components, so parity is by construction and the renderer suite
  is what proves it. `tend/ui` hands over the furniture the region was always
  made of — the session anatomy, the region titles and notes, the authored
  strip, the form family, `Chip` and `Stamp`, `useContextView()` and
  `useActions()` — and deliberately no `Handwritten`: the hand is the agent's
  own line, and a view importing one is told so by the bundler. The wire
  carries dumb uncapped JSON (`setPresentation({ data })`) that Tend never
  looks inside, and `presentation.text` is gone from both sides with no shim.
  The daemon bundles the view browser-target per fingerprint with React and the
  library external — read off global symbols, the idiom `effect` and `tend`
  already arrive by — and serves it at `GET /v1/contexts/:id/view`; the
  renderer imports it from a blob URL, which cost the CSP exactly
  `script-src 'self' blob:` rather than the `'unsafe-inline'` an import map
  would have. Every failure lands in one place — build, load or render, labeled,
  over the default view — and a broken *view* never takes the context down with
  it. *(Supersedes the annotation channel proposed in 17: what survives of
  group/rank/depth/marks is props on components, where that vocabulary always
  belonged.)*
- [19 — Truly limitless, walked and proven](issues/19-limitless-proof.md) — the
  three chartered scenarios all pass through the shipped surface with every
  meaningful word staying in userland: a planner example groups sessions by a
  labeled-simulated Linear feed's own projects in the feed's own order;
  Brian's installed pr-babysitters reads branches and check rollups off the
  `gh` call it already made, computes stacks in userland and draws lanes,
  indents and `└ on #N` connective print, with red CI in the exact stamp
  geometry "needs you" wears; reviewers publishes each session's assignment
  from where it is born. Live on the daemon — view bundles compiled and
  served, 941/0 and three tsc projects green. One (b) fix shipped for veto:
  `AwayNote`, the reconnect note a custom view previously lost silently. Two
  (c) seams written, not built, for Brian: context data cannot reach the
  attention model (a red check can never ring past the region's edge — make
  that doctrine or add a per-session attention channel on the presentation),
  and `setPresentation` is unreachable from commands/arrival handlers
  (reviewers had to stash setup's publisher — the pattern `companion`'s
  promotion into the runtime toolkit ended).

**Every ticket on this map is resolved.** The route as originally charted is
walked — 04 → 11, and with them the four daily-driver frictions of ticket 03 —
13 was chartered and closed the same day 11 landed, 12, the unordered landing
polish, is done, 14 arrived out of the 0.1.2 smoke round to move prop 2's
resting position to off, 15/16, the design simplification Brian called from
daily use, are done and installed at 0.1.4, and 17/18 answered the
session-presentation audit by handing the region itself over: a context may now
draw its own. Open: nothing —
[ticket 19](issues/19-limitless-proof.md) closed the map: all three
outside-world scenarios proved expressible, two installed live at 0.1.7.
**This map's arc is over.** The gaps 19 ledgered grew, through one long
alignment conversation, into a re-founding: `docs/five-verbs.md` is the new
law, and the next arc is demolition-then-rebuild at
`.scratch/fresh-canvas/map.md` on branch `claude/fresh-canvas` (this branch
stays frozen at `da96f33b` as the checkpoint the installed 0.1.7 was built
from).

## Not yet specified

- **Public-build shape.** If/when a public Tend build is real: distribution,
  whether `tend_render_artifact`'s `canvas` component type must also gate (zero
  drawing surfaces), Settings-UI toggle. Sharpens only when a public build is
  actually near.
- **What daily use reveals.** Once Brian runs Tend daily (post 06–11), the
  feel-test findings become new tickets — unmeasurable until the frictions fall.
- *(graduated 2026-08-01: the session-movement animation question became
  [ticket 12](issues/12-hero-handoff-animation.md) — Brian wants the motion.)*

## Out of scope

- **Session-refs implementation** — prop 2 is deferred; the exploration brief
  (`docs/canvas-session-refs-brief.md`) stays parked pending Brian's §5 answers.
- **Auto-revive on boot** — re-running user programs unprompted is spooky;
  revival is a per-card gesture (ticket 06).
- **Watcher-health / status persistence across restarts** — live claims would be
  lies after a restart; fresh start is honest (ticket 10 rationale).
- **Package management in the contexts dir** — types are vendored files Tend
  owns; dependency management is a different product (ticket 11 rationale).
- **Linear/GitHub tracker** — Brian chose local markdown tickets.
