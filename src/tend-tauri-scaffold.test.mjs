import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("tauri scaffold points at the static tend app and avoids old engine resources", () => {
	const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
	assert.equal(config.productName, "Tend");
	assert.equal(config.identifier, "com.michiadas.tend");
	assert.equal(config.build.frontendDist, "../app");
	assert.equal(config.app.withGlobalTauri, true);
	assert.equal(config.app.windows[0].title, "Tend");
	assert.deepEqual(config.bundle.resources ?? {}, {});

	const main = readFileSync("src-tauri/src/main.rs", "utf8");
	assert.match(main, /fn tend_dispatch/);
	assert.match(main, /tend_command_names/);
	assert.match(main, /request\.command == "tend_board_get"/);
	assert.match(main, /request\.command == "tend_session_enter"/);
	assert.match(main, /request\.command == "tend_session_detach"/);
	assert.match(main, /request\.command == "tend_session_move"/);
	assert.match(main, /request\.command == "tend_working_session_prepare"/);
	assert.match(main, /request\.command == "tend_working_session_start"/);
	assert.match(main, /request\.command == "tend_monitor_runtime"/);
	assert.match(main, /request\.command == "tend_scaffold"/);
	assert.match(main, /request\.command == "tend_models"/);
	assert.match(main, /request\.command == "tend_execute_intent"/);
	assert.match(main, /request\.command == "tend_list_prs"/);
	assert.match(main, /request\.command == "tend_ssh_hosts"/);
	assert.match(main, /request\.command == "tend_session_suggest_name"/);
	assert.match(main, /request\.command == "tend_session_rename"/);
	assert.match(main, /request\.command == "tend_session_upload_prepare"/);
	assert.match(main, /request\.command == "tend_session_upload_transfer"/);
	assert.match(main, /request\.command == "tend_session_files_list"/);
	assert.match(main, /request\.command == "tend_session_file_preview"/);
	assert.match(main, /request\.command == "tend_session_review_prepare"/);
	assert.match(main, /request\.command == "tend_session_review_snapshot"/);
	assert.match(main, /request\.command == "tend_session_review_decide"/);
	assert.match(main, /request\.command == "tend_session_terminal_attach"/);
	assert.match(main, /request\.command == "tend_session_terminal_write"/);
	assert.match(main, /request\.command == "tend_session_terminal_resize"/);
	assert.match(main, /request\.command == "tend_session_terminal_close"/);
	assert.match(main, /TEND_TERMINAL_OUTPUT|tend_terminal/);
	assert.doesNotMatch(main, /tend-command-cli|dispatch_with_node/);
	assert.doesNotMatch(main, /habitat|sidecar|EngineProcessState|t3code/);
});

