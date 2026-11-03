# Coverage check: today's Tend against the Gardens plan

This file checks today's TypeScript/Tauri Tend (`main` at `ee8b24b92`) against:
- the Gardens design page (v6, five screens, artifact `1ppeBKCkXeSbkXLE9qpdFK`);
- `gardens-build-plan.md` (slices 0–11, D1–D9);
- this folder's `README.md`;
- `known-issues.md`.

Its purpose is that no feature is dropped silently.

**Status**
- **a**: covered. The cell names where.
- **b**: implied but unplanned. The design needs it, but no slice builds it.
- **c**: missing from the plan. The Proposal column says one of:
  - *Tend (the runtime)*: it stays in Tend itself;
  - *scarf*: it becomes a scarf;
  - *code Tendy*: it becomes rules worn by a code Tendy (README "The model");
  - *drop?*: a drop proposal for Brian.

Paths are relative to the repo root. `D/` is `apps/daemon/src/`, `C` is
`packages/tend/src/catalogue.ts` and `B/` is `examples/stations/brian/`.

## Top 10, ranked by harm to Brian's daily work if lost

1. **The PRs store and its verbs** (`B/stations/prs/station.ts:429`). This covers review, fix, babysit and land, the autonomy rail, leases, gates, the reviewer rule and the progress ladder. The plan builds a generic `Grid`. Nothing ports the PRs store's behaviour, and the design files Reviews under "an ordinary garden". **c.** It becomes the GitHub code Tendy in Home and a Lander code Tendy per garden, plus the Reviewer and Fixer scarves (`ports/prs.md`). Port it as-is first (README "Stations"), with known-issues groups 16, 17, 19 and 21 as its tests.
2. **Take over: a terminal attach to a live session (dropped by Brian, 2026-11-03: typing is just another message)** (`D/sessions/terminal-attachments.ts:58`, `packages/renderer/src/platform/TerminalAttachmentPanel.tsx:154`). Slice 5 draws a Take over *button*, but no slice builds the terminal behind it. The README puts dxterm under "port later". **b.**
3. **Ad-hoc Workers: one-off delegated sessions** (`B/stations/workers/station.ts:829`: delegate, newWorker, frontline/background, clones). Q9 says "no one-off chats; everything happens in a garden or with the Home Tendy". Brian starts Workers for one-off tasks every day. **c / contradiction.** Proposal: an "Errands" garden with no end condition, which Brian creates once, so Q9 holds without losing the flow. Brian decides.
4. **Safety, the permission-gate checker** (`D/permissions/call-gate.ts:103`, `B/stations/safety/station.ts:297`). This includes the reviewer conversation, `permissions.allowOnce`, `brianSaid` and the `tend hook claude-code` PreToolUse hook. It is absent from the design and the plan. Without it, every gated agent call is either refused or unchecked. **c.** The gate stays in Tend (the runtime). The checker becomes the Safety gate, a code Tendy in Home, which starts an agent Tendy wearing the Safety reviewer scarf (`ports/safety.md`).
5. **The Desk: chat and board side by side, files explorer, CodeMirror editor, reveal** (`packages/kit/src/desk.tsx:73`, `desk-files.tsx:60`, `file-editor.tsx:385`, `C:453` `sessions.reveal`). The design's agent page shows the board and the chat, but no files and no editor. The README phase 3 names "desk" and keeps CodeMirror. No slice builds either. **b.**
6. **Settings that *edit*, not just read.** Today Settings edits:
   - agent policy and ladders (`agents.policy`/`agents.configure`, `D/transport/procedures.ts:1466`);
   - account sign-in (`accounts.*`, `:1524`);
   - credentials (`credentials.enter`);
   - per-station settings (`stations.configure`);
   - memory floor (`memory.configure`);
   - update install and switch.

   Slice 9 is built "from existing reads" only. **b.** Slice 9 should cover these writes.
