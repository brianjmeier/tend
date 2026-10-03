# REL-05 — Merge night 2026-10-01/02: QA record (alpha.60 → alpha.62)

ID: REL-05
Status: done
Type: record
Created: 2026-10-02
Project: releases
Spec: none

## What happened

Brian asked (2026-10-01, AFK): when #477 is undrafted, merge every open PR except #395, update Pi to 1.0 on the Mac and dev-brian before QA, install and update Tend, update and run the QA plan (desktop and Android phone), fix whatever QA finds, and record every bug, fix and decision here and in an artifact report.

- **Merged:** the 21-PR chain (#472 #473 #466 #471 #449 #454 #455 #456 #457 #474 #475 #476 #477 #478 #479 #485 #480 #481 #482 #483 #484), then #488 #489 (Pi 1.0), #487, #486, and the QA fixes #490 #491 #492 #493 #494 #495 #496, bump #498. #442 closed (superseded by #477). #395 untouched.
- **Installed:** alpha.60 (Day refused to build) → alpha.61 (#491) → alpha.62 (#493–#496), Mac and dev-brian. Full suite at alpha.62: 11525 pass, 0 fail.
- **Pi 1.0:** the Mac and dev-brian run the custom core at upstream v1.0.0 (get-theo-ai/ai-sharing#32).
- **Setup mirror:** get-theo-ai/ai-sharing#33 (tend fb5cb2fe) and #34 (#494's row ids).
- **QA route:** the Mac's screen was locked, so desktop QA ran through the mobile web harness against the installed daemon, plus the Android emulator (tend-phone) against an isolated daemon. Checks that need the native shell are left for Brian.

## Ledger

Q = bug found, D = decision taken for Brian, V = verified, N = note, NQ = not checked by hand, H = harness quirk.

| # | Where | Symptom | Cause | Fix | State |
|---|---|---|---|---|---|
| Q1 | tests, #468 | "compaction is the program's own busy word" failed 5/30 under load | wait matched the agent's echo before the settle reconcile added the user row | test waits for the user row (463bc89fc on release/alpha-60; same fix in #472) | fixed |
| Q2 | phone, Android | phone never reached the daemon page: "does not belong to this local connection origin" | native proxy refused the launcher's cross-site top-level navigation | #480 | fixed, merged, verified on emulator |
| Q3 | phone, Android | white status-bar icons on light launcher/app | mobile-project patch forced white icons (leftover from dark-only launcher) | #481 | fixed, merged, verified on emulator |
| Q4 | phone, Android | landscape draws under system bars | Android WebView reports only the cutout through env(safe-area-inset-*); in landscape top is 0 | native TendSystemBars bridge + --system-inset-* vars (#482) | fixed, merged, verified on emulator |
| Q5 | renderer Settings | stations folder always `~/.config/tend/stations` | hardcoded in page-client.ts:154 | stations.list returns the daemon directory (#483) | fixed, merged, verified in harness |
| Q6 | Workers | failed turn listed as DONE/settled, green dot | adapters wrote the turn-ending error as an ordinary system note | error note kind + failed status (#484); Claude Code subtype gap open | fixed, merged, verified on emulator |
| Q7 | #472 × #449 | a Day double could mail its Worker through base `sessions.send`, skipping Day's checker (procedures.test "reviewed grant is invisible…") | #472 put sessions.send in AGENT_BASE_TOOLS; base reach never runs grant review | DECISION (mine, for Brian to check): a reviewed grant shadows base sessions.send for the sessions it covers; other agents still send freely (d7ea5384f in #449's slice) | fixed — DECISION to check |
| Q8 | #474 | 14 acceptance tests: "sessions.prompt.recall must be a string or null" | acceptance drive helpers send no recall; #474 didn't run tests/acceptance | recall: null in the helpers | fixed |
| Q9 | #476 | station-vocabulary guard: `context` in prs/checks.ts | GitHub's field name | scoped vocabulary entry | fixed |
| Q10 | #466 | optimistic-by-default gate: Pantry Presses disabled while busy | gate landed on main after #466 branched | useIntents (Release/Stop optimistic) | fixed |
| D1 | #473 × #449 | double's reply: answer-tagged mail (#473) vs plain prompt with requestId (#449) | — | DECISION: plain prompt per #449's ruling; unused answer tag removed | decided |
| Q11 | #474 | tests/acceptance/conversation.gate.ts calls sessions.prompt without recall (~15 places); gate is outside the default suite | same as Q8 | #497: recall: null in all 14 calls, plus the pi-import scene's parent assertion (Pi 1.0 writes a system entry first); gate 12/12 | fixed |
| D2 | Q7 consequence | Day doubles can no longer mail their Worker directly: their reviewed grants carry replyToWorker, not sessions.send, so direct sends are refused; replies still pass the checker via replyToWorker. Day's assistant carries sessions.send, so its mail to workers is now reviewed | — | consistent with "every call a double makes toward a worker passes Day's checker" — Brian to confirm | decided |
| Q12 | Pi 1.0 × Tend | every conversation would open with the whole system prompt as a JSON row | Pi ≥0.99 persists role:"system" messages; pi-transport itemOfMessage has no system case | #488: the first system message is no row; later ones are one "Tools changed / Prompt changed" note | fixed, merged, verified on emulator with Pi 1.0 |
| Q13 | merge chain | #476's refactor gave lib `oneLine` a second argument while the Day stack made it one-argument | parallel edits to examples/stations/brian/lib/text.ts | kept one-arg oneLine + clockOf; widget calls clip(oneLine(x), n) (e2cdc305b on #476's slice) | fixed |
| Q14 | Tend verification | tooling/verification/live-pi.ts gets no model on first transcript read; live-pi-guidance reports "configured program unavailable" — same on Pi 0.85.1 | Tend-side, unknown | follow-up REL-07 | open |
| Q15 | Mac Pi | Mac was running published Pi 0.85.1 with NO custom core (extensions inert in compat mode) | custom core never installed / lost | Pi 1.0 + custom core installed via build-install.sh (get-theo-ai/ai-sharing#32, merged; dev-brian too) | fixed |
| D3 | Pi 1.0 settings | 1.0 defaults to fullscreen TUI; built-in MCP duplicates pi-mcp-adapter | — | DECISION (agent, conservative): `"tuiMode": "regular"` and `"extensions": ["-builtin:mcp"]` keep today's behaviour — remove tuiMode if you want fullscreen | decided |
| D4 | Pi 1.0 patch 0001 | patched executeTool now counts a returned isError:true as an error (1.0's model path does) | parity rule of the patch | accepted: pr-tools / mcp-code-mode isError results are real errors | decided |
| D5 | Pi 1.0 ordering | Pi 1.0 went onto the Mac before Tend's system-message fix ships, so new Pi sessions in the installed alpha.59 show the system prompt as a note until alpha.60 is installed | Brian asked for Pi 1.0 before QA | accepted short window; alpha.60 carries the fix | decided |
| N1 | ai-sharing | untracked brian-setup/pi/agent/extensions/adrafinil.ts and brian-setup/opencode/plugins/adrafinil.ts in the checkout — not ours, not committed; Pi loads the extensions one | — | left untouched for Brian | note |
| N2 | Pi codemode | nested tool calls (parentToolCallId) would draw as top-level tools if codemode is ever enabled | — | not needed now (codemode off); part of SDK-15 | note |
| Q16 | merge chain | GitHub kept #454 "dirty/unmergeable" after its base was retargeted to main although the branch sat directly on main | stale mergeability after retarget | re-pushed an identical commit with a new SHA; merge script now waits and nudges once | fixed (process) |
| Q17 | #488 × #474 | #488's new tests called sessions.prompt without recall (runtime refusal) | #488 branched before #474 | recall: null in two tests | fixed |
| Q18 | tests | tooling/visual/board-proof.test.ts "a dot follows each pointer…" failed once under a parallel suite run; 25/25 alone ×4 and on main | load-sensitive | follow-up REL-08 | open |
| D6 | #442 | closed, not merged | its README+prototype landed through #477; rebased it was empty | DECISION: close as superseded | decided |
| D7 | #486 | merged (Pi 1.0 opportunities ticket SDK-15) | docs only, created after the merge list | DECISION: merged so the ticket is on main | decided |
| D8 | #482 × #481 | Android bridge imports anchored on `import androidx.activity.enableEdgeToEdge` after #481 dropped the WindowCompat import | — | DECISION (chain agent): keep #481's behaviour + #482's bridge; device check in phone QA | decided |
| D9 | #487 | merged only its 9 own commits; its copies of #475/#478/#479/#485 were dropped as already on main | — | — | decided |
| N3 | Mac Pi | Pi agents on the Mac fail "API key auth failed for provider litellm … resolve-litellm-key.sh" | ~/.config/pi/secrets/resolve-litellm-key.sh does not exist on the Mac (only openai-api-key); same before Pi 1.0 | not touched (secrets are yours) — Mac Pi workers on litellm models cannot answer until it exists | note |
| V1 | phone alpha.60 | verified on emulator: paired+connected (Q2), dark status icons on light (Q3), landscape clear of bars (Q4), failed turn reads "failed" red (Q6), Pi 1.0 system prompt not shown as a row (Q12) | — | — | pass |
| Q19 | installed alpha.60 | Day station refused to build: No matching export in "tend-builtin:tend/kit" for NOTICE_HEADLINE_MAX / NOTICES_MAX | Day's controller imports presentation.ts, which reads the notice bounds as values; the controller half of the kit served only board authoring | #491 serves them; shipped as alpha.61 | fixed |
| Q20 | test gap | nothing in tend's suite builds every example station through the daemon's station-build, so a controller importing a view-only kit name passes every test and fails only on install | — | #492: controllers-build.test.ts builds all 8 example stations through the daemon (red before #491, green on main) | fixed |
| Q21 | Mac screen | the Mac's screen is locked, so desktop QA through screenshots is impossible (password entry is prohibited) | Brian AFK | QA through the mobile web harness against the installed daemon + the Android emulator; native-shell-only checks deferred to Brian | note |
| N4 | devbox ai-sharing | brian-setup/pi/lessons.md has an uncommitted local edit on dev-brian (Pi's own lessons file) | — | left in place; pull fast-forwarded around it | note |
| Q22 | CLI | `tend board` and `tend sessions` never return against the live alpha.61 daemon (health answers instantly) | the board snapshot (2.2 MB) arrives as a begin/34 gzip blocks/end object transfer; firstSnapshot only waited for a plain snapshot line, with no deadline | #493: decode with createStreamObjectConsumer, bounded wait (exit 3 with a sentence) | fixed |
| Q23 | install + mirror | after installing alpha.61 with the mirror merged, 5 remote stations sat "outdated" and Workers "failing: requests.list does not know the key contextId" until each was reloaded by hand | the old Workers build (pre-rename key) keeps running until its new version is loaded; outdated stations wait for a press | reloaded all six from Settings › Stations; all 8 active | fixed by hand — follow-up REL-06 |
| Q24 | Settings › Stations | Shells briefly read "build failed: Publication authority reconciliation is busy; retry." with no Reload press, then recovered by itself within ~15 s | a retryable busy is surfaced as a terminal build failure | #496: PublicationAuthorityBusy leaves the station pending and the pass continues | fixed |
| V2 | alpha.61 harness | verified against the installed daemon: all 8 stations active after reload; new Worker on dev-brian (fresh monorepo clone, Opus 5.5 medium) answered "ok"; `tend send --delivery queue` mail landed as a Messages block signed "the user" and was answered (#472); a send without delivery is refused by the CLI; ↑ recalls the typed prompt, not the mail (#474); Settings shows the daemon's real stations directory (#483); Settings › Agents shows the fallback ladder with its three rules (#462) | — | — | pass |
| Q25 | renderer | ~500 React "two children with the same key" errors naming "Create Realtime Identity Boundary Ticket" (two Workers share that title) | a list keyed by a display title, not the session id | #494: child rows keyed by a required id (InsideRow); menus by position; setup mirrored (ai-sharing#34) | fixed |
| Q26 | Settings › Agents | the page paints empty for ~5 s before its content appears | the section waits for a read with no loading state | #495: "Reading the agent settings…" Wait; Credentials got the same in #499 (ships in the next alpha) | fixed |
| H1 | harness | typing into inputs through the browser automation doesn't fire React onChange; form_input does | harness/CDP quirk, not the app (typing works on the phone) | — | note |
| V3 | alpha.61 harness | verified: PRs station (Needs you / Landed / stacks), the held-PR decision desk for #3438 (rail, worker's words, one option with consequence; old hold shows "conversation is gone, and its board with it"), Day (goals, rail, Day/Night/AFK, Wrap up), Pantry (0/15 leased, 10 stray stacks, Stop only on the running one), Retrospective (run, 2 findings, kept), Backlog (Linear rows with Spec) | — | — | pass |
| Q27 | Backlog header | the station title is squeezed to "B… / Li…" by the filter chips at 1440 px | header row gives the chips priority over the title | #500 (chips move under the header) + setup mirror get-theo-ai/ai-sharing#35; verified live after reload | fixed |
| NQ1 | not QA'd by hand | board gestures (#475 ⌘G/⌘⇧G groups, #478 colours, #479 focus glide), the PR checks widget on a live PR (#476), Day assistant/Night flows (#449/#454–#457), Pantry leases (#466) — need either the unlocked Mac (native shell) or real side effects (pushing, leasing DBs) | screen locked; actions with real side effects not pressed | covered by their suites (examples 2905 pass) and the PR evidence; left for Brian's morning pass | note |
| V4 | alpha.62 | installed on the Mac and dev-brian; full suite 11525 pass / 0 fail; all 8 stations active after one Workers reload; `tend board` / `tend sessions` return (#493); Workers renders both same-titled rows with 0 duplicate-key errors (#494); Backlog header readable (#500) | — | — | pass |
| N5 | phone | the phone run is on alpha.60's code (Q2–Q6, Q12 verified there); #494–#500 touch shared renderer rows and Settings but no phone shell code, so it was not re-run on alpha.62 | — | — | note |
| N6 | not yet installed | #497 (gate test), #499 (Credentials loading) are on main and ship in the next alpha; #500's station half is live through the mirror | — | — | note |

## Decisions for Brian to check

- **Q7/D2:** a reviewed grant shadows base `sessions.send` for the sessions it covers. Day doubles therefore reach their Worker only through `replyToWorker` (checked), and Day's assistant's mail to workers is now reviewed.
- **D1:** the double's reply stays #449's plain prompt with a requestId; #473's unused `answer` mail tag is removed.
- **D3:** Pi 1.0 keeps `"tuiMode": "regular"` and `"extensions": ["-builtin:mcp"]`. Delete `tuiMode` for fullscreen.
- **D6/D7:** #442 closed as superseded; #486 merged.
- **Mirror:** the setup's Workers `messaging/` port is deleted (tend retired `actions.workers.message`); Pantry is added on machine `dev-brian` with its Workers switch left off; the setup directory stays `contexts/` (the rename is ST-32); `agent-policy.json` is mirrored but not applied.

## Follow-ups filed

- [REL-06](06-reload-refused-running-station.md): a station whose running build the new daemon refuses should not wait for a press (Q23).
- [REL-07](07-live-pi-verification.md): `tooling/verification/live-pi*.ts` fail on Pi 0.85 and 1.0 (Q14).
- [REL-08](08-board-proof-pointer-flake.md): the `board-proof` pointer test flakes under a parallel run (Q18).

## Comments

2026-10-02 — CQ-02 examples test isolation incident: one retrospective test
called `asksRecord()` after its environment setup was moved to an explicit
isolated root, so it wrote three fake asks (`ask:waiting`, `ask:allowed`,
`ask:other-run`) to the real state directory. The observed asks file and
backup contained test records; prior real records are unknown, not proven
absent. The default path was removed and station tests now pass isolated
state roots explicitly (20bc532e4). Cleanup was denied and was not retried;
Brian was informed and owns cleanup. No further live-state access is allowed.