test("static app shell is self-contained and loads the Tauri command bridge", () => {
	const html = readFileSync("app/index.html", "utf8");
	const js = readFileSync("app/main.js", "utf8");
	const css = readFileSync("app/styles.css", "utf8");

	assert.match(html, /<main class="board-shell"/);
	// Canonical profiles carry `.target`; `sshTarget` exists only on outgoing
	// requests (applyTransport). Reading it off activeProfile is the bug that
	// parked every remote's board order under the "local" key — keep it dead.
	assert.doesNotMatch(js, /activeProfile\?\.sshTarget/);
	// 024 slice 7: the morph choreography is a tombstone — navigation is instant
	// cuts (sidebar / drag / digits); no flyer layer, holds, or landing flash.
	assert.doesNotMatch(html, /id="morphs"/);
	assert.doesNotMatch(js, /runMorph|holdForMorph|morph-rects|m-hold|hero-in|landedflash/);
	assert.doesNotMatch(css, /\.morph\b|m-hold|hero-in|landedflash/);
	// 024 slice 2: the agent-manager sidebar is the persistent summary.
	assert.match(html, /id="sidebar"/);
	assert.match(html, /id="sb-contexts"/);
	// The board is the hero: no top bar — the only chrome is a blended status bar.
	// The Refresh button is gone (the board hot-reloads; manual refresh is in the menu).
	assert.match(html, /id="statusbar"/);
	assert.doesNotMatch(html, /class="topline"/);
	assert.doesNotMatch(html, /id="refresh-board"/);
	assert.match(css, /\.statusbar/);
	assert.doesNotMatch(js, /#refresh-board/);
	assert.match(js, /visibilitychange/);
	// Ticket 018: agent-authored surfaces render through the inert view-schema path
	// (validated descriptors -> DOM-free view -> textContent-only DOM), with action
	// affordances routed through an intent id, never a command string.
	assert.match(js, /from "\.\/vendor\/core\/view-schema\.js"/);
	assert.match(js, /function (mountView|renderSurface)\(/);
	assert.match(js, /data-intent/);
	assert.match(css, /\.vs-card/);
	// The top "New Flight" card is gone — session creation is per-context now.
	assert.doesNotMatch(html, /id="manual-flight"/);
	assert.doesNotMatch(html, /id="working-session-form"/);
	// Per-context "+ New session" CTA + form live on the cloned context template.
	assert.match(html, /id="context-template"/);
	assert.match(html, /class="new-session-cta"/);
	assert.match(html, /class="new-session-form"/);
	assert.match(html, /class="new-session-branch"/);
	assert.match(html, /class="monitor-list"/);
	// The PR picker is the shared custom dropdown now, not a native <select>.
	assert.doesNotMatch(html, /class="new-session-pr-select"/);
	assert.doesNotMatch(html, /<select/);
	assert.match(html, /class="new-session-pr-trigger dropdown-trigger"/);
	assert.match(html, /class="new-session-pr-menu dropdown-menu"/);
	// Session naming is FULLY AUTOMATIC: the manual name input + ✨ generate
	// button are gone from the new-session form entirely.
	assert.doesNotMatch(html, /class="new-session-name(-btn| |")/);
	assert.doesNotMatch(html, /Generate a name from the PR/);
	assert.doesNotMatch(html, /✨/);
	assert.match(html, /class="new-session-prompt"/);
	assert.match(html, /class="new-session-fresh"/);
	assert.match(html, /class="new-session-state status-pill"/);
	// Custom in-app profile dropdown replaces the native <select>; it reuses the
	// shared dropdown classes so both pickers look + behave identically.
	assert.doesNotMatch(html, /id="profile-select"/);
	assert.match(html, /id="profile-trigger"/);
	assert.match(html, /id="profile-menu"/);
	assert.match(html, /class="profile-trigger dropdown-trigger"/);
	assert.match(html, /class="profile-menu dropdown-menu/);
	// The add-remote flow is a Codex-style modal: the DEFAULT step lists the hosts
	// in ~/.ssh/config as selectable rows; "Add manually" is a deliberate 2nd step.
	assert.match(html, /id="remote-host-list"/);
	assert.match(html, /id="remote-add-manual"/);
	assert.match(html, /id="remote-manual-view"/);
	// Behavioral invariants the renderer relies on, locked in statically: the modal
	// is a labelled dialog, the host list is a listbox, "Add" ships DISABLED (enabled
	// only on selection), and the manual SSH host is required (empty submit → native hint).
	assert.match(html, /id="remote-modal"[^>]*role="dialog"[^>]*aria-modal="true"/);
	assert.match(html, /id="remote-host-list"[^>]*role="listbox"/);
	assert.match(html, /id="remote-add-selected"[^>]*\bdisabled\b/);
	assert.match(html, /id="remote-manual-target"[^>]*\brequired\b/);
	// The old inline add-remote popover + its host-picker dropdown are gone.
	assert.doesNotMatch(html, /id="profile-form"/);
	assert.doesNotMatch(html, /id="profile-host-trigger"/);
	// New-context flow: a board CTA opens a modal asking only name + intent; the
	// intent is required so the agent always has something to start the spec from.
	assert.match(html, /id="new-context"/);
	assert.match(html, /id="context-modal"[^>]*role="dialog"/);
	assert.match(html, /id="context-name"/);
	assert.match(html, /id="context-intent"[^>]*\brequired\b/);
	assert.match(html, /id="context-create"/);
	// The model picker is a dropdown whose options come from pi (dynamic, not hardcoded).
	assert.match(html, /id="context-model-trigger"/);
	assert.match(html, /id="context-model-menu"/);
	assert.match(html, /id="session-panel"/);
	// Terminal-first in-session view: terminal + exit controls present
	assert.match(html, /id="terminal-output"/);
	assert.match(html, /id="terminal-state"/);
	assert.match(html, /id="exit-session"/);
	assert.match(html, /id="close-session"/);
	assert.match(html, /id="session-notice"/);
	// Dashboard panels must NOT appear in the session view
	assert.doesNotMatch(html, /id="upload-tray"/);
	assert.doesNotMatch(html, /id="workspace-files-panel"/);
	assert.doesNotMatch(html, /id="file-preview-panel"/);
	assert.doesNotMatch(html, /id="diff-state"/);
	assert.match(html, /vendor\/xterm\.js/);
	assert.doesNotMatch(html, /id="terminal-input"/);
	assert.match(html, /app\/main\.js|\.\/main\.js/);
	assert.match(js, /tend_board_get/);
	assert.match(js, /tend_session_enter/);
	assert.match(js, /tend_session_detach/);
	assert.match(js, /tend_session_move/);
	assert.match(js, /tend_monitor_runtime/);
	assert.match(js, /function operateMonitor\(/);
	assert.match(js, /function monitorActionButton\(/);
	assert.match(js, /function runMonitorOnce\(/);
	// Board hardening: monitor scheduler-health (failures / circuit / dead-letters)
	// is composed into a warning fragment and folded into the board signature.
	assert.match(js, /function monitorHealth\(/);
	assert.match(js, /function monitorHealthText\(/);
	assert.match(css, /\.monitor-warning/);
	// Per-session live activity: a pure classifier (turn|idle|stale) drives a
	// data-activity attr + pulsing dot. (minuteBucket died with boardSignature —
	// heartbeats patch in place now, so there is no poll-churn to dampen.)
	assert.match(js, /function sessionActivity\(/);
	assert.doesNotMatch(js, /function minuteBucket\(/);
	assert.match(js, /row\.dataset\.activity/);
	assert.match(css, /\[data-activity="turn"\]|\.session-activity-dot/);
	// Inbox sections render the newest few event lines (status + preview + time) with
	// a stuck badge for failed/dead-lettered events, instead of a bare count.
	assert.match(js, /function sectionItems\(/);
	assert.match(js, /function sectionEventLineText\(/);
	assert.match(css, /\.section-event-row/);
	// The status bar carries a board summary line, composed from data.summary.
	assert.match(html, /id="board-summary"/);
	assert.match(js, /function renderBoardSummary\(/);
	assert.match(css, /\.statusbar-summary/);
	// Bounded polling: a self-scheduling setTimeout loop (not a fixed setInterval),
	// keeping the .unref() guard the headless bootstrap test depends on.
	assert.match(js, /function scheduleBoardPoll\(/);
	assert.doesNotMatch(js, /setInterval\(/);
	assert.match(js, /typeof boardPollTimer\.unref === "function"/);
	// Reimagine slice 5: the journal feed drives the live floor. The minute-bucketed
	// board signature is a TOMBSTONE (heartbeats patch in place via board-reduce;
	// event-class records debounce one quiet reload) and the feed modules are wired.
	assert.doesNotMatch(js, /function boardSignature\(/);
	assert.doesNotMatch(js, /lastBoardSignature/);
	assert.match(js, /from "\.\/vendor\/core\/feed-source\.js"/);
	assert.match(js, /from "\.\/vendor\/core\/feed-channel\.js"/);
	assert.match(js, /from "\.\/vendor\/core\/board-reduce\.js"/);
	assert.match(js, /applyJournalRecords\(/);
	// Fractal slice 3: the Board screen replaces grid+rail. The rail and its
	// rendering are TOMBSTONES; the classifier LIVES and now feeds a headline
	// strip (need-you count + cause breakdown + automation state) and dense
	// context cards (cause rollup rows + state rows + machinery footer) built
	// from the pure board-screen models.
	assert.doesNotMatch(html, /board-rail|rail-waiting-badge/);
	assert.doesNotMatch(js, /renderRail|renderWaitingGroup|renderAutomationNotice/);
	assert.doesNotMatch(css, /\.board-rail|\.rail-group|\.automation-notice/);
	assert.match(js, /from "\.\/vendor\/core\/rail-groups\.js"/);
	assert.match(js, /classifyAttention\(/);
	assert.match(js, /from "\.\/vendor\/core\/board-screen\.js"/);
	assert.match(js, /boardHeadline\(/);
	assert.match(js, /contextCard\(/);
	assert.match(js, /function renderBoardHead\(/);
	assert.match(html, /id="board-head"/);
	assert.match(html, /class="cv-viewport"/);
	assert.match(html, /class="ctx-card"/);
	assert.match(html, /class="ctx-head"/);
	assert.match(html, /class="ctx-rows"/);
	assert.match(css, /\.board-head/);
	assert.match(css, /\.bh-count/);
	assert.match(css, /\.ctx-card/);
	assert.match(css, /\.ctx-head/);
	assert.match(css, /\.row\.cause/);
	assert.match(css, /\.chip\.bad/);
	// Automation facts live in the headline now; paused automation gets a
	// one-click Resume all there.
	assert.match(js, /function resumeAllMonitors\(/);
	// Fractal slice 4: the Context screen. Navigation runs through the pure
	// screen-model (descend on ctx-head, rise on back/Esc — instant swaps until
	// the slice-6 morphs). The context owns the cause slab (Retry all / Dismiss
	// all + per-member actions) and the mon-cards WITH actions; the board card
	// foot compacts to one-line .mach entries.
	assert.match(js, /from "\.\/vendor\/core\/screen-model\.js"/);
	assert.match(js, /from "\.\/vendor\/core\/context-screen\.js"/);
	assert.match(js, /contextScreen\(/);
	assert.match(js, /descend\(/);
	assert.match(js, /function renderScreen\(/);
	assert.match(js, /function renderContextScreen\(/);
	assert.match(html, /id="context-screen"/);
	// Fractal slice 5: the Session screen. The floating self-hiding HUD is a
	// TOMBSTONE — its controls live in a slim always-visible scr-head above
	// the terminal (back ‹ rises to the context, breadcrumb from crumbs(),
	// state badge, title, meta, error banner on failed). The location hash
	// mirrors the screen state so a reload deep-links back.
	assert.doesNotMatch(`${html}\n${css}`, /session-hud/);
	assert.match(html, /id="session-head"/);
	assert.match(js, /function renderSessionScreen\(/);
	assert.match(js, /crumbs\(/);
	assert.match(js, /formatScreenHash\(/);
	assert.match(js, /parseScreenHash\(/);
	assert.match(css, /\.scr-session/);
	assert.match(css, /\.crumb/);
	assert.match(css, /\.err-banner/);
	// (Fractal slice 6's morph choreography retired in 024 slice 7 — the
	// tombstone assertions live in the app-shell test above; navigation is
	// instant cuts. morph-rects.js remains in core as the tested record.)
	assert.match(css, /prefers-reduced-motion/);
	// Fractal slice 7: the pane multiplexer (design rule 5). 1-4 panes, each
	// owning one screen-model state; ⌘click/⧉ opens the target in a split;
	// focused-pane underline only when n≥2; ONE feed subscription fans out.
	assert.match(js, /from "\.\/vendor\/core\/pane-layout\.js"/);
	assert.match(js, /addPane\(/);
	assert.match(js, /closePane\(/);
	assert.match(js, /focusPane\(/);
	assert.match(html, /id="workspace"/);
	assert.match(css, /#workspace\[data-n="2"\]/);
	assert.match(css, /#workspace\[data-n="4"\]/);
	assert.match(css, /\.pane-head/);
	assert.match(css, /\.pane\.focused/);
	assert.match(css, /\.split\b/);
	// Fractal slice 8: attention routing. `n`/`p` cycle the waiting folds
	// (skip-visible-in-any-pane), 1-9 jump to contexts, the need-you chip and
	// the board-head Next fire button ride the same router; keys are inert
	// while typing. The primary pane's no-op ✕ is hidden (slice-7 wart).
	assert.match(js, /from "\.\/vendor\/core\/attention-route\.js"/);
	assert.match(js, /nextFire\(/);
	assert.match(js, /function handleAttentionKeys\(|function attentionKeydown\(/);
	assert.match(js, /data-act="next-fire"|id="next-fire"/);
	assert.match(css, /\.scr-head/);
	assert.match(css, /\.slab\b/);
	assert.match(css, /\.slab-reason/);
	assert.match(css, /\.sl-row/);
	assert.match(css, /\.grp-label/);
	assert.match(css, /\.mon-card/);
	assert.match(css, /\.mach\b/);
	assert.match(js, /function toggleTerminalFullscreen\(/);
	assert.match(css, /\.session-fullscreen/);
	// Reimagine slices 9-11: the bidirectional surfaces. Review + Docs panels
	// toggle beside the shell in the focused-session HUD (terminal stays the
	// hero; the panel SWAPS the terminal pane, per locked Spec B); question-forms
	// render interactively and submit through the ask-form fold to the spine;
	// review decisions stay hash-bound with a double-confirmed destructive reject.
	assert.match(html, /id="toggle-review"/);
	assert.match(html, /id="toggle-docs"/);
	assert.match(js, /from "\.\/vendor\/core\/diff-doc\.js"/);
	assert.match(js, /from "\.\/vendor\/core\/ask-form\.js"/);
	assert.match(js, /buildAskSubmission\(/);
	assert.match(js, /function renderReviewPanel\(/);
	assert.match(js, /function renderDocsPanel\(/);
	assert.match(js, /function renderQuestionForm\(/);
	assert.match(js, /tend_session_review_snapshot/);
	assert.match(js, /tend_session_review_decide/);
	assert.match(js, /tend_session_files_list/);
	assert.match(js, /tend_session_file_preview/);
	assert.match(js, /tend_session_feedback/);
	assert.match(js, /tend-review-drafts:/);
	assert.match(js, /STALE_REVIEW_DIFF/);
	assert.match(css, /\.review-panel/);
	assert.match(css, /\.docs-panel/);
	// Ticket 001: the spatial canvas replaced the slice-13 order store. Contexts
	// are PLACES with persisted coordinates (canvas-layout core, per-profile
	// tend-canvas store); the ctx-head drags the place (pointer drag, not HTML5),
	// and the sidebar + card DOM order derive from the reading order.
	assert.match(js, /from "\.\/vendor\/core\/canvas-layout\.js"/);
	assert.match(js, /readingOrder\(/);
	assert.match(js, /function configurePlaceDrag\(/);
	assert.match(js, /tend-canvas:/);
	assert.match(js, /function ensureBoardTile\(/);
	assert.match(css, /\.cv-world/);
	assert.doesNotMatch(js, /application\/x-tend-context/, "the context-reorder drag is a tombstone");
	// Triage hygiene survives the rail: thirteen clones of one failure read as
	// ONE cause row with a count, reasons are sanitized, titles keep their PR
	// numbers.
	assert.match(js, /groupWaitingByCause\(/);
	assert.match(js, /smartTruncate\(/);
	// Monitors tell the truth: a stopped monitor is never success-green.
	assert.doesNotMatch(js, /stopped[^:]*:\s*"ok"|"stopped"\s*\?\s*"ok"/);
	// The Wire never renders as silent dead space — quiet states say why.
	assert.match(js, /function wireEmptyMessage\(/);
	// Remote transport state is surfaced through the DOM-free reducer module.
	assert.match(js, /from "\.\/vendor\/core\/transport-state\.js"/);
	assert.match(js, /reduceTransport\(/);
	assert.match(js, /function setTransportState\(/);
	assert.match(css, /\[data-state="reconnecting"\]/);
	// Board-level session kill: an ✕ SIBLING of the row button (the row is a
	// <button>; nesting one is invalid) that stops a live session or archives an
	// ended one via tend_session_close, confirm-gated.
	assert.match(js, /function sessionKillButton\(/);
	assert.match(js, /function closeSessionFromBoard\(/);
	assert.match(js, /tend_session_close/);
	assert.match(js, /window\.confirm\(/);
	assert.match(css, /\.session-kill/);
	assert.match(css, /\.row\.is-closing/);
	assert.match(js, /action: "tick"[\s\S]*action: "dispatch"/);
	assert.doesNotMatch(js, /\["start", "stop", "tick", "dispatch"\]/);
	assert.match(js, /function moveSession\(/);
	// Session movement is direct-manipulation now: drag a session card onto another
	// agent context. The old move dropdown must not reappear.
	assert.match(js, /row\.draggable = true/);
	assert.match(js, /function configureSessionDropTarget\(/);
	assert.match(js, /addEventListener\("drop"/);
	assert.doesNotMatch(js, /renderSessionMoveMenu|session-move/);
	assert.match(js, /tend_working_session_start/);
	// Per-context session creation: reuses the start command + lists PRs for pr-input contexts.
	assert.match(js, /tend_list_prs/);
	// The add-remote modal lists ~/.ssh/config hosts via a transport-aware command,
	// then renders them as selectable rows (list-first; manual entry is a 2nd step).
	assert.match(js, /tend_ssh_hosts/);
	assert.match(js, /function openRemoteModal\(\)/);
	assert.match(js, /function loadRemoteHosts\(/);
	// The dialog keeps Tab focus contained (accessible modal).
	assert.match(js, /function remoteFocusables\(\)/);
	assert.doesNotMatch(js, /openRemoteProfileForm|profileHostDropdown|loadSshHosts/);
	// New-context flow: scaffold via tend_scaffold, then open a primed session
	// whose prompt is built from the user's intent. The id is a derived slug.
	assert.match(js, /tend_scaffold/);
	assert.match(js, /function submitNewContext\(/);
	assert.match(js, /function slugifyContextId\(/);
	assert.match(js, /function contextAuthoringPrompt\(/);
	// The New-context dialog also traps Tab focus (accessible modal).
	assert.match(js, /function contextFocusables\(\)/);
	// The model picker is populated dynamically from pi's model list, with raw
	// "provider/model" ids formatted into readable labels.
	assert.match(js, /tend_models/);
	assert.match(js, /function loadContextModels\(/);
	// The raw-id → readable-label formatter lives in the shared model-label module
	// (imported, not defined inline), so it is unit-testable under node.
	assert.match(js, /from "\.\/vendor\/core\/model-label\.js"/);
	assert.match(js, /formatModelLabel\(/);
	// Session naming is FULLY AUTOMATIC. The manual ✨ button + name-field
	// helpers are gone; the renderer auto-assigns names at creation and upgrades
	// placeholder names in the background once a session gains context.
	assert.doesNotMatch(js, /suggestSessionName|updateNameButtonState|newSessionNameContext/);
	assert.doesNotMatch(js, /new-session-name/);
	// Curated creature placeholders come from the shared session-names module.
	assert.match(js, /from "\.\/vendor\/core\/session-names\.js"/);
	assert.match(js, /pickCreatureName|isCreatureName/);
	// At creation the auto-name is threaded into the start request as request.name.
	assert.match(js, /request\.name = await autoNameForNewSession|request\.name = pickCreatureName/);
	// The suggest-name backend command still powers the auto-name + upgrade pass.
	assert.match(js, /tend_session_suggest_name/);
	// The background upgrade pass persists a better name via the rename command.
	assert.match(js, /upgradeSessionNames/);
	assert.match(js, /tend_session_rename/);
	// One shared custom-dropdown helper drives BOTH the profile + PR pickers.
	assert.match(js, /from "\.\/custom-dropdown\.js"/);
	assert.match(js, /createCustomDropdown/);
	// The native <select> PR picker is gone from the renderer.
	assert.doesNotMatch(js, /new-session-pr-select/);
	assert.match(js, /newSessionStartRequest/);
	assert.match(js, /function configureNewSession\(node, context\)/);
	assert.match(js, /context.newSession/);
	assert.match(js, /TEND_WORKING_REPO_URL/);
	assert.match(js, /request\.repoUrl = repoUrl/);
	// Repo resolution: context record > console/e2e global > the personal
	// michiadas repo. Tend must NEVER default to a work repo (Brian 2026-07-02).
	assert.match(js, /function resolveContextRepoUrl\(/);
	assert.match(js, /context\?\.repoUrl/);
	assert.match(js, /DEFAULT_WORKING_REPO = "git@github\.com:brianjmeier\/michiadas\.git"/);
	assert.doesNotMatch(js, /theo|worklane|monorepo/i);
	// The window owns attachment locally; the session view follows it, not the
	// backend/devbox focus.
	assert.match(js, /let attachedSessionId/);
	assert.doesNotMatch(js, /manualFlight/);
	assert.match(js, /classList\.add\("session-active"\)/);
	// The attach request is built by the shared bridge helper (which stamps
	// sessionId: session.id); the renderer imports and calls it per pane.
	assert.match(js, /buildTerminalAttachRequest,/);
	assert.match(js, /buildTerminalAttachRequest\(session,/);
	assert.match(js, /from "\.\/vendor\/core\/transport-profile\.js"/);
	// Transport stamping is centralized in the transport-bound client (the single
	// invokeTend choke point), not hand-stamped per call site. main.js wires the
	// client with the live profile + state-dir accessors.
	assert.match(js, /from "\.\/vendor\/core\/client\.js"/);
	assert.match(js, /createTendClient\(\{[\s\S]*getProfile:[\s\S]*getStateDir:/);
	assert.match(js, /tend_session_terminal_attach/);
	assert.match(js, /tend_session_terminal_write/);
	assert.match(js, /tend_session_terminal_resize/);
	assert.match(js, /tend_session_terminal_close/);
	assert.match(js, /tend:session-terminal-output/);
	// Transport is set only via the in-app profile selector now; the legacy
	// console-snippet globals must not reappear in the renderer.
	assert.doesNotMatch(js, /TEND_BOARD_TRANSPORT|TEND_TERMINAL_TRANSPORT/);
	assert.match(js, /remoteStateDir/);
	assert.match(js, /window\.__TAURI__\?\.core\?\.invoke/);
	// The Tauri command-bridge wiring (the tend_dispatch envelope) now lives in
	// the transport-bound client module; the renderer dispatches through it.
	const client = readFileSync("packages/core/src/client.mjs", "utf8");
	assert.match(client, /window\?\.__TAURI__\?\.core\?\.invoke/);
	assert.match(client, /"tend_dispatch", \{ request: \{ command, request \} \}/);
	assert.match(css, /grid-template-columns/);
	assert.doesNotMatch(css, /\.manual-flight/);
	assert.match(css, /\.new-session-cta/);
	assert.match(css, /\.new-session-form/);
	// Fractal vocabulary: sessions are .row entries on .ctx-card contexts. The
	// old context-card/session-line names are tombstones.
	assert.match(css, /\.row\.is-pending/);
	assert.match(css, /\.row\.is-dragging/);
	assert.match(css, /\.ctx-card\.is-drop-target/);
	assert.doesNotMatch(`${html}\n${js}\n${css}`, /context-card|session-line|session-row/);
	assert.match(css, /\.monitor-row/);
	assert.match(css, /\.monitor-action/);
	assert.match(css, /width: 32px/);
	assert.doesNotMatch(css, /repeat\(4, minmax\(0, 1fr\)\)/);
	assert.doesNotMatch(css, /\.session-move/);
	assert.match(css, /\.profile-menu/);
	// Codex-style add-remote modal styles (list-first picker + manual step).
	assert.match(css, /\.remote-modal/);
	assert.match(css, /\.remote-host-row/);
	assert.doesNotMatch(css, /\.profile-host-picker/);
	// New-context CTA + the intent textarea + the model picker menu.
	assert.match(css, /#new-context/);
	assert.match(css, /\.remote-textarea/);
	assert.match(css, /\.context-model-menu/);
	// Shared custom-dropdown visuals + the new name field.
	assert.match(css, /\.dropdown-trigger/);
	assert.match(css, /\.dropdown-menu/);
	assert.match(css, /\.dropdown-item/);
	// The manual name-field styling is gone now that naming is automatic.
	assert.doesNotMatch(css, /\.new-session-name/);
	assert.match(css, /\.diff-actions/);
	assert.match(css, /\.upload-tray/);
	assert.match(css, /\.upload-row/);
	assert.match(css, /\.workspace-files-panel/);
	assert.match(css, /\.workspace-file-row/);
	assert.match(css, /\.file-preview-panel/);
	assert.match(css, /\.browser-panel/);
	assert.match(css, /\.terminal-output/);
	assert.match(css, /\.diff-preview/);
	// Fractal slice 1: Radix/shadcn token foundation. The neutral-slate glass
	// look is a TOMBSTONE — no translucent washes, no pills, no glows, no
	// backdrop blur, no gradients; color literals live only in the :root token
	// block (design-tokens.test.mjs enforces the closed world; these pins keep
	// the ratchet honest if that file ever moves).
	assert.match(css, /--slate-1: #111113/);
	assert.match(css, /--destructive: var\(--red-9\)/);
	assert.match(css, /--ring: var\(--blue-8\)/);
	assert.doesNotMatch(css, /--pill|999px/);
	assert.doesNotMatch(css, /backdrop-filter/);
	assert.doesNotMatch(css, /(radial|linear|conic)-gradient\(/);
	assert.doesNotMatch(css, /--glass/);
	assert.doesNotMatch(css, /\bInter\b/);
	// The xterm chrome reads the same tokens (no hardcoded slate hex in main.js).
	assert.doesNotMatch(js, /"#121213"/);
	assert.doesNotMatch(`${html}\n${js}\n${css}`, /mainland|habitat|sidecar/i);
});

test("command CLI remains a parity harness for the tend IPC envelope", () => {
	const stateDir = makeStateFixture();
	const result = spawnSync(process.execPath, ["packages/core/src/tend-command-cli.mjs", "tend_board_get"], {
		input: JSON.stringify({ stateDir }),
		encoding: "utf8",
	});
	assert.equal(result.status, 0, result.stderr);
	const response = JSON.parse(result.stdout);
	assert.equal(response.ok, true);
	assert.equal(response.data.summary.sessions, 1);

	const unknown = spawnSync(process.execPath, ["packages/core/src/tend-command-cli.mjs", "terrarium_habitat_run"], {
		input: "{}",
		encoding: "utf8",
	});
	assert.equal(unknown.status, 1);
	assert.equal(JSON.parse(unknown.stdout).code, "UNKNOWN_COMMAND");
});

function makeStateFixture() {
	const root = mkdtempSync(path.join(tmpdir(), "pi-tend-tauri-state-"));
	mkdirSync(path.join(root, "contexts"), { recursive: true });
	mkdirSync(path.join(root, "sessions"), { recursive: true });
	writeJson(path.join(root, "contexts", "working.json"), {
		kind: "context",
		id: "working",
		name: "Working Context",
	});
	writeJson(path.join(root, "sessions", "work-1.json"), {
		id: "work-1",
		contextId: "working",
		status: "running",
		piSessionFile: "/tmp/work-1.json",
		updatedAt: "2026-06-16T00:00:00.000Z",
	});
	return root;
}

function writeJson(file, value) {
	writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}