7. **Pantry databases and Tunnels** (`B/stations/pantry/station.ts:90`, `B/stations/tunnels/tend.station.ts:52`). Workers lease Supabase databases and devbox ports through `database` / `requestTunnel`. Both are absent from the design. **c.** They become code Tendies in Home, with their tools on a Home shared scarf (`ports/pantry.md`). The README already lists Pantry as a first port.
8. **Remote devbox hosting and convergence** (`D/machines/remote-stations.ts:332`, `machine-provisioner.ts:1148`, `remote-hosting.ts:637`). This covers provisioning, carried setup, context replacement and remote update holds. The design shows "Cloud devbox · connected" as a settings row. The plan has no slice, because it reuses today's daemon (phase 4 ports it). **a for the client** (it reads through the wire). **b for the Settings row's recovery presses** (reconnect, sign-in, retry: `packages/renderer/src/shell/machine-recovery.tsx:56`).
9. **Backlog over Linear** (`B/stations/backlog/station.ts:689`: spec sessions, held proposals, builder hand-off, due dates). The design's Spec writer and its "drafts ticket rows" assume a ticket source. No slice and no decision names Linear as the source of a plan board's rows. **c.** It becomes rules worn by the garden's code Tendy that feed the plan board's rows, with Spec writer as the agent scarf.
10. **The OTA updater and install handover** (`native/tend-shell/src/desktop/updater.rs:77`, `update_hold.rs:152`, `D/bootstrap/update-holds.ts:12`, `C:1474` `updates.install`). Slice 9 only reads `updates.status`. The README lists "updater signing/swap" for the Tauri-glue rewrite, but no slice owns it. The Dioxus app cannot update itself without it. **b.**

## Counts

| Status | Count |
|---|---|
| a, covered (fully or in part) | 39 |
| b, implied but unplanned | 27 |
| c, missing | 45 |
| Total rows | 111 |

A row marked "a, in part" counts as a; its Proposal names the part that is not covered.

---

