# What Tend can learn from Orca

*Research 2026-08-25. Sources: github.com/stablyai/orca (MIT), onorca.dev/docs.
No Tend files were modified.*

## What Orca is, in five lines

1. An MIT-licensed Electron-class desktop ADE (macOS/Win/Linux, plus `orca serve` headless) whose **primary object is the git worktree**: every task gets its own worktree, its own agent terminal, its own browser tab, its own editor tabs.
2. It is **agent-agnostic by wrapping PTYs** — "if it runs in a terminal, it runs in Orca" (Claude Code, Codex, Cursor, pi, 30+); a Chat UI is a *view* over that terminal, not a protocol.
3. The desktop process is authoritative; **mobile (iOS/Android) pairs by code → device token** and reaches it over Orca Relay or LAN. Close the desktop, direct sessions die.
4. Around that spine it stacks surfaces: diff viewer + line annotations, per-worktree Chromium with a design-mode element picker, GitHub/Linear/Jira drawers, SSH/VPS worktrees, usage & rate-limit tracking, an unread-notification ledger.
5. Everything is scriptable through one CLI (`orca worktree|terminal|file|goto|snapshot|click|fill|emulator|automations|artifacts|skills`), which is also installable as an agent skill.

## Orca → Tend

| Orca feature | Tend today | Gap | Adopt? |
|---|---|---|---|
| Worktree as primary object; create dialog w/ issue link, auto branch name, guarded delete | Session is the primitive; `workers`/`prs`/`planner` prepare private clones, reclaim via `sessionLifecycle` | Tend's is deeper (hook refuses archive on failed reclaim) | **No** — worktrees stay userland |
| `.worktreeinclude` (copy) + `sharedDirectories` (symlink) + per-repo `orca.yaml` | Clone recipe lives in context code | No per-repo file for gitignored deps | **Maybe** — a convention, not a law |
| Fan one prompt across N agents, compare, merge winner | `workers` delegates N workers with model routes | No *same-prompt fan-out + compare + pick* | **Yes** — a context action + view, zero law change |
| Diff annotation: comment on a diff line, ship back to the agent | Tool cards render pi's `result.details.diff`; `prs` is a decision board | No line-anchored comment → agent round trip | **Yes** — `sessions.send` + a kit component |
| Attribution: which lines an agent wrote vs a human | Authorship stamped on every wire write | Not extended to code lines | **Maybe** — userland-shaped |
| Design mode: click an element → HTML + computed CSS + cropped screenshot + source line, into the prompt | Drawing Board planned (sketches as content; pi accepts images) | No browser, picker, or source-map hop | **Yes** — highest-value borrow |
| Per-worktree browser + profiles | None | Whole surface | **Maybe** — only as design mode's carrier |
| WebGL terminals, infinite splits, persistent scrollback | Terminals retired to `shells`; conversations replaced them | By design | **No** |
| Native GitHub/Linear/Jira drawers | `planner` and `prs` are contexts drawing their own boards | Tend better by law: contexts author their boards | **No** |
| SSH worktrees, `orca serve`, cloud VMs, port forwarding | Remote daemons on declared machines; same binary/wire; the ssh tunnel *is* the credential | Tend is ahead — no hub | **No** |
| Mobile: pairing code → device token, Relay or LAN, desktop authoritative | Mobile plan = daemon-served PWA, device-token credential, second renderer | Convergent; Tend's is stronger (daemon, not app, authoritative) | **No** (validation only) |
| Notifications: chip + header bell unread count + Dock badge + mark-unread + click-jumps-to-pane | Attention chips; mail `{revision,count}`; read cursor client-owned | No unread ledger, Dock badge, or mark-unread | **Maybe** — bends the mail law (Q3) |
| Usage & rate-limit tracking, account switching | Per-conversation header `ctx k · % · $cost · cache %` | No fleet-wide roll-up, no account switch | **Maybe** — roll-up is free from existing facts |
| CLI: every workflow scriptable, installable as an agent skill | Daemon sidecar CLI covers a subset | No CLI projection of the full catalogue | **Yes** — cheapest big win |
| Agent hibernation, session restore, history | `resting`/`revive` resumes the pi session whole; archive/restore w/ hooks | Tend is ahead | **No** |
| Computer use, iOS-simulator control | None | Whole surface | **No** — scope creep |
| Artifacts share/publish; skills registry over MCP | None | — | **No** |

