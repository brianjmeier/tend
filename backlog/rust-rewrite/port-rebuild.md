# Port or rebuild: the decision record

Every feature of today's Tend has one verdict for the Rust rewrite. Brian
decided every row on 2026-10-28. Nobody re-decides these during the build: a
change to a row is a new ruling by Brian, written here.

Verdicts:

- **Port as is**: works and has no open known issue. Carry it over.
- **Port with fixes**: keep the behaviour, fix the named known issue while
  porting, test first.
- **Rebuild**: built new in the gardens model. Brian's five cards, plus the rows
  that ride them.
- **Drop**: removed.
- **Already decided**: settled in another rewrite doc. Listed so nobody re-opens
  it.

| Verdict | Rows |
|---|---|
| Port as is | 30 |
| Port with fixes | 31 |
| Rebuild | 5 cards + 7 rows |
| Drop | 15 |
| Already decided | 35 |

Related docs: [README.md "The model"](README.md#the-model-decided-by-brian-2026-10-28),
[gardens-build-plan.md](gardens-build-plan.md) (D-numbers are its §8),
[ports/prs.md](ports/prs.md), [ports/pantry.md](ports/pantry.md),
[ports/safety.md](ports/safety.md), [known-issues.md](known-issues.md) (KI-n and
KI-A to KI-F), [coverage-check.md](coverage-check.md).

Paths are relative to the repo root. `D/` is `apps/daemon/src/`. `C` is
`packages/tend/src/catalogue.ts`. `kit/` is `packages/kit/src/`, `renderer/` is
`packages/renderer/src/`. `lib/` and `stations/` are under
`examples/stations/brian/`, and `prs/` is `examples/stations/brian/stations/prs/`.
"Brian's list" marks the features Brian named himself.

## The core boundary

**Core is everything that is not a scarf, a tool or a rule.**

1. Is it a **tool** (a verb an agent or a rule calls), a **rule** (code that
   runs on an event and holds a wearer to something), or a **scarf** (a named
   set of both)? Then it is not core. Agents manage it, it lives in the shared
   library, and changing it never touches core.
2. Anything else is Tend core: the daemon, the wire and SDK, boards and
   templates, chat, sessions and transport, the gate, mobile, updates,
   performance.
3. **Clones (worktrees) and monitors are core.** Every Tendy has them.
4. **Working hours is not core.** It is a shared rule in Home that scarves use.
5. **Tend uses a program's own setup and is used by it, but never changes it.**
   This holds for Pi, Claude Code, Codex, OpenCode and any other program. Tend
   writes only its own state, such as the skills a scarf names, into each
   conversation's own folder.
6. Core code that names a scarf, a product (GitHub, Linear, Supabase, gcloud) or
   a workflow word (PR, ticket, lane, lead, review, fix) is a leak.
7. A core change made so one scarf can do something must add a capability a
   second scarf could use. If no second scarf could use it, it belongs in the
   scarf.

**Scarves are Rust, compiled into the daemon. There is no WASM.** Each scarf is
its own crate that uses only the SDK. A check fails any scarf change that
touches a core crate. A scarf change ships as a daemon update with a blue-green
handover: the new daemon starts and passes its health checks, then takes over
state from the old one. The old one keeps running if the new one fails. Only one
daemon writes state at a time. At launch the new daemon revives sessions;
adopting live ones comes later.

Default scarves ship with Tend and can be switched off or replaced: Builder,
Reviewer, Scout, Spec writer, Lander, GitHub, Pantry, Tunnels, Safety gate with
the Safety reviewer, Upkeep.

### Where core knows a station today

| Where | What it knows | Move to |
|---|---|---|
| `kit/rows.tsx:673-880` | `PrRow`, `LandingBar`, `LANDING_STEPS` = CI, Review, Rebase, Merge | A generic row with a stepped bar; PR words go to the GitHub and Lander scarves |
| `packages/protocol/src/station-view-surface.ts:157-246` | Allows `PrRow`, `LandingBar`, `Intake*`, `Carry*` in views | The catalog lists generic components only |
| `kit/panes.tsx:14` | A `"prs"` tab kind | A tab holds boards, not kinds (rebuild-windows) |
| `renderer/shell/SettingsPage.tsx:510` | Copy names Workers, Pull requests, Tunnels | Lists the installed scarves |
| `renderer/shell/s2-draws.generated.ts` | Unused Workers and PRs draws | Delete |
| `D/machines/machine-ssh.ts:61`, `D/machines/sign-in-watch.ts:22`, `native/…/google_cloud_authentication.rs` | gcloud error text and config folder | A devbox link adapter (Rebuild 5) |
| `packages/tend/src/handle.ts:957` | Log group kind `"git"`; subjects "pull requests" | Subjects typed by the reporting scarf |
| `packages/tend/src/agent-guidance.ts:187-324` | Presence text teaches shape drawing and a "review" board | Page guidance (Rebuild 1); scarf guidance in the scarf |
| `lib/workspace-checkout.ts`, `lib/clone-*.ts`, `stations/upkeep/clones.ts` | Clones live in station code (inverse leak: core lacks it) | Core worktrees (Rebuild 3) |
| `lib/worker-monitors.ts`, `lib/monitor-runtime.ts` | Only Workers can wake on a timer or condition | A core tool every Tendy has |
| `scripts/link-carried-setup.sh` via `.tend-carry` run lines | The carry rewires Pi's and Claude Code's setup on the devbox | Never: Tend uses a program's setup and never changes it |
| `lib/working-hours.ts:13` | Brian's hours in station config | A shared rule in Home, not core |
| `lib/finished-pr-archive.ts`, `lib/worker-retirement.ts` | Each station archives its own | Core lifecycle rule (Rebuild 2) |

The daemon itself names no station outside tests and migration fixtures.

## Port as is

| Id | Feature | Code | Decision |
|---|---|---|---|
| port-ssh | SSH: the half that works (Brian's list) | `D/machines/machine-ssh.ts` command runner, `resolveSshIdentity` :385, `remoteUserCommand` :476; `machine-provisioner.ts`; `remote-user-service*.ts`, `remote-daemon-plan.ts`, `remote-downgrade.ts`, `remote-update-hold.ts`; `home-mail.ts`; `remote-routing.ts`; `machine-files.ts`, `downloads.ts` | One-shot SSH work: run a command, provision and update the devbox daemon, carry files, route a session verb to its hosting machine, mail between homes. It retries cleanly. Keeps KI-6's rule that session verbs route to the hosting machine. |
| port-models | Model selection (Brian's list) | `kit/program-menu.tsx:223`, `kit/provider-model-menu.tsx`, `renderer/sessions/model-menu.tsx:40`; `D/conversations/agent-routing.ts`, `managed-model-discovery.ts`, `resting-model-catalog.ts`, `program-palette.ts` | Program, model and effort per conversation; the launch choice shown before a session exists; models read from Pi's catalog. A scarf never names a ladder: each of Home's ladders lists the scarves it serves (`serves`); a scarf is served by one ladder at most, and a scarf no ladder serves has no fallback (`docs/adr/2026-10-28-agent-routing-and-credentials.md`). |
| port-skills | Skills around tools (Brian's list) | `packages/tend/src/skills.ts`; `D/conversations/conversation-skills.ts`; `lib/caveman-skills.ts` | A scarf names its skills; Tend writes them where the running program reads them (Pi, Claude Code, Codex, OpenCode). The skills stay in the user's setup. |
| port-desk | Desk: files, editor, reveal | `kit/desk.tsx:73`, `kit/desk-files.tsx:60`, `kit/file-editor.tsx:385`, `sessions.reveal` | Becomes regions on the Agent board (D19). CodeMirror stays. |
| port-terminal | A session's terminal: attach | `D/sessions/terminal-attachments.ts:58`, `renderer/platform/TerminalAttachmentPanel.tsx:154` | Take over is gone (Brian, 2026-11-03): no press opens a terminal, and the daemon serves no attach. The widget is dxterm. What it is for waits on `drop-shells`. |
| port-session-verbs | Restart, abort, answer a program's dialog, configure | `C:737-817` | Plain session verbs. |
| port-attachments | Attachments and file drop | `renderer/sessions/attachments.ts:4` | 4 images, 8 files. The composer needs it for screenshots. |
| port-said | Said markers and mail rows | `D/conversations/conversation-state.ts:148`, `kit/chat.tsx:125` | Without them a rule's prompt reads as the person's own words. |
| port-slash | Chat slash commands | `renderer/chat/chat-session.ts:140` | reload, compact, continue. |
| port-downloads | Downloads and files.give | `C:1507`, `renderer/sessions/downloads.tsx:104` | Add a save path on the phone. |
| port-callsigns | Callsigns | `D/state/callsign.ts:41` | Word pairs like tidal-wren. |
| port-rename | Rename a session | `C:613` | Small and stable. |
| port-isolate | Saved code and the isolate | `C:1529-1571`, `D/isolate/isolate-runner.ts:25` | Agent code runs as the session, judged like its own calls. |
| port-peers | Peers by ref, mail among them, transcript reads | `C:1069-1149` | Agent-only reads. Stable. |
| port-answer | Answer by verb, answered-by stamp | `C:541`, `D/sessions/session-asks.ts:42` | "Answered by Tendy" fits the stamp. |
| port-askopen | Long ask fields and sign-in links | `C:567`, `D/sessions/sign-in-asks.ts:37` | Needed for "read the whole ask". |
| port-secret | Secret answers | `kit/secret-field.tsx:44` | Masked field on the ask card. |
| port-presence | Who is looking at a board | `D/sessions/board-presence.ts:166` | Agents read it ("Brian is looking"). |
| port-board-image | Read a board as an image | `D/boards/board-image.ts:14` | Agents check what they drew. Works on pages too. |
| port-keys | Keyboard map | `renderer/shell/keys.ts:40` | ⌘K, ⌘B, ⌘W, ⌘E, ⌘, all port; slice 7 plans only ⌘K and Esc. |
| port-appearance | Splash and light/dark preference | `renderer/shell/Opening.tsx:6`, `renderer/platform/appearance.ts:11` | Keep the system/light/dark setting. |
| port-accounts | Accounts and sign-in | `D/transport/procedures.ts:1524`, `renderer/shell/AccountSettings.tsx:44` | Claude and OpenAI sign-in in Settings. |
| port-memory | Memory floor | `C:1590`, `D/machines/memory-admission.ts:64` | Add the `memory.configure` write. |
| port-host-presses | Reload, restart and sync a machine | `D/transport/procedures.ts:1382-1631` | Buttons on Settings › Machines. |
| port-rollback | tend rollback | `apps/cli/src/rollback.ts` | CLI unchanged. |
| port-skew | Build skew check | `apps/desktop/src/tauri-client.ts:46` | The app refuses a daemon of another build. |
| port-pairing | Phone pairing | `native/tend-shell/src/mobile.rs:169`, `D/phone/phone-gateway.ts:71`, `D/phone/sealed-door.ts`, `relay-link.ts` | QR, relay, device keys, rekey; rules in `docs/mobile-connections.md`. Add `gateway.*`, `devices.*` to the catalogue. |
| port-phone-version | Phone matches the Mac's version | `apps/mobile/web/src/PairedRoot.tsx:187` | Build the phone app with every install. |
| port-phone-menu | Native edit menu on the phone | `apps/mobile/web/src/native-edit-menu.ts:30` | Small. |
| port-phone-release | Phone signing and release | `docs/releases.md:247` | TestFlight and APK. Needs a release slice before switch-over. |

## Port with fixes

| Id | Feature | Code | Fix while porting |
|---|---|---|---|
| fix-chat | Chat (Brian's list) | `D/conversations/conversation-host.ts`, `conversation-stream.ts`, `transport-client.ts`; `kit/chat.tsx`, `kit/conversation.tsx`; `renderer/sessions/Transcript.tsx:282-474` | All of it ports. KI-1: Stop is one turn state machine, not a latch. KI-9: long text travels as an attachment. KI-26: drafts survive a drop. KI-C: revive goes through the delivery path. KI-F: guidance reaches every program through one seam. The person's words go by `sessions.prompt`, not `sessions.send`. |
| fix-mail | Message transfer (Brian's list) | `D/sessions/session-mail.ts`, `mail-delivery.ts`; `D/conversations/message-delivery.ts`; `D/stations/station-requests.ts:101`; idempotency keys (690da8fc7) | KI-2: readiness is one enum, Ready, Wait or Gone. KI-A: an address is Session, Role or Person, parsed at the edge. KI-C and KI-9 as for chat. |
| fix-fallbacks | Fallbacks (Brian's list) | `D/conversations/agent-policy.ts:182` ladder; `agent-availability.ts`, `agent-probes.ts`, `model-limits.ts`; `sessions.landing` | KI-12: one landing record (requested, landed, reason, until) that every surface renders. Price caps go; ladders replace them. |
| fix-pr-fix | PR fixing (Brian's list) | `prs/obligations.ts`, `prs/briefs.ts` fix landing, `prs/ladder.ts`, `lib/babysit.ts`, `prs/comment-triage.ts`, `push.ts`, `squash.ts` | Shape in [ports/prs.md](ports/prs.md). KI-3: no empty success. KI-15: failures outside the worker's reach park, never count. KI-17: every PR moves or asks once (the main property test). KI-21, KI-B: one bad read degrades one item. |
| fix-pr-review | PR review (Brian's list) | `prs/briefs.ts` review and self-review landing, `prs/reviewer-rule.ts`, `lib/reviewer-requests.ts`, `lib/landing-judgment.ts`, `prs/held.tsx` | Reviewer scarf in the PR's garden; land or hold; self-review once at open ([ports/prs.md](ports/prs.md)). KI-18: each ruling is a declared setting. KI-19 with KI-5: every PR verb keeps owner-state scoping. |
| fix-pr-stack | Stacked PRs (Brian's list) | `lib/pr-restacks.ts` (`restacksOf`, bottom-up); self-review keeps a stacked draft a draft; rebase names its parent PR (0d4d494bb) | KI-16: restacks are told bottom-up, once per moved head, to the PR's Builder in its garden (leases are dropped). Worktrees give the rebase full history (Rebuild 3). |
| fix-board-overlap | Board overlap avoidance (Brian's list) | `packages/boards/src/board-layout.ts` (`createBoundsIndex` :30, `layoutBoardText` :68, arrow labels :415); `board-route.ts`; `renderer/boards/board-comment-layout.ts`; `drawing-layer.tsx` (af9a6535c) | Port only the pin and mark placement: comment pins and magic-tool marks never cover each other or what they point at. Drop the arrow router and text layout with the shapes. |
| fix-board-tools | Board tools (Brian's list) | `C:853` `board.patch`, `C:918` `board.read`, `C:937-1059` `board.comments.*`; `sessions.draw`, `sessions.reveal`; `D/boards/page-captures.ts`, `page-text.ts`, `page-source.ts` | Read, comments, image, reveal, page capture port. `board.patch` shape ops become "fill a region with a page"; a fill with no free region is refused, naming the regions it may use (D19). KI-25: a revision clash re-reads; a page never renders empty. |
| fix-comments | Board comments | `packages/boards/src/board-comments.ts`, `renderer/boards/BoardComments.tsx`, `comment-outbox.ts` | Pins, threads, resolve, drafts, outbox port. Anchors move from shapes to page elements (`data-board-*`). The magic tool's mark rides on the comment. |
| fix-pages | HTML pages on boards | `renderer/boards/HtmlShape.tsx:168`, `page-bridge-script.ts`, `packages/boards/src/page-policy.ts`, `native/…/page_capture.rs:95` | The one way an agent shows work (Rebuild 1). A page fills a region; no canvas around it. |
| fix-lifecycle | Spawn, revive, rest, keep alive | `C:368`, `C:410`, `C:631`, `C:653`; `D/bootstrap/boot-revive.ts:30`; `conversation-host.ts:2143` | KI-8: boot runs in written phases (hosting ready, revive, release); "stopped by the daemon" is its own state. KI-C. |
| fix-drafts | Composer drafts, stash, history, @mentions | `renderer/chat/chat-draft.ts:3`, `sessions/stash.ts:21`, `composer-keys.ts:72` | KI-26: half-typed text survives a dropped connection. |
| fix-open-asks | Open asks across machines | `packages/protocol/src/open-asks-wire.ts:5`, `D/transport/procedures.ts:1292` | Home's asks region reads it. Add `sessions.openAsks` to the catalogue so the wire generator sees it. |
| fix-withdraw-ask | Withdraw an ask; asker gone | `C:525`, `renderer/shell/QuestionsPage.tsx:218` | KI-26: every press on the card works or names why the asker is gone. |
| fix-ask-notices | Ask notices | `renderer/shell/AskNotices.tsx:28`, `apps/desktop/src/adapters/ask-notifier.ts:5` | In-app and macOS. KI-20: one notifier, deduped on subject and reason. |
| fix-filters | Filters saved per page | `D/state/page-filters.ts:56`, `kit/filters.ts:35` | KI-27: one primitive, saved by the daemon; no page draws its own. |
| fix-monitors | Monitors | `lib/worker-monitors.ts`, `lib/monitor-runtime.ts` | Wake at a time, on a schedule, on a condition, per PR head. Moves into core as a tool every Tendy has. KI-22; KI-E: the first check gets `previous: None` and runs when added. |
| fix-errands | One-off Workers | `stations/workers/station.ts:829` | An Errands garden with no end, made once, so design Q9 (no one-off chats) holds and the habit stays. |
| fix-backlog | Backlog over Linear | `stations/backlog/station.ts:689` | Becomes the garden rules that fill the plan grid's rows, plus the Spec writer scarf. KI-15, KI-18 (due-date asks only on projects the user leads), KI-B. |
| fix-lanes | Rules engine, revision loop, lanes | `lib/rules-engine/`, `lib/revision-loop/`, `lib/lanes/` | Into the rule runtime; the plan grid needs them. KI-15: "park on a condition" is an outcome next to success and failure. |
| fix-hours | Working hours | `lib/working-hours.ts:13` | Not core: a shared rule in Home that scarves use. Its setting shows in Home's settings like any rule's. |
| fix-settings | Settings that edit | `agents.policy`/`agents.configure` (`D/transport/procedures.ts:1466`); `accounts.*` :1524; `credentials.enter`; `stations.configure`; `memory.configure`; `updates.install`/`switch` | Slice 9 builds reads only; build the writes. KI-28: every press has a daemon verb. |
| fix-secrets | Credentials and secrets | `D/stations/station-credentials.ts:71`, `renderer/shell/CredentialSettings.tsx:25` | A scarf declares the secrets it needs; core stores them and Settings draws the form. |
| fix-gcloud | gcloud sign-in | `native/…/desktop/google_cloud_authentication.rs:14`; `D/machines/sign-in-watch.ts:22`; `machine-ssh.ts:61` | Today core parses gcloud's error text. Moves into the devbox link adapter; "signed out" is its own link state, never "reconnecting" (Rebuild 5). |
| fix-carried | Carried setup and context replacement | `D/stations/carried-tree.ts:90`, `D/machines/remote-carries.ts`, Pantry's `carries` (`pantry/settings.ts:21`), the setup's `.tend-carry`, `scripts/link-carried-setup.sh`, `stations/workers/replacement/` | Tend only uses a program's setup and never changes it. Carry only Tend-owned state (Home and garden settings, and scarf-named skills written per conversation). Syncing Pi, Claude Code, Codex and OpenCode on the devbox is the user's job. Context replacement is dropped. What still carries rides the bulk lane (Rebuild 5). |
| fix-phone-line | Phone line: seal, heartbeat, reconnect | `native/tend-shell/src/connection/seal.rs:83`, `connection/state.rs`, `renderer/client/phone-connection.ts:5` | Sound today (`docs/mobile-connections.md`). Share Rebuild 5's link states; resume streams from a revision, not a whole snapshot. |
| fix-reports | Reports and log groups | `D/reports/reports.ts:96`, `D/diagnostics/log-groups.ts:54` | Keep the group key and the fold rule. KI-10: a refusal is a typed answer, not an error. |
| fix-report-press | Report a problem | `reports.file` (`C`) | Agents file reports; the person has no press. Add a ⌘K verb that files one. |
| fix-cli | tend call, tend action, tend diagnose | `apps/cli/src/cli.ts:61,81` | Not ported: Brian's ruling 2026-11-02, D8 wins. |
| fix-mcp | tend mcp bridge and the Claude Code hook | `apps/cli/src/mcp.ts`, `apps/cli/src/hook.ts` | KI-F: presence through one seam every program renders. The bridge survives a daemon boot (47ff0fc08). |
| fix-grants | Grants | `C:1371-1404` | KI-4: tools derived per call from the scarf worn. KI-5: reach from owner state only. No mint, revoke or calls: Brian's ruling 2026-11-02. |

## Rebuild

Brian's five cards. Each is built new in the gardens model. The rows after them
ride the cards.

### 1. Boards become pages you comment on (rebuild-boards, Brian's list)

**Today.** An agent places shapes by coordinates with `board.patch` (`C:853`):
rectangles, arrows, text, Mermaid shapes and sandboxed HTML pages on a pan/zoom
SVG canvas (`renderer/boards/BoardCanvas.tsx`). `packages/boards/src` and
`renderer/boards` hold it up, including a large arrow router
(`board-route.ts`). The person draws with 12 tools (`kit/board.tsx:146`).

**Problem.** Agents draw basic figures badly; a drawing scorecard
(`drawing-scorecard.ts`) exists only to measure it. Briefs spend paragraphs
teaching layout (`prs/briefs.ts` `HELD_EXPLANATION` dictates four captioned
groups of shapes). The drawing tools are rarely used.

**New shape.** An agent fills a region its template declares with an HTML page
or markdown. Mermaid may appear inside a page, rendered by merman. This fits
D19: fitted regions, no canvas. The person comments on a page element, like
Claude artifacts: pins, threads, resolve, drafts. Anchors are page elements
(`data-board-*`), not shapes. The magic tool is Smart draw (tool `smart`, key
S; `recognizeSmartStroke`, `renderer/boards/pen.ts:369`): a freehand stroke
becomes an arrow, line, rectangle, ellipse, diamond or smoothed path, and it
stays as a way to point at something inside a comment. Keep `board.read`,
comments, read as image, page capture, presence, reveal. Drop the other 10
tools, shape ops, the arrow router, text layout and zoom.

**Decided.** A Smart draw mark stays on the page with its comment thread and
hides when the thread is resolved.

### 2. Lifecycle and archiving, per garden (rebuild-lifecycle, Brian's list)

**Today.** Archive moves a session into the state document's `archived` list
(`D/sessions/session-host.ts:3445`). Nothing expires it. Delete is a manual
"delete all archived" (`sessions.deleteArchived`). Each station archives its
own after the fact: `lib/finished-pr-archive.ts`, `lib/worker-retirement.ts`,
`stations/upkeep/clones.ts`, Backlog's `io.ts`.

**Problem.** Clones were kept whenever any ignored file existed, so a
`bun install` kept them and the devbox disk filled (KI-24). Removing a workspace
left its processes running, and leaked processes starved the devbox (CS-08).
Reading the archive over the link is slow; `sessions.archived` times out. Four
stations have four reclamation paths, each with its own bugs.

**New shape.** Core owns the mechanism: a Tendy's record owns its worktree,
process group, boards and files, and ending the record frees all of them
(KI-24, drop-guarded). One lifecycle rule lives in the shared library; each
garden sets its timings and Home sets the defaults. It is aggressive by
default: done work archives at once (PR merged, ticket closed, garden ended),
archives are deleted after a short window, and nothing is kept without a named
reason. A storage line per machine on Settings says what Tend holds and what it
frees next.

**Decided.** Archived work is kept 7 days, as a Home default each garden can
change. Unpushed commits are pushed to `refs/tend/archive/…`, then the work is
deleted.

### 3. Worktrees instead of shallow clones (rebuild-worktrees, Brian's list)

**Today.** Every Worker gets its own
`git clone --depth 1 --single-branch --no-tags --filter=blob:none`
(`lib/workspace-checkout.ts:54`) with a full `.git`. Clone code is spread over
`lib/clone-disposal.ts`, `clone-retention.ts`, `clone-services.ts`,
`clone-transfer.ts`, `managed-workspaces.ts`. Retention refuses a `.git` that
is a worktree file (`clone-retention.ts` `gitNotDirectory`).

**Problem.** Agents pass work between checkouts with
`git fetch <other checkout path> <sha>`, and the self-review brief has to warn
that a fresh reviewer clone is shallow (`prs/briefs.ts`). Rebases and restacks
need history a shallow clone lacks. Each clone repeats objects on disk and a
network fetch.

**New shape.** One full repository per managed repo per machine, fetched once.
`git worktree add` per Tendy, owned by its record, and `git worktree remove` at
its end (Rebuild 2). Branches are visible across worktrees with no fetch. Git
refuses the same branch in two worktrees, which matches one agent per PR.
Pantry's "move a shared lease into its own clone" becomes "add a worktree".

**Decided.** Worktrees are core (see the core boundary).

### 4. A clear line between core and scarves (rebuild-core, Brian's list)

**Today.** Stations are TypeScript loaded at run time from the user's setup
(`D/stations/station-hosting.ts`, discovery, builds, carried trees). Station
changes often have to change core too (daemon, SDK, kit, protocol, renderer,
boards).

**Problem.** A new station keeps needing a core change: price caps for Safety
(34be42ac0), `requests.progress` for Pantry waits (76c0767a2), arrow routing in
the kit for Workers' drawings (a0a584d0d), a fix so a large PRs ledger stops
blocking the daemon (b92424153). Jobs every station needs are rebuilt in each
one: clones, monitors and archiving. The leaks are listed in the core boundary
table above.

**New shape.** The core boundary rule, enforced: core crates and scarf crates
are separate, and a check fails when a scarf change touches a core crate. Core
gains generic capabilities, so a new scarf is only a new scarf:

- A rule runtime: rules subscribe to typed events (session state, turn end,
  mail, answer, comment, timer, poll result), and the runtime owns cancellation
  and deadlines (KI-7, KI-11, KI-D).
- Timers and monitors for every Tendy (KI-22, KI-E).
- Worktrees and process groups owned per Tendy; lifecycle rules per garden.
- Action results are Done, Queued or Refused, never empty (KI-3).
- Addresses are Session, Role or Person; hand-off to a role resolves by garden
  rule (KI-A).
- A store per scarf with typed reads other scarves call; no reading another
  scarf's files (KI-B).
- Declared settings, secrets and sign-ins per scarf; Settings draws them; Home
  defaults, garden overrides.
- Generic catalog components and HTML pages for regions; no product components.
- One search and filter feed a scarf publishes into ⌘K.
- Tool lists derived per call from the worn scarf; reach from owner state
  (KI-4, KI-5).
- Ladders in Home settings, each naming the scarves it serves; a scarf never
  names a ladder.
- Health, a log and "one restart, then stop" for every Tendy, with no scarf
  code.

**Decided.** Clones and monitors move into core; working hours stays a shared
rule in Home. Scarves are Rust compiled into the daemon, no WASM, one crate
each using only the SDK. A scarf change ships as a daemon update with the
blue-green handover described in the core boundary.

### 5. The devbox link stops saying "reconnecting" (rebuild-link, Brian's list)

**Today.** One `ssh -M` master over a gcloud IAP tunnel carries every request,
both streams and bulk uploads to the devbox (`D/machines/machine-ssh.ts`,
`createSshConnectionPool` :486; a bulk lane was added later, :347). A request
has 5 s (`DAEMON_REQUEST_TIMEOUT_MS`, `D/transport/daemon-channel-client.ts:396`),
and a miss can retire the whole link. `remote-machine-supervisor.ts:170`
decides "reconnecting", and every stream restarts from a whole snapshot.

**Problem.** The link drops and shows "reconnecting" often, and requests time
out, most on `boards.present` and `sessions.archived`. Fixes keep landing
(eae42c587 is a recent one). Different causes look the same: a big `host.sync`
upload saturating the one master; a slow devbox; leaked processes starving it
(CS-08); gcloud signed out and redialing; a lost activation reply looping the
sync. KI-6 has six tickets.

**New shape.**

- One connection actor per machine owns liveness from bytes seen and pings,
  never from a slow request (KI-6).
- Separate lanes: control, streams, bulk. Bulk rides its own SSH connection
  (Brian's 2026-09-30 ruling).
- Idempotent request ids, so a read retries across a reconnect by design.
- Named states: connected, slow, devbox busy, signed out, updating, down.
  "Reconnecting" shows only after a grace, and only for down.
- Streams resume from a revision instead of restarting from a snapshot.

Port, the half that works: SSH command running and identity
(`machine-ssh.ts` runner, `resolveSshIdentity`, `remoteUserCommand`);
provisioning, install, update, downgrade (`machine-provisioner.ts`,
`remote-user-service*.ts`, `remote-update-hold.ts`); routing a verb to the
hosting machine (`remote-routing.ts`); home mail; machine files and downloads;
the phone's sealed line and pairing (`seal.rs`, `sealed-door.ts`,
`relay-link.ts`), sharing the new state names.

Rebuild, the half that reconnects: the live link and its pool
(`createSshConnectionPool`, `createSshProcessRetirer` :140); deadlines and
retirement (`daemon-channel-client.ts`); the reconnect state machine
(`remote-machine-supervisor.ts`, `remote-daemon-health.ts`); setup sync and
activation confirm (`remote-stations.ts`, `remote-carries.ts`); gcloud sign-in
as a link state, not text parsing; the machine-away banner
(`renderer/shell/machine-recovery.tsx:56`).

**Decided.** SSH over IAP stays as the connection to the devbox; only the
layer above it is rebuilt. Revisit the relay line after launch.

### Rows that ride the five

| Id | Feature | Code | Decision |
|---|---|---|---|
| rebuild-canvas | Agent board canvas | `renderer/boards/BoardCanvas.tsx` | Pan/zoom SVG canvas becomes fitted regions holding pages (Rebuild 1, D19). |
| rebuild-mermaid | Mermaid as a board shape | `renderer/boards/MermaidShape.tsx:97`, `packages/boards/src/board-mermaid.ts` | Leaves the board; a page may hold a diagram rendered by merman. |
| rebuild-diff-notes | Notes on a diff | `renderer/chat/DiffAnnotation.tsx:92` | A diff becomes a page; notes on it are ordinary comments (Rebuild 1). |
| rebuild-archive-page | Archive page: restore, delete | `C:582-602`, `renderer/shell/ArchivePage.tsx:8` | Replaced by per-garden lifecycle rules (Rebuild 2). |
| rebuild-machine-away | Machine-away banner and recovery | `renderer/shell/machine-recovery.tsx:56` | Redrawn from the new link states (Rebuild 5). |
| rebuild-hosting | Station hosting, hot reload, discovery, health | `D/stations/station-hosting.ts:1094`, `station-health-watch.ts:98` | Replaced by compiled scarves with health per Tendy (Rebuild 4). |
| rebuild-clones | Clone management | `lib/workspace-checkout.ts:54`, `lib/clone-*.ts`, `stations/upkeep/clones.ts` | Shallow clones give way to worktrees (Rebuild 3). |

## Drop

| Id | Feature | Code | Decision |
|---|---|---|---|
| drop-drawing-tools | Drawing tools, except the magic tool | `kit/board.tsx:146` tool list, `renderer/boards/pen.ts` | Select, hand, rectangle, diamond, ellipse, arrow, line, pencil, text and eraser go. Smart draw stays as part of commenting. |
| drop-time-rail | Time rail | `kit/time-rail.tsx:39` | Nothing imports it since Day was deleted. |
| drop-s2-draws | Generated Workers/PRs draws | `renderer/shell/s2-draws.generated.ts` | Nothing imports it. |
| drop-new-station | New-station request | `renderer/shell/new-station-request.ts:59` | Replaced by New garden (`gardens.create`, on the lacks list). |
| drop-fork | Fork a session | `C:737-817` `sessions.fork` | Rarely used in the app. Dropped. |
| drop-requests-panel | Station requests panel | `kit/request-list.tsx:162` | Gardens hand off by role; a refusal is the hand-off's answer. |
| drop-intake | Intake form | `kit/intake.tsx:16` | Asks and pages cover it. |
| drop-sidebar | Sidebar | `renderer/shell/Sidebar.tsx:259` | The breadcrumb navigates inside a pane. Tabs, splits and windows stay (rebuild-windows). |
| drop-shells | Shells station | `stations/shells/station.ts:11` | Take over would have given a terminal and is gone (Brian, 2026-11-03). Whether to add a Shell button on Settings › Machines is his question (`issues/04-overnight-run.md`). |
| drop-station-builder | Station builder | `examples/stations/station-builder/tend.station.ts:53` | Agents manage scarves directly. |
| drop-templates | Template stations | `examples/stations/{planner,pr-babysitters,pr-reviewers,files,delivery-*}` | Default scarves replace them. |
| drop-customize | Customize (copy a managed station) | README "Getting started" | Scarves are agent-managed; nothing to copy. |
| drop-pi-import | Pi session import | `docs/import-pi-session.md:36` | A manual procedure with no verb. It stays a doc. |
| fix-retro | Retrospective | `stations/retrospective/station.ts:150` | Weekly ledger review. Dropped; Upkeep stays. |

## Already decided

| Id | Feature | Code | Decision | Decided in |
|---|---|---|---|---|
| drop-leases | PR leases and the lease book | `lib/pr-leases.ts`, `prs/leases.ts`, `prs/lease-io.ts` | Dropped with the one-writer rule (R8, D16). Gates stay. | [ports/prs.md](ports/prs.md) |
| drop-budgets | Budgets | none today; only price caps (`D/conversations/model-limits.ts:4`) | The only budget was the price cap, dropped for ladders (S5). So no budgets. | Brian 2026-10-28 |
| dec-workers | Workers | `stations/workers/station.ts:829` | Port first, then the Builder scarf. | [README.md](README.md) |
| dec-prs | PRs store and every PR verb | `stations/prs/station.ts:429` | GitHub code Tendy in Home, Lander per garden, Reviewer/Scout/Builder. | [ports/prs.md](ports/prs.md) |
| dec-rail | Autonomy rail | `stations/prs/region.tsx:42` | A setting of the garden's rules, per column. | [ports/prs.md](ports/prs.md) |
| dec-pr-settings | Reviewer rule, review bot, held approvals, review window | `lib/prs-settings.ts:7` | Lander settings; Home defaults. | [ports/prs.md](ports/prs.md) |
| dec-budget-gate | GitHub GraphQL budget | `lib/github-budget.ts:123` | GitHub code Tendy in Home. | [ports/prs.md](ports/prs.md) |
| dec-leads | Leads | `lib/lead.ts:30` | Dropped; their watch, overview and policed presses go to the Home Tendy. | design Q2 |
| dec-pantry | Pantry databases | `stations/pantry/station.ts:90` | Code Tendy in Home; tools on the scarves that pick them. KI-23. | [ports/pantry.md](ports/pantry.md) |
| dec-tunnels | Tunnels | `stations/tunnels/tend.station.ts:52` | Code Tendy in Home. | [ports/pantry.md](ports/pantry.md) |
| dec-safety | Safety: gate and checker | `D/permissions/call-gate.ts:103`, `stations/safety/station.ts:297` | Gate is Tend; checker is the Safety gate code Tendy plus the Safety reviewer. KI-13, KI-14. | [ports/safety.md](ports/safety.md) |
| dec-gate-asks | Permission-gate asks | `D/permissions/gated-asks.ts:24` | Ordinary asks that show the command. | [ports/safety.md](ports/safety.md) |
| dec-upkeep | Upkeep | `stations/upkeep/station.ts:652` | An ordinary garden. Keep KI-10, KI-29, KI-D. | design Q8 |
| dec-cheap | Cheap model and price cap | `lib/cheap-model.ts:72` | Cap dropped; ladders instead. | Brian 2026-10-28 |
| dec-handed-off | Handed off, read-only | design screen 3 | New session state. | [gardens-build-plan.md](gardens-build-plan.md), lacks list |
| dec-asks | Structured asks | `C:473` | AskCard, slice 4. | [gardens-build-plan.md](gardens-build-plan.md) slice 4 |
| dec-answer-by | Answer-by time | none today | Informs only; Home Tendy raises once. | D9 |
| dec-undo | Undo an answer | none today | New verb. | [gardens-build-plan.md](gardens-build-plan.md), lacks list |
| dec-questions | Questions in ⌘K | `renderer/shell/questions-filter.ts:13` | Slice 7. | [gardens-build-plan.md](gardens-build-plan.md) slice 7 |
| dec-palette | ⌘K palette | `renderer/shell/palette-index.ts:122` | Slice 7; add verbs. | [gardens-build-plan.md](gardens-build-plan.md) slice 7 |
| dec-views | Station views (authored React) | `renderer/stations/RegionView.tsx:782` | Catalog components in regions. | D19 |
| dec-camera | Board tabs, zoom, back/forward | `kit/board.tsx:416-531` | Fitted grid and breadcrumb; no pan or zoom. | D6, D19 |
| dec-carry | Drag to reorder | `kit/carry.tsx:301` | Nothing is dragged. | D6 |
| dec-markdown | Markdown preview | `kit/markdown-preview.tsx:194` | comrak or pulldown-cmark. | [README.md](README.md) JS islands |
| dec-toasts | Toasts, banners, confirm | `kit/overlays.tsx:791-941` | Catalog primitives. | [gardens-build-plan.md](gardens-build-plan.md) §5 |
| dec-history | Station notices and history | `renderer/shell/station-history-menu.tsx:29` | A code Tendy's log region. | D19 |
| dec-models-scarf | Models per scarf | design screen 5 | Scarf to model mapping. | [gardens-build-plan.md](gardens-build-plan.md), lacks list |
| dec-integrations | Integration health | none today | New read. | [gardens-build-plan.md](gardens-build-plan.md), lacks list |
| dec-usage | Usage-limit mark | `kit/usage-limit.tsx:21` | Per conversation now; per account later. | [gardens-build-plan.md](gardens-build-plan.md), lacks list |
| dec-spend | Spend per garden | none today | Tend tracks no spend. | Brian 2026-10-28 |
| dec-handoff | Hand-off by role | `lib/delegate-requests.ts:10` | A tool every Tendy has; the garden's rule picks who. | [README.md "The model"](README.md#the-model-decided-by-brian-2026-10-28) |
| dec-updater | Updater and install handover | `native/…/updater.rs:77`, `update_hold.rs:152` | Core crate plus glue rewritten on Dioxus. | [README.md](README.md) 2026-10-27 |
| dec-supervision | Daemon supervision, LaunchAgent, rearm | `native/…/daemon.rs:443` | Plain crates. | [README.md](README.md) 2026-10-27 |
| dec-desktop | Single instance, window state, Dock, links, traffic lights | `native/…/desktop/mod.rs` | Rewritten on Dioxus/wry/tao. | [README.md](README.md) 2026-10-27 |
| dec-deeplinks | Deep links | `native/tend-shell/src/mobile.rs:27` | Rewritten on Dioxus. | [README.md](README.md) 2026-10-27 |

**Rebuild: tabs, splits and windows, every window equal (rebuild-windows, Brian 2026-10-28).** A window holds tabs; a tab splits into panes; each pane shows one board. Any tab, split or pane moves between windows, into a new window or back; no window is a lesser detached kind that holds one tab. Layouts are saved per window and restored at launch. Sources: `renderer/shell/PaneTree.tsx:224`, `kit/panes.tsx:14`, `renderer/app/DetachedBoardWindow.tsx:75`. Module A24.

**Rebuild: workflows as code, drawn as a widget (rebuild-workflows, Brian 2026-10-28).** Nothing of today's workflows is ported. A workflow is a script in Claude Code's workflow shape (a pure-literal `meta` with phases; `agent({scarf, brief})`, `parallel`, `pipeline`), run by the code runner in a garden. Each step starts a Tendy wearing a scarf, so a workflow shows scarves changing by stage, ticket dependencies, PR reviews and fix rounds. The widget is drawn from the code and its run, never edited apart from it; a press on a node opens that Tendy's board. Modules D33 and A25.