## 1. Sessions, conversations and turns

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Spawn, revive, rest, keepAlive | `C:368`, `C:410`, `C:631`, `C:653` | a. The plan reuses the daemon (phase 4 ports it). The app has no Revive/Rest press. | b for the presses: an agent page in the Stalled state shows "Restart now" (design screen 3). Add Revive and Rest to slice 5. |
| Session read-only once handed off | design screen 3 | b | Needs a "handed off" state on the wire. Today a session that is not running is simply resting. |
| Composer send | `C:664` `sessions.send`, `C:687` `sessions.prompt` | a. Slice 5. | The person types through `sessions.prompt`, not `sessions.send` (mail). Slice 5 names `sessions.send`, which is the wrong verb for the person's own turn. |
| Stop, Continue and the stop latch | `D/conversations/conversation-host.ts:1135`, `packages/kit/src/chat.tsx:408` | b. Known-issues group 1, but no slice puts Stop or Continue in the composer. | Add to slice 5. |
| Steer, queue, withdraw, recall, held prompts | `C:737-817`, `D/conversations/message-delivery.ts:10` | c | Tend (the runtime). Composer behaviour in slice 5. |
| Fork, restart, abort, respond (dialogs), configure | `C:737-817` | c | Tend (the runtime). Fork: drop? (rarely used in the app). |
| Attachments (4 images, 8 files) and file drop | `packages/renderer/src/sessions/attachments.ts:4` | c | Tend (the runtime). The composer needs it for screenshots. |
| Composer drafts, autosave, stash, history, @mentions | `packages/renderer/src/chat/chat-draft.ts:3`, `sessions/stash.ts:21`, `composer-keys.ts:72` | c | Tend (the runtime) composer. Known-issues group 26: half-typed answers survive a drop. |
| Model, program and effort menus per conversation | `packages/kit/src/program-menu.tsx:223`, `packages/renderer/src/sessions/model-menu.tsx:40` | b. The design shows "frontier model" in the composer. | Build in slice 5. Models per scarf (settings) are the default; a per-session override stays. |
| Usage-limit mark ("5-hour limit 71% used") | `packages/kit/src/usage-limit.tsx:21`, `packages/protocol/src/conversation-wire.ts:466` | a, in part. The plan says the usage-window percentage is not on the wire. **Per conversation it is** (`utilization`). Only a global, per-account read is missing. | Slice 9 reads it from the conversation wire. Add a per-account read later. |
| Program fallback ladder, spent marks, landing record | `D/conversations/agent-policy.ts:182`, `C` `sessions.landing` | a. Known-issues group 12. The design's "Fallback · API gateway". | Settings row in slice 9. |
| Transcript rows: tool output, thinking, compaction, fork, subagent cards, PR landing bar, annotatable diffs | `packages/renderer/src/sessions/Transcript.tsx:282-474`, `packages/kit/src/rows.tsx:693,1231`, `packages/renderer/src/chat/DiffAnnotation.tsx:92` | b. The POC chat renders text rows. | Catalog entries, or chat row kinds, in slice 5. Diff annotation: drop? or later. |
| "Said" markers and mail rows | `D/conversations/conversation-state.ts:148`, `packages/kit/src/chat.tsx:125` | b | Slice 5 chat. Without them, station prompts read as Brian's own words. |
| Chat slash commands (reload, compact, continue) | `packages/renderer/src/chat/chat-session.ts:140` | c | Tend (the runtime) |
| Downloads and `files.give` cards | `C:1507`, `packages/renderer/src/sessions/downloads.tsx:104` | c | Tend (the runtime). The phone needs a save path too. |
| Session callsigns (tidal-wren) | `D/state/callsign.ts:41` | a. The design shows callsigns. | The `Face` tooltip and the header read them. |
| Rename session | `C:613`, `packages/renderer/src/shell/RenameSessionDialog.tsx:5` | c | Tend (the runtime) |
| Archive page: restore, delete | `C:582-602`, `packages/renderer/src/shell/ArchivePage.tsx:8` | c. The design has "finished gardens", not archived sessions. | Tend (the runtime): an "Archive" place under Home. |
| Empty-turn nudge, boot revive, stopped-by-daemon | `D/conversations/conversation-host.ts:2143`, `D/bootstrap/boot-revive.ts:30` | a. Daemon unchanged; known-issues group 8. | — |
| Pi session import | `docs/import-pi-session.md:36` | c. A manual procedure, with no verb today. | drop? It stays a doc. |
| Saved code and the isolate (`code.*`) | `C:1529-1571`, `D/isolate/isolate-runner.ts:25` | a. Daemon and agent-only. | — |
| Peers by ref, mailAmong, transcript reads | `C:1069-1149` | a. Agent-only. | — |

## 2. Mail, requests and hand-offs

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Inter-session mail with callsign addressing | `D/sessions/session-mail.ts:275`, `D/sessions/mail-delivery.ts:192` | a. Daemon; known-issues groups 2 and A. | — |
| Hand-off "by role" ("to review") | `B/lib/delegate-requests.ts:10`, `D/stations/station-requests.ts:101` (`requests.*`) | b. The design says "the board fills the next cell". The plan lists hand-off as a daemon lack. | The garden's rules, worn by its code Tendy, over `requests.*`. Note: requests address *stations*, not scarves. |
| Station requests panel (Refuse with a reason) | `packages/kit/src/request-list.tsx:162` | c | Tend (the runtime) catalog entry, or drop? once gardens replace stations. |
| Home mail across machines | `D/machines/home-mail.ts:15` | a. Daemon. | — |