## Top five worth adopting

**1. A full-surface `tend` CLI from the descriptor catalogue. (S — daemon/SDK)**
The catalogue is already read twice (agent tools, app affordances). Read it a third time: `tend spawn`, `tend send`, `tend draw`, `tend action <ctx> <name> --json`, plus the two reads. Orca's lesson is that a scriptable outside surface makes cron jobs, shell aliases, and *other* agents first-class callers. **Law:** none bent — "projections never fork behavior" is exactly this. Ship it as a pi skill, the way Orca does.

**2. Diff annotations that ride mail. (M — `tend/ui` kit + `prs`/`workers` contexts)**
A line-anchored comment buffer over a tool card's diff or a PR file; "Send" composes one mail body (`file:line` + quote + note). No new verb, no new wire shape. **Law:** none bent — but it needs a *kit* component so the review-ish contexts stop reinventing it (the ui-reimagine diagnosis, verbatim).

**3. Design mode. (L — native shell + composer attachment path)**
Click an element in a preview window; capture outerHTML, computed CSS, a cropped screenshot, and (with source maps) file:line; drop it into the composer as one attachment. pi's prompt already takes images. **Law to rule on:** the native shell owns window + PTY only today; a browser is a new native surface and Tend has no "preview" noun. Bends nothing alternative: a *context* that spawns headless Chromium and draws the picker into its region.

**4. Same-prompt fan-out with a compare rail. (M — the `workers` context)**
`workers` already delegates N workers with model routes and Tend-owned clones. Add `fan-out { prompt, n, models[] }` spawning N conversations from one prompt, and a region view landing them side by side with `+N −M` per clone and a "keep this one" that archives the losers through the existing reclaim hook. **Law:** none bent — this is context configuration, which is the point.

**5. A fleet usage roll-up. (S — view over facts Tend already has)**
The chat header already computes `$cost`, `ctx %`, `cache %` per conversation. Sum them into a `toolwrights` region draw: spend today, per context, per model. **Law:** none — pure read.

## Not to adopt, and why

- **Terminal splits / WebGL / scrollback.** Tend spent an arc moving *away* from terminals to conversations; terminal chrome walks it back. `shells` is the correct residue.
- **Native GitHub/Linear/Jira drawers.** Contexts author their own boards. A built-in drawer is Tend deciding what a PR looks like — the exact freedom the law protects.
- **Agent-agnosticism via PTY wrapping.** Orca's chat parses a terminal; Tend's is `pi --mode rpc`, snapshots authoritative. Thirty CLIs means regressing to lossy pty+parse — researched and rejected.
- **Worktree as primary object.** Concrete, but it forces every feature to be worktree-scoped. Tend's session/context pair covers shells, planners, non-repo work too.
- **Computer use, emulator control, artifact publishing, skills registry.** Adjacent products, not Tend.
- **A cloud relay.** Orca Relay needs an Orca account. Tend's mobile plan is a daemon-served PWA on the user's own path — don't trade that for someone else's server.

## Open questions for Brian

**Q1 — Where does design mode live?**
(a) Native shell owns a preview window (fastest loop, new native surface, new noun);
(b) a template context spawns headless Chromium and draws the picker into its region (bends no law, slower, more moving parts);
(c) not now — the Drawing Board covers enough of the intent.

**Q2 — Does the fan-out compare rail belong in `workers`, or is it a new template context?**
(a) an action + view on `workers` (no new context, but `workers` grows a second job);
(b) a new `arena` template context (a clean proof of a visual claim, per §13, but a fifth context to maintain).

**Q3 — Is "unread" a snapshot fact or client presentation?**
The mail law says the read cursor is receiver/client-owned, never a shared write — which forbids a badge that agrees across renderers. (a) keep it client-owned, accept per-renderer unread; (b) a per-session `seenRevision` write so desktop and mobile agree (new verb, or a field on `configure`); (c) derive a weaker fleet-level "needs you" count from existing attention facts only.

**Q4 — Do diff annotations get their own mail shape?**
(a) plain mail body with a `file:line` convention (no wire change, agents must parse);
(b) a structured `send` payload field (a wire pin, but agents get it typed).

**Q5 — Does the CLI get the user's full reach or a scoped token?**
(a) full user reach (it runs on the user-private socket, so this is consistent with "a call without a token is the user");
(b) a mintable scoped token, so cron jobs and third parties can be narrower than Brian.