## 3. Asks

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Structured asks: options, consequences, lean, waits or assumption | `C:473`, `packages/protocol/src/session-ask.ts:12` | a. Slice 4 (`AskCard`). The design's "two kinds of wait" maps to `wait`. | — |
| Open-asks index across machines | `packages/protocol/src/open-asks-wire.ts:5`, `D/transport/procedures.ts:1292` | a. Slice 4. **Caveat:** `sessions.openAsks` is an app procedure, not in `catalogue.ts`, so the README's generator will not see it. | Hand-write its wire type, or add it to the catalogue. |
| Answer by verb, "Answered by X for the person" | `C:541`, `D/sessions/session-asks.ts:42` | a. "Answered by Tendy" fits the existing answerer stamp. | — |
| Withdraw ask; asker gone or replaced | `C:525`, `packages/renderer/src/shell/QuestionsPage.tsx:218` | b. Known-issues group 26, but no slice draws a "the asker is gone" state. | Slice 4 |
| Long fields and sign-in links (`askOpen`) | `C:567`, `D/sessions/sign-in-asks.ts:37` | b. The design's "Read the whole ask" needs it. | Slice 4 |
| Secret field answers (masked) | `packages/kit/src/secret-field.tsx:44` | c | Tend (the runtime) `AskCard` variant |
| Permission-gate asks (the checker escalates) | `D/permissions/gated-asks.ts:24` | b. They arrive as ordinary asks, but the card must show the command. | Slice 4 fixture |
| Answer-by time | none: `session-ask.ts:12` has no field | a as new work (D9). **See contradiction 1.** | — |
| Undo an answer while it stands | none | b. Design screen 4. No verb exists, and the plan does not list it as a lack. | Add to "Data the daemon lacks": `sessions.unanswerAsk`, or a hold window before delivery. |
| Ask notices: in-app and macOS | `packages/renderer/src/shell/AskNotices.tsx:28`, `apps/desktop/src/adapters/ask-notifier.ts:5` | b. Design: "A new ask arrives as a notice with an Answer press". Known-issues group 20. No slice. | Slice 4 or 9, plus Dioxus native notifications. |
| Questions filter and questions in ⌘K | `packages/renderer/src/shell/questions-filter.ts:13` | a. Slice 7 searches asks. | — |

## 4. Boards and the catalog

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Agent board render (SVG) | POC, `packages/renderer/src/boards/BoardCanvas.tsx:1751` | a. Slice 5 (POC). | — |
| **Drawing tools**: select, pen, shapes, arrows, text, eraser, smart stroke | `packages/kit/src/board.tsx:183`, `packages/renderer/src/boards/pen.ts:369` | c. The POC board is read-only. | Tend (the runtime). Brian draws to agents. drop? only by his ruling. |
| Board comments: pins, threads, resolve, drafts | `C:920-1033`, `packages/renderer/src/boards/BoardComments.tsx:65` | c | Tend (the runtime). This is how Brian reviews drawn work. |
| HTML pages (sandboxed) and page capture | `packages/renderer/src/boards/HtmlShape.tsx:168`, `native/tend-shell/src/desktop/page_capture.rs:95` | c. The README keeps "sandboxed agent-authored board pages". No slice. | Tend (the runtime) |
| Mermaid diagrams | `packages/renderer/src/boards/MermaidShape.tsx:97` | b. The README picks merman, but no slice. | Board slice |
| Markdown preview, code mode, intake form, carry (reorder) | `packages/kit/src/markdown-preview.tsx:194`, `code-mode.tsx:81`, `intake.tsx:16`, `carry.tsx:301` | b for markdown (`Prose`). c for intake and carry. | Intake: a catalog entry. Carry: drop? (D6 has no drag). |
| Board tabs, zoom pill, back/forward, go-to mark | `packages/kit/src/board.tsx:416-531` | a. The slice 3 camera, breadcrumb and per-board camera. | — |
| Board presence (who is viewing) | `D/sessions/board-presence.ts:166` | c | Tend (the runtime). Agents read it ("Brian is looking"). |
| Detached board windows | `packages/renderer/src/app/DetachedBoardWindow.tsx:75` | c | drop? The map replaces it. Brian decides. |
| Station views (authored regions, isolated bridge) | `packages/renderer/src/stations/RegionView.tsx:782` | b. The catalog `enum View` replaces authored React, but today's stations draw React. D8's stand-ins render what? | State in slice 3 that stand-in gardens render via the catalog, or as a "can't show this" box. |
| Time rail / hour bands | `packages/kit/src/time-rail.tsx:39` | c | catalog entry, or drop? |
| Board image (`board.read as:image`) | `D/boards/board-image.ts:14` | a. Daemon. | — |

## 5. Navigation and shell

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| ⌘K palette | `packages/renderer/src/shell/palette-index.ts:122` | a, in part. Slice 7 searches gardens, agents and asks. Today it also runs verbs and station actions and searches station `search` data. The design says "garden, agent, PR or ticket". | b: PR and ticket search needs a garden `search` draw. Add verbs to slice 7. |
| Filters saved per page | `D/state/page-filters.ts:56`, `packages/kit/src/filters.ts:35` | c. Known-issues group 27 wants one filter library. | Tend (the runtime), with the asks list and the plan board. |
| Sidebar, panes, splits, tabs, rail peek | `packages/renderer/src/shell/Sidebar.tsx:259`, `PaneTree.tsx:224` | c, replaced by the map. | drop? Brian should rule: split panes let him watch two agents at once. |
| Keyboard map (⌘B, ⌘W, ⌘E, ⌘,) | `packages/renderer/src/shell/keys.ts:40` | b. Only ⌘K and Esc are planned. | Slice 7 |
| Toasts, banners, confirm | `packages/kit/src/overlays.tsx:791-941` | a. Primitive `toast` and `alert_dialog`. | — |
| Machine-away banner and recovery | `packages/renderer/src/shell/machine-recovery.tsx:56` | b. Settings band: "Devbox connected". | Slice 9 needs the presses. |
| Station notices, history menu | `packages/renderer/src/shell/station-notices.ts:11`, `station-history-menu.tsx:29` | c | History: Tend (the runtime) (`stations.history`). Notices: Tendy notes. |
| Opening splash, appearance (dark mode) | `packages/renderer/src/shell/Opening.tsx:6`, `packages/renderer/src/platform/appearance.ts:11` | a. Appearance: §2 of the plan. | Add the system/light/dark *preference* (today: a setting). |

## 6. Stations: Brian's setup

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Workers: delegate, monitors, wakeAt, watchSlack, switchProgram, drafts | `B/stations/workers/station.ts:829` | c. The README ports it first. The design dissolves it into scarves. | scarf (Builder) plus an Errands garden (top 10, item 3). |
| Monitors (when/once/then, wake at, per PR head) | `B/lib/worker-monitors.ts`, `B/lib/monitor-runtime.ts` | c. Known-issues group 22. The design is silent. | Tend (the runtime): tools every Tendy has |
| PRs store and every PR verb | `B/stations/prs/station.ts:429` | c | Lander and GitHub code Tendies (`ports/prs.md`). Top 10, item 1. |
| PRs autonomy rail (Auto-review / Auto-fix) | `B/stations/prs/region.tsx:42` | c | Garden setting. The plan board's "starts the next step" must honour off/on. |
| PRs reviewer rule, review bot, hold approvals, review window | `B/lib/prs-settings.ts:7`, `B/stations/prs/reviewer-rule.ts:3` | c. Known-issues group 18. | Garden settings |
| PR leases and gates | `B/lib/pr-leases.ts`, `B/lib/pr-gates.ts` | a in shape: "one agent per ticket and step" is a lease. | Port groups 16 and 17 as the plan board's claim rules. |
| GitHub GraphQL budget gate | `B/lib/github-budget.ts:123` | c | GitHub code Tendy in Home (`ports/prs.md`) |
| Backlog over Linear: spec, held proposals, due dates | `B/stations/backlog/station.ts:689` | c | Top 10, item 9 |
| Leads (prs-lead, per-station lead watch and overview) | `B/lib/lead.ts:30` | **c, dropped by Q2.** | Drop, as Brian ruled (Lead scarf dropped). Today's lead watch, overview and policed presses move to the Home Tendy. List them in the Tendy slice. |
| Pantry: Supabase leases, setup carry | `B/stations/pantry/station.ts:90` | c | Top 10, item 7 |
| Tunnels (IAP port forwards) | `B/stations/tunnels/tend.station.ts:52` | c | Tunnels code Tendy in Home, as for Pantry (`ports/pantry.md`) |
| Safety checker | `B/stations/safety/station.ts:297` | c | Top 10, item 4 |
| Upkeep (uplifters): reports, log watch, keeper, builders at once | `B/stations/upkeep/station.ts:652` | a as an "ordinary garden" (Q8). Its watcher, keeper and the `updates.install` grant are not specced. | A code Tendy wearing Upkeep's rules. Keep known-issues groups 10 and 29. |
| Retrospective (weekly ledger review) | `B/stations/retrospective/station.ts:150` | c | a code Tendy's rules, or drop? |
| Shells (open a login shell) | `B/stations/shells/station.ts:11` | c | drop?, or a "Shell" press in Settings › Machines |
| Working hours | `B/lib/working-hours.ts:13` | a. The design's "Your hours"; the plan says it lives in station config. | Move it to Settings (Tend, the runtime), as the design shows. |
| Cheap-model seam and price cap ($0.50 per 1M; cap dropped, ladders instead, Brian 2026-10-28) | `B/lib/cheap-model.ts:72`, `D/conversations/model-limits.ts:4` | a in part. Scout uses "Cheap 1, then Cheap 2". | Settings › Models |
| Rules engine, revision loop, lanes lib | `B/lib/rules-engine/`, `B/lib/revision-loop/`, `B/lib/lanes/` | b. The plan board needs them, but no slice ports them. | Phase 5 port. Lanes' "park on a condition" (known-issues group 15) is a plan-board cell state the `WorkState` enum lacks. |
| Station builder (interview, preview, activate) | `examples/stations/station-builder/tend.station.ts:53` | c | drop? Scarves replace authored stations. |
| Template stations: planner, pr-babysitters, pr-reviewers, files, delivery-* | `examples/stations/*/tend.station.ts` | c | drop? as product templates once scarves exist. They are examples, not Brian's daily work. |
| Station hosting, hot reload, discovery, health, history | `D/stations/station-hosting.ts:1094`, `D/stations/station-health-watch.ts:98` | a. Daemon unchanged until phase 4. Health is read in slice 9. | — |
| Customize (copy a managed station) | `README.md` "Getting started" | c | drop? once stations compile in (README "Station loading"). |

## 7. Settings, models and accounts

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Agent programs and fallback | `D/conversations/agent-policy.ts:53`, `packages/renderer/src/shell/AgentSettings.tsx:232` | a for the read (slice 9). b for the edit. | Top 10, item 6 |
| Models per scarf | design screen 5 | b. No scarf concept on the wire; today a station declares `agent`. | Lacks list: scarf → model. |
| Accounts and sign-in (Claude, OpenAI) | `D/transport/procedures.ts:1524`, `packages/renderer/src/shell/AccountSettings.tsx:44` | c | Tend (the runtime) Settings |
| Station credentials and secrets | `D/stations/station-credentials.ts:71`, `packages/renderer/src/shell/CredentialSettings.tsx:25` | b. The design's "Secrets and sign-ins" (v5) and "Integrations · Sign in again". | Slice 9 |
| Integrations (issue tracker, code host, chat, previews) | design screen 5 | b. No Tend read: each is station config or a CLI login. | Lacks list: an integration health read, or code Tendies reporting. |
| gcloud sign-in | `native/tend-shell/src/desktop/google_cloud_authentication.rs:14` | c | Tend (the runtime) (Integrations › Cloud previews) |
| Memory floor (start admission) | `C:1590`, `D/machines/memory-admission.ts:64` | a. A slice 9 read. | Add `memory.configure` |
| Budgets | none. Only price caps: `D/conversations/model-limits.ts:4` | **Contradiction 2.** | — |
| Spend per garden ($9.10 today) | none | b. Listed under the daemon's lacks. | — |
| New-station request, path field | `packages/renderer/src/shell/new-station-request.ts:59` | c | Replaced by "New garden" (needs `gardens.create`, listed as a lack). |

## 8. Machines, remote, updates

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Remote devbox provisioning and convergence | `D/machines/machine-provisioner.ts:1148` | a. Daemon. | Top 10, item 8 |
| Carried setup, context replacement, replacement review | `D/stations/carried-tree.ts:90`, `B/stations/workers/replacement/` | a. Daemon. | — |
| `host.reload/restart/sync` presses | `D/transport/procedures.ts:1382-1631` | c | Tend (the runtime) Settings › Machines |
| OTA updater: signing, swap, hold for idle, floor | `native/tend-shell/src/desktop/updater.rs:77`, `update_stager.rs:63`, `update_hold.rs:152` | b | Top 10, item 10 |
| `tend rollback` | `apps/cli/src/rollback.ts` | a. CLI unchanged. | Port in phase 4 |
| Daemon supervision, LaunchAgent, rearm on wake | `native/tend-shell/src/desktop/daemon.rs:443`, `launch_agent.rs:120`, `rearm.rs:76` | a. The README splits them into crates (phase 1). | Confirm they are wired into the Dioxus app (slice 0 or 9). |
| Single instance, window state, close-to-hide, Dock reopen, external links | `native/tend-shell/src/desktop/mod.rs:910,95,149,458` | b. README Tauri-glue list; no slice. | One "desktop shell" slice before switch-over |
| Native board zoom, traffic lights | `native/tend-shell/src/desktop/mod.rs:491,705` | c | Covered by the slice 3 camera; traffic lights in the desktop slice. |
| Build skew detection | `apps/desktop/src/tauri-client.ts:46` | b. The POC reads `build_id`. | Slice 0: refuse or warn on skew |

## 9. Phone

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Pairing: QR scanner, relay, LAN, device keys, rekey | `native/tend-shell/src/mobile.rs:169`, `D/phone/phone-gateway.ts:71`, `D/transport/procedures.ts:425` | a. Slice 11, "Pair another phone" in slice 9. | `gateway.*` and `devices.*` are app procedures, not in the catalogue (contradiction 5). |
| Sealed line, heartbeat, reconnect backoff | `native/tend-shell/src/connection/seal.rs:83`, `packages/renderer/src/client/phone-connection.ts:5` | a. README: seal and connection become crates. | — |
| Phone must match the Mac's version | `apps/mobile/web/src/PairedRoot.tsx:187` | b. Design: "same version as this Mac". | Slice 11, plus an APK/IPA built with every install. |
| Deep links (tend://) | `native/tend-shell/src/mobile.rs:27` | b. Tauri-glue list | Slice 11 |
| Phone terminal take-over (dropped 2026-11-03) | `docs/mobile-app-plan.md:265` | b. Q14 says "everything the desktop can". | With the top 10, item 2 |
| Native edit menu on the phone | `apps/mobile/web/src/native-edit-menu.ts:30` | c | Tend (the runtime) phone |
| Phone signing and release (TestFlight, APK) | `docs/releases.md:247` | c | Release slice before switch-over |

## 10. Diagnostics, CLI, agent surface

| Feature | Where today (file:line) | Plan status | Proposal |
|---|---|---|---|
| Reports (`reports.file/list`), log groups | `D/reports/reports.ts:96`, `D/diagnostics/log-groups.ts:54` | a. Daemon; known-issues group 10. | — |
| "Report a problem" press in the app | Upkeep reads it | c | Tend (the runtime) Settings or ⌘K verb |
| `tend call` / `tend action`, `tend diagnose` | `apps/cli/src/cli.ts:61,81` | a. CLI unchanged; known-issues group 28. | — |
| `tend mcp` bridge and the Claude Code hook | `apps/cli/src/mcp.ts`, `apps/cli/src/hook.ts` | a. Unchanged. | — |
| Presence and guidance text for agents | `packages/tend/src/agent-guidance.ts:8` | a. Known-issues group F. Gardens need new guidance: scarf, hand-off by role, your hours. | Add to the scarf runtime. |
| Grants (`grants.mint/revoke/calls`) | `C:1371-1404` | a. Daemon. | — |

---

## Contradictions with today's Tend

1. **The answer-by time "ported unchanged" (design screen 4, Q4) does not exist today.**
   `AskWait` is only `waits` or `assumption` (`packages/protocol/src/session-ask.ts:12`). The build plan is right: it is new (D9, "Data the daemon lacks"). The design page's wording should say "new" so that nobody looks for a flow to port.
2. **"Budgets work as they do in Tend today" (Q6, screen 5).**
   Tend has no budgets and no spend tracking. Only per-station model price caps exist (`D/conversations/model-limits.ts:4`, `packages/tend/src/station-config.ts:87`). "$9.10 today" per garden and "Cost so far $0.84" per agent are new reads. Either Q6 means "price caps as today", or budgets are a new design. Brian should rule.
3. **Q9, "no one-off chats".** This breaks the daily habit of starting a Worker for a one-off task, and starting a shell. Top 10, item 3 proposes an Errands garden.
4. **Q2 drops leads; today PRs, Workers and Backlog each run a lead** (`B/lib/lead.ts:30`) that watches, gives overviews and polices presses. During the switch, those jobs need a named new owner (the Home Tendy), or they stop.
5. **The wire generator sees only `catalogue.ts`, but the plan relies on app procedures.**
   The procedures it needs:
   - slice 4: `sessions.openAsks`;
   - slice 5 Take over: `sessions.attach` (dropped 2026-11-03);
   - the phone: `gateway.*` and `devices.pair`;
   - Settings edits: `agents.policy`, `accounts.*` and `credentials.*`;
   - search: `filters.*`, `stations.press` and `stations.configure`.

   All of them live only in `D/transport/procedures.ts:425-1631` and `packages/protocol/src/installation-view.ts:20`. The README phase 1 promise ("wire types generated from catalogue.ts") does not cover them. Today the POC client calls only `sessions.transcript` and the board stream.
6. **Slice 5 sends the person's words with `sessions.send` (mail).** The person's own turn is `sessions.prompt`. Mail would be stamped as a coordination message, not Brian's turn ("said" markers, `docs/architecture.md:1103`).
7. **D2 reuses the station palette slots for scarves.** While stations stand in for gardens (D8), the same slot colour means a station on one board and a scarf on another. That clashes with D4 ("a garden has no colour of its own"). It is harmless once gardens are real, but the slice 3 stand-ins should not colour by station.
8. **Plan-board "starts the next step on hand-off" vs the PRs autonomy rail.**
   Brian's ruling (2026-09-15) is a per-lane off/on switch, where nothing starts by itself while it is off. A plan board that always starts the next step overrides it. The board needs a per-garden or per-step "starts by itself" switch.

## Capabilities the plan assumes but the daemon lacks

The plan's own list, under "Data the daemon lacks", is correct as far as it goes:
- gardens;
- the plan board;
- scarves;
- the Home Tendy;
- `answerBy`;
- spend;
- stalled;
- your hours.

Missing from that list:
- **Undo an answer** (screen 4). No verb.
- **A per-account usage window and its reset** ("71% of window · resets 14:00"). Only per-conversation `usageLimit` exists.
- **"Fallback takes over at 95%"** and "31% of last month's sessions ran here". The ladder moves on a *spent* limit today, not at 95%, and nothing aggregates by month.
- **Integration health** (issue tracker, code host, chat, preview sign-in expiry).
- **Scarf → model mapping.**
- **A "handed off / read-only" session state** (screen 3, Done).
- **"Restart now" for a stalled agent.** `sessions.restart` restarts a turn, which may suffice. Confirm.
- **Close-match ticket detection and "Tendy merged a duplicate".** This is a rule worn by the garden's code Tendy, but it needs a ticket store the plan board owns.
- **A stand-up draw from the Home Tendy.** Tendy is not on `main` (`backlog/tendy-companion/` is design only).
- **Machine reconnect counts and the longest gap** ("2 reconnects today · longest gap 3 min"). No read exposes them.
