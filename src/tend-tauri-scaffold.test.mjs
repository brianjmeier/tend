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
	const css = readFileSync("styles/base.css", "utf8");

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
	// 024 slice 2: the agent-manager sidebar is the persistent projection.
	assert.match(html, /id="sidebar"/);
	assert.match(html, /id="sb-contexts"/);
	// The board is the hero: no top bar — the only chrome is a blended status bar.
	// The Refresh button is gone (the board hot-reloads; manual refresh is in the menu).
	assert.match(html, /id="statusbar"/);
	assert.doesNotMatch(html, /class="topline"/);
	assert.doesNotMatch(html, /id="refresh-board"/);
	// The statusbar chunk migrated to Tailwind utilities (ticket 026): its geometry lives in
	// class="" on #statusbar (index.html), so `.statusbar` is no longer a base.css rule. What
	// STAYS in CSS is the connection-state tone keyed off #connection-state[data-state] (a flat
	// utility can't express the live/blocked/reconnecting set).
	assert.doesNotMatch(css, /\.statusbar\b/, "statusbar chunk migrated to utilities");
	assert.match(css, /#connection-state\[data-state="reconnecting"\]/);
	assert.doesNotMatch(js, /#refresh-board/);
	assert.match(js, /visibilitychange/);
	// Ticket 018: agent-authored surfaces render through the inert view-schema path
	// (validated descriptors -> DOM-free view -> textContent-only DOM), with action
	// affordances routed through an intent id, never a command string.
	assert.match(js, /from "\.\/vendor\/core\/view-schema\.js"/);
	assert.match(js, /function (mountView|renderSurface)\(/);
	assert.match(js, /data-intent/);
	// Ticket 026: the `.vs-*` (and `.ui-*`) surfaces are a NAMED VOCABULARY the shared
	// view-schema renderer + untrusted agent HTML author by class name, so they are NOT
	// migrated to utilities — they stay as a structural/vocabulary exception in base.css.
	// Pin the JS class-name hook (renderSurface sets `.vs-invalid` + queries `.vs-action`)
	// alongside the CSS rule, so the vocabulary contract stays anchored on both sides.
	assert.match(js, /\.vs-action\[data-intent\]/);
	assert.match(js, /className = "vs-invalid"/);
	assert.match(css, /\.vs-card/);
	// The top "New Flight" card is gone — session creation is per-context now.
	assert.doesNotMatch(html, /id="manual-flight"/);
	assert.doesNotMatch(html, /id="working-session-form"/);
	// Per-context "+ New session" CTA + form live on the context TILE's persistent footer
	// (#pane-context-template's footer — ticket 025). The context tile/new-session chunk
	// migrated to Tailwind utilities (ticket 026): the parts carry `data-ns="…"` logic hooks
	// (configureNewSession queries those) and utility class="" strings, so the old
	// `.new-session-*` styling classes are retired. The old clone-based #context-template
	// sidebar handle retired: the sidebar handle is built in JS now (renderSidebarContext),
	// so that template + its .monitor-list are tombstones.
	assert.doesNotMatch(html, /id="context-template"/);
	assert.doesNotMatch(html, /class="monitor-list"/);
	assert.match(html, /data-ns="cta"/);
	assert.match(html, /data-ns="form"/);
	assert.match(html, /data-ns="branch"/);
	assert.match(html, /data-ns="cta-wrap"/);
	assert.doesNotMatch(html, /class="new-session-cta"|class="new-session-form"|class="context-new-session"/, "new-session chunk migrated to data-ns/utilities");
	// The PR picker is the shared custom dropdown now, not a native <select>. The dropdown
	// chunk migrated to Tailwind utilities (ticket 026): the trigger/menu carry utility
	// class="" strings alongside their `data-ns` logic hooks (the retired `.dropdown-trigger`/
	// `.dropdown-menu` styling classes are gone). The `data-dropdown-label` label hook stays.
	assert.doesNotMatch(html, /class="new-session-pr-select"/);
	assert.doesNotMatch(html, /<select/);
	assert.match(html, /data-ns="pr-trigger"[^>]*aria-haspopup="listbox"/);
	assert.match(html, /data-ns="pr-menu"[^>]*role="listbox"/);
	assert.match(html, /data-ns="pr-label" data-dropdown-label/);
	// Session naming is FULLY AUTOMATIC: the manual name input + ✨ generate
	// button are gone from the new-session form entirely.
	assert.doesNotMatch(html, /class="new-session-name(-btn| |")/);
	assert.doesNotMatch(html, /Generate a name from the PR/);
	assert.doesNotMatch(html, /✨/);
	assert.match(html, /data-ns="prompt"/);
	assert.match(html, /data-ns="fresh"/);
	// Ticket 026: the new-session-state pill's `.status-pill` class + base geometry moved to
	// inline utilities; the data-state tone system stays as a STRUCTURAL set keyed off the
	// `[data-ns="state"]` hook (repointed off `.status-pill` in base.css). So the emitter is
	// a utility-classed span with the `data-ns="state"` hook, and the tone rules key off it.
	assert.match(html, /data-ns="state" class="[^"]*border border-border[^"]*rounded-sm/);
	assert.doesNotMatch(html, /class="status-pill/, "status-pill primitive migrated to utilities + [data-ns=state] tones");
	assert.match(css, /\[data-ns="state"\]\[data-state="blocked"\][^}]*var\(--bad\)/s);
	// Custom in-app profile dropdown replaces the native <select>; it is the same shared
	// custom-dropdown helper as the PR picker, so both look + behave identically. The dropdown
	// chunk migrated to utilities (ticket 026): the trigger/menu carry utility class="" (the
	// bar-minimal trigger + the upward/left-anchored menu), keyed by id, not by `.profile-*`.
	assert.doesNotMatch(html, /id="profile-select"/);
	assert.match(html, /id="profile-trigger"[^>]*aria-haspopup="listbox"/);
	assert.match(html, /id="profile-menu"[^>]*role="listbox"/);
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
	// New-context flow: a canvas/composer CTA opens a modal asking only name +
	// intent; the intent is required so the agent always has something to start
	// the spec from.
	assert.match(html, /id="context-modal"[^>]*role="dialog"/);
	assert.match(html, /id="context-name"/);
	assert.match(html, /id="context-intent"[^>]*\brequired\b/);
	assert.match(html, /id="context-create"/);
	// The model picker is a dropdown whose options come from pi (dynamic, not hardcoded).
	assert.match(html, /id="context-model-trigger"/);
	assert.match(html, /id="context-model-menu"/);

	// ------------------------------------------------------------------ elements (ticket 025)
	// Elements model (docs/proposals/elements.md): the canvas IS the pane multiplexer.
	// #workspace is an EMPTY 1-4 pane tiling grid; main.js builds every pane uniformly
	// and renders each pane's OWN subject fully-live. The old "primary pane + spatial
	// canvas" wiring inverted to uniform per-pane live tiles.
	assert.match(html, /id="workspace"/);
	// The four per-pane templates main.js clones into each pane's body.
	assert.match(html, /id="pane-shell-template"/);
	assert.match(html, /id="composer-template"/);
	assert.match(html, /id="pane-session-template"/);
	assert.match(html, /id="pane-context-template"/);
	// The composer (empty tile): the New-context CTA + a muted hint. The pane/composer
	// chunk migrated to Tailwind utilities (ticket 026): the CTA is a `data-composer="new"`
	// button whose primary-button styling is applied in JS via the BTN_PRIMARY helper, and
	// the hint carries text utilities inline — the `.composer-new`/`.composer-hint` classes
	// are retired.
	assert.match(html, /data-composer="new"/);
	assert.match(js, /const BTN_PRIMARY = /);
	assert.match(js, /composerNew\.className = BTN_PRIMARY/);
	assert.doesNotMatch(html, /composer-new|composer-hint/, "composer chunk migrated to utilities");
	// Each session pane owns its OWN live agent terminal mount (per-pane xterm). Ticket 026:
	// the session tile migrated to Tailwind utilities — the mount keeps its `.terminal-pane`/
	// `.agent-mount` hook classes (xterm mount identity) inside a utility class="" string.
	assert.match(html, /class="terminal-pane agent-mount[^"]*"/);
	// The pane shell head carries the crumb + pin/expand/close affordances — now as
	// `data-*` logic hooks (styling is utilities), matching the sidebar chunk's convention.
	assert.match(html, /data-pane-head/);
	assert.match(html, /data-ph="pin"/);
	assert.match(html, /data-ph="expand"/);
	assert.match(html, /data-ph="close"/);
	assert.doesNotMatch(html, /class="pane-head"|class="ph-pin"|class="ph-expand"|class="ph-close"/, "pane chunk migrated to utilities");
	// The retired session-view singletons are now per-pane CLASSES on the cloned
	// session template, never top-level ids. The old ids must not reappear.
	assert.doesNotMatch(html, /id="session-panel"/);
	assert.doesNotMatch(html, /id="terminal-output"/);
	assert.doesNotMatch(html, /id="shell-terminal-output"/);
	assert.doesNotMatch(html, /id="context-screen"/);
	assert.doesNotMatch(html, /id="new-context"/);
	assert.doesNotMatch(html, /id="board-head"/);
	assert.doesNotMatch(html, /data-pane-role="(primary|secondary)"/);
	// The session controls survive as template LOGIC HOOKS (not ids). Ticket 026: the
	// session tile migrated to Tailwind utilities, so the controls carry `data-ss="…"`
	// hooks (renderSessionScreen / setSessionSurface / mountSessionPane query them) with
	// utility class="" strings, and the old `.terminal-state`/`.exit-session`/… styling
	// classes retired.
	assert.match(html, /data-ss="state"/);
	assert.match(html, /data-ss="exit"/);
	assert.match(html, /data-ss="close"/);
	assert.match(html, /data-ss="notice"/);
	assert.doesNotMatch(html, /class="terminal-state|class="exit-session|class="close-session|class="session-notice/, "session-tile chunk migrated to data-ss/utilities");
	// Dashboard panels must NOT be top-level ids in the shell.
	assert.doesNotMatch(html, /id="upload-tray"/);
	assert.doesNotMatch(html, /id="workspace-files-panel"/);
	assert.doesNotMatch(html, /id="file-preview-panel"/);
	assert.doesNotMatch(html, /id="diff-state"/);
	assert.match(html, /vendor\/xterm\.js/);
	assert.doesNotMatch(html, /id="terminal-input"/);
	assert.match(html, /app\/main\.js|\.\/main\.js/);

	// element-homes.js (ticket 025): where each element LIVES (sidebar vs canvas).
	// Homes change only on explicit drags; clicking opens a transient view. The
	// sidebar membership is DERIVED (deriveSidebar), never a stored roster.
	assert.match(js, /from "\.\/vendor\/core\/element-homes\.js"/);
	assert.match(js, /createHomes/);
	assert.match(js, /deriveSidebar\(/);
	assert.match(js, /openTransient\(/);
	assert.match(js, /moveHomeToCanvas\(/);
	assert.match(js, /parkPane\(/);
	assert.match(js, /promotePane\(/);
	assert.match(js, /normalizeHomes\(/);
	// Homes persist beside the workspace, per profile.
	assert.match(js, /tend-homes:/);
	// The uniform pane renderers: chrome + per-pane subject render + per-pane
	// session mount + per-pane terminal teardown (one shared detach path).
	assert.match(js, /function renderWorkspaceChrome\(/);
	assert.match(js, /function renderPane\(/);
	assert.match(js, /function mountSessionPane\(/);
	assert.match(js, /function teardownPaneTerminals\(/);
	// The context element renders per pane from the pure contextScreen() model.
	assert.match(js, /function renderContextScreen\(target, contextId, paneId\)/);
	// Concurrent live terminals: the backend terminalId folds in the pane id, so
	// two tiles of two sessions (or the agent + its side shell) never collide.
	assert.match(js, /pane:\$\{paneId\}/);

	// The spatial place-card surface retires (ticket 025 supersedes ticket 001's
	// board-level parts): the cv-viewport/cv-world pan/zoom surface is gone from the
	// shell markup and the renderer. (The canvas-layout core module + a couple of
	// stale CSS selectors linger — see the report; those are app cleanup gaps, not
	// pins this ratchet can assert absent yet.)
	assert.doesNotMatch(html, /cv-viewport|cv-world/);
	assert.doesNotMatch(js, /cv-viewport|cv-world/);
	assert.doesNotMatch(js, /function ensureBoardTile\(/);
	assert.doesNotMatch(js, /function configureCanvasSurface\(/);
	assert.doesNotMatch(js, /function fitCanvas\(/);
	assert.doesNotMatch(js, /function adoptCanvasForProfile\(/);
	assert.doesNotMatch(js, /function setCanvasState\(/);
	assert.doesNotMatch(js, /function movePlaceToClientPoint\(/);
	assert.doesNotMatch(js, /function positionPlace\(/);
	assert.doesNotMatch(js, /function runPendingSessionFlip\(/);
	// The old primary/secondary projection helpers are gone (every pane renders
	// its own subject fully-live now — no read-only projections).
	assert.doesNotMatch(js, /function projectBoard\(|function projectPane\(|function projectContext\(|function projectSession\(/);
	assert.doesNotMatch(js, /function buildSecondaryPane\(|function commitFocusedScreen\(|function ensurePrimaryFocus\(|function renderBoardHead\(/);
	// Board-level session commands + the live board plumbing survive.
	assert.match(js, /tend_board_get/);
	assert.match(js, /tend_session_enter/);
	assert.match(js, /tend_session_detach/);
	assert.match(js, /tend_session_move/);
	assert.match(js, /tend_monitor_runtime/);
	assert.match(js, /function operateMonitor\(/);
	assert.match(js, /function monitorActionButton\(/);
	assert.match(js, /function runMonitorOnce\(/);
	// Board hardening: monitor scheduler-health (failures / circuit / dead-letters)
	// is composed into a warning fragment folded into the mon-card meta line (the retired
	// `.monitor-warning` rule had no call-site and migrated out with ticket 026).
	assert.match(js, /function monitorHealth\(/);
	assert.match(js, /function monitorHealthText\(/);
	assert.match(js, /if \(health\) parts\.push\(health\)/);
	// Per-session live activity: a pure classifier (turn|idle|stale) drives a
	// data-activity attr + pulsing dot. (minuteBucket died with boardSignature —
	// heartbeats patch in place now, so there is no poll-churn to dampen.)
	assert.match(js, /function sessionActivity\(/);
	assert.doesNotMatch(js, /function minuteBucket\(/);
	assert.match(js, /row\.dataset\.activity/);
	assert.match(css, /\[data-activity="turn"\]|\.session-activity-dot/);
	// Inbox section event-line rendering retired with the board section renderers
	// (ticket 025): sectionItems / sectionEventLineText and their event-field accessors
	// were orphaned once renderSections went, so they are tombstones now.
	assert.doesNotMatch(js, /function sectionItems\(/);
	assert.doesNotMatch(js, /function sectionEventLineText\(/);
	// The status bar carries a board summary line, composed from data.summary. The summary
	// span's truncation styling migrated to utilities on #board-summary (ticket 026), so its
	// `.statusbar-summary` rule is retired — the `id="board-summary"` hook is what stays.
	assert.match(html, /id="board-summary"/);
	assert.match(js, /function renderBoardSummary\(/);
	assert.doesNotMatch(css, /\.statusbar-summary/, "statusbar chunk migrated to utilities");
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
	// The rail retired (fractal slice 3); the classifier LIVES and feeds the sidebar
	// handles + attention router.
	assert.doesNotMatch(html, /board-rail|rail-waiting-badge/);
	assert.doesNotMatch(js, /renderRail|renderWaitingGroup|renderAutomationNotice/);
	assert.doesNotMatch(css, /\.board-rail|\.rail-group|\.automation-notice/);
	assert.match(js, /from "\.\/vendor\/core\/rail-groups\.js"/);
	assert.match(js, /classifyAttention\(/);
	assert.match(js, /from "\.\/vendor\/core\/board-screen\.js"/);
	assert.match(js, /boardHeadline\(/);
	assert.match(js, /contextCard\(/);
	// Ticket 025 retired the board-card + #context-template vocabulary: the sidebar
	// handle is built in JS and the context element is `.scr-context`. The sidebar
	// chunk migrated to Tailwind utilities, so its geometry no longer lives in base.css
	// — it is a `data-sb="context"` section built in main.js, and the cross-chunk drop
	// rules key off that data hook. The old `.ctx-card`/… CSS is still a tombstone.
	assert.match(js, /dataset\.sb = "context"/);
	assert.match(css, /\[data-sb="context"\]\.is-drop-target/);
	// The context-tile chunk migrated to Tailwind utilities (ticket 026): the scroll region
	// is a `data-scr-context` section built in class="" (its geometry left base.css), and
	// the cross-chunk session drop target keys off the `data-ctx-tile` hook.
	assert.match(js, /querySelector\("\[data-scr-context\]"\)/);
	assert.match(css, /\[data-ctx-tile\]\.is-drop-target/);
	assert.doesNotMatch(css, /\.ctx-card|\.ctx-head|\.ctx-rows|\.ctx-foot/);
	assert.doesNotMatch(css, /\.sb-context|\.sb-row|\.sb-foot/, "sidebar chunk migrated to utilities");
	assert.doesNotMatch(css, /\.ctx-tile\b|\.scr-context\b|\.ctx-body\b/, "context-tile chunk migrated to utilities");
	// The cause-fold slab + count chips render via utilities now. Ticket 026 retired the
	// shared `.chip`/`.chip.bad` CSS entirely — the count chip is the `CHIP` / `CHIP_BAD`
	// helper string (bg-muted 4px badge + red-3 tone). The cause fold's `.row.cause` rule
	// retired earlier (the slab is a utility-classed div).
	assert.match(js, /const CHIP =\n/);
	assert.match(js, /const CHIP_BAD = `\$\{CHIP\} text-red-11 bg-red-3`/);
	assert.doesNotMatch(css, /^\.chip[\s.{]/m, "chip primitive migrated to CHIP helper utilities");
	assert.doesNotMatch(css, /\.row\.cause|\.slab\b|\.sl-row\b/, "cause-fold chunk migrated to utilities");
	// Automation facts live in the sidebar footer rollup now (ticket 025 retired the
	// board headline); paused automation gets a one-click Resume all button there, wired
	// to resumeAllMonitors.
	assert.match(js, /function resumeAllMonitors\(/);
	assert.match(js, /resume\.addEventListener\("click", \(\) => resumeAllMonitors\(\)\)/);
	// The Resume-all button is now a utility-classed button built in JS (its style
	// migrated out of the retired `.sb-foot-resume` rule); it carries the accent-hover
	// treatment inline.
	assert.match(js, /"Resume all"/);
	assert.match(js, /hover:border-accent hover:text-accent/);
	// The Context element renders per pane through the pure screen-model +
	// context-screen models.
	assert.match(js, /from "\.\/vendor\/core\/screen-model\.js"/);
	assert.match(js, /from "\.\/vendor\/core\/context-screen\.js"/);
	assert.match(js, /contextScreen\(/);
	// Fractal slice 5: the Session element. The floating self-hiding HUD is a
	// TOMBSTONE — its controls live in a slim always-visible scr-head above the
	// terminal (back rises to the context, breadcrumb from crumbs(), state badge,
	// title, meta, error banner on failed). The hash mirrors the focused subject.
	assert.doesNotMatch(`${html}\n${css}`, /session-hud/);
	assert.match(js, /function renderSessionScreen\(/);
	assert.match(js, /crumbs\(/);
	assert.match(js, /formatScreenHash\(/);
	assert.match(js, /parseScreenHash\(/);
	// Ticket 026: the session tile migrated to Tailwind utilities. The slim header, the
	// breadcrumb segments, and the error banner are built in class="" (#pane-session-template
	// + renderSessionCrumb / reviewMessage), so `.scr-session`/`.crumb`/`.err-banner` retired.
	// `renderSessionScreen` addresses the parts via `data-ss="…"` hooks now.
	assert.match(js, /querySelector\('\[data-ss="crumb"\]'\)/);
	assert.match(js, /querySelector\('\[data-ss="error"\]'\)/);
	// (`.scr-session-head` survives ONLY as the fullscreen-hide hook — no standalone rule.)
	assert.doesNotMatch(css, /\.scr-session\s*\{|\.crumb\b|\.err-banner\b/, "session-tile chunk migrated to utilities");
	// (Morph choreography retired in 024 slice 7 — navigation is instant cuts.)
	assert.match(css, /prefers-reduced-motion/);
	// The pane multiplexer (design rule 5): 1-4 panes, each owning one screen-model
	// state; ⧉ opens the target in a split; focused-pane accent only when n>=2.
	assert.match(js, /from "\.\/vendor\/core\/pane-layout\.js"/);
	assert.match(js, /focusPane\(/);
	// The pane/composer chunk migrated to Tailwind utilities (ticket 026): the tile card,
	// head strip, and buttons style themselves in class="" + the JS builders. Only the grid
	// GEOMETRY that a flat utility can't express stays in base.css — the data-n templates,
	// the n=3 first-child row-span, the expand-view collapse, and the drop outlines — now
	// keyed off the [data-pane]/[data-drop-*] hooks. The focused underline is computed in
	// renderPane (PANE_HEAD_FOCUSED_UNDERLINE, gated on >=2 panes).
	assert.match(css, /#workspace\[data-n="2"\]/);
	assert.match(css, /#workspace\[data-n="4"\]/);
	assert.match(css, /#workspace\[data-n="3"\] \[data-pane\]:first-child/);
	assert.match(css, /\[data-pane\]\[data-drop-target\]/);
	assert.match(js, /const PANE_HEAD_FOCUSED_UNDERLINE = /);
	assert.match(js, /workspace\.panes\.length >= 2/);
	assert.doesNotMatch(css, /\.pane-head|\.pane\.focused|\.pane\.transient/, "pane chunk migrated to utilities");
	// Ticket 026 shared-primitive cleanup: the `.split` ⧉ affordance migrated to the SPLIT
	// utility helper (opacity-0 → group-hover reveal), so no `.split` CSS rule remains.
	assert.match(js, /const SPLIT =/);
	assert.doesNotMatch(css, /^\.split[\s.:{[]/m, "split primitive migrated to SPLIT helper utilities");
	// Fractal slice 8: attention routing. `n`/`p` cycle the waiting subjects
	// (skip-visible-in-any-pane); the need-you chip and the router share nextFire;
	// keys are inert while typing.
	assert.match(js, /from "\.\/vendor\/core\/attention-route\.js"/);
	assert.match(js, /nextFire\(/);
	assert.match(js, /function handleAttentionKeys\(|function attentionKeydown\(/);
	// The CONTEXT header + cause slab + slab rows + state groups + machinery cards migrated to
	// Tailwind utilities (ticket 026) — built in class="" by renderScreenHead / renderSlab /
	// renderSlabMember / renderStateGroup / renderMachinerySection / renderMonitorCard. The
	// only shape a flat utility can't express — the hairline between adjacent cards — stays
	// as a `[data-mon-card]+[data-mon-card]` structural rule. The shared `.scr-head`/`.back`/
	// `.sh-title`/`.sh-meta` header rules retired with the session-tile chunk (their last
	// consumer, the session header, now builds its own head in class="").
	assert.doesNotMatch(css, /\.scr-head\b|\.sh-title\b|\.sh-meta\b/, "shared head rules retired with the session-tile chunk");
	assert.match(js, /function renderSlab\(/);
	assert.match(js, /function renderMonitorCard\(/);
	assert.match(css, /\[data-mon-card\] \+ \[data-mon-card\]/);
	assert.doesNotMatch(css, /\.slab\b|\.slab-reason|\.sl-row\b|\.grp-label\b|\.mon-card\b|\.mon-name\b|\.mach\b|\.side-sec\b/, "context-tile chunk migrated to utilities");
	assert.match(js, /function toggleTerminalFullscreen\(/);
	// The JS-toggled fullscreen takeover stays as a structural `.session-panel.session-fullscreen`
	// rule (it layers over the utility base — ticket 026 kept it + the `.session-panel` hook).
	assert.match(css, /\.session-fullscreen/);
	assert.match(css, /\.session-panel\.session-fullscreen/);
	// Reimagine slices 9-11: the bidirectional surfaces. Review + Docs panels
	// toggle beside the shell in the focused-session tile (terminal stays the hero;
	// the panel SWAPS the terminal region, per locked Spec B); question-forms render
	// interactively and submit through the ask-form fold to the spine; review
	// decisions stay hash-bound with a double-confirmed destructive reject. Ticket 026: the
	// per-pane toggles carry `data-ss="toggle-review"/"toggle-docs"` logic hooks (utilities
	// for styling); the old `.toggle-*` classes retired.
	assert.match(html, /data-ss="toggle-review"/);
	assert.match(html, /data-ss="toggle-docs"/);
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
	// Ticket 026: the review + docs surfaces migrated to Tailwind utilities. The panel roots
	// carry `data-ss="review"/"docs"` hooks (setSessionSurface / renderReviewPanel /
	// renderDocsPanel query them) with scroll geometry in class="", and the inner content is
	// built through the RV_ / DOCS_ utility helpers — so the `.review-*`/`.docs-*` CSS retired.
	assert.match(html, /data-ss="review"/);
	assert.match(html, /data-ss="docs"/);
	assert.match(js, /const RV_BTN =/);
	assert.match(js, /const DOCS_CARD =/);
	assert.doesNotMatch(css, /\.review-panel\b|\.docs-panel\b|\.review-file\b|\.review-line\b|\.review-composer\b|\.docs-card\b|\.docs-question\b/, "review/docs surfaces migrated to utilities");
	// The context-reorder drag is a tombstone (session moves are the live drag).
	assert.doesNotMatch(js, /application\/x-tend-context/, "the context-reorder drag is a tombstone");
	// Sidebar-row narration truncates via CSS utilities (the sub span carries
	// overflow-hidden text-ellipsis whitespace-nowrap), not the retired smartTruncate
	// helper — its only caller lived in the removed board renderers, so a
	// `smartTruncate(` call site is a tombstone now.
	assert.doesNotMatch(js, /smartTruncate\(/, "narration truncation is CSS, not the retired helper");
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
	// Ticket 026: `.session-kill` migrated to the SESSION_KILL utility helper (absolute-
	// floated chip, opacity-0 until group-hover/focus-visible, bad tone on hover); no
	// `.session-kill` CSS rule remains. The optimistic close dim (was `.row.is-closing`) is
	// inline opacity utilities on the `data-row` element.
	assert.match(js, /const SESSION_KILL =/);
	assert.doesNotMatch(css, /^\.session-kill[\s.:{[]/m, "session-kill primitive migrated to SESSION_KILL helper utilities");
	assert.match(js, /\[data-row\]\[data-session-id=/);
	assert.match(js, /classList\.add\("opacity-40", "pointer-events-none"\)/);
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
	// The context tile wires BOTH the new-session CTA and the session drop target on its
	// persistent .ctx-tile (ticket 025): the CTA footer survives the per-poll repaint, and
	// a session dragged from another context can land on the tile.
	assert.match(js, /configureNewSession\(tile, context\)/);
	assert.match(js, /configureSessionDropTarget\(tile, context\)/);
	// The CTA markup lives in the context pane template as a persistent sibling footer —
	// a `data-ns="cta-wrap"` div after the Tailwind migration (ticket 026).
	assert.match(html, /data-ns="cta-wrap"/);
	assert.match(js, /TEND_WORKING_REPO_URL/);
	assert.match(js, /request\.repoUrl = repoUrl/);
	// Repo resolution: context record > console/e2e global > the personal
	// michiadas repo. Tend must NEVER default to a work repo (Brian 2026-07-02).
	assert.match(js, /function resolveContextRepoUrl\(/);
	assert.match(js, /context\?\.repoUrl/);
	assert.match(js, /DEFAULT_WORKING_REPO = "git@github\.com:brianjmeier\/michiadas\.git"/);
	assert.doesNotMatch(js, /theo|worklane|monorepo/i);
	// The retired session-attachment singletons (attachedSessionId / activeSession /
	// AGENT_PANE / SHELL_PANE) are per-pane state now; the singleton declarations
	// must not reappear.
	assert.doesNotMatch(js, /let attachedSessionId|let activeSession/);
	assert.doesNotMatch(js, /const AGENT_PANE|const SHELL_PANE/);
	assert.doesNotMatch(js, /manualFlight/);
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
	// The terminal-output event name lives in the transport-invoke module; the
	// renderer wires the listener through the imported TERMINAL_OUTPUT_EVENT const.
	assert.match(js, /TERMINAL_OUTPUT_EVENT/);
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
	// The new-session CTA + form migrated to Tailwind utilities (ticket 026): the CTA is a
	// `data-ns="cta"` button styled in class="" (its retired `.new-session-cta`/`-form`
	// rules are gone); the disabled/hover states use enabled:/disabled: variants.
	assert.doesNotMatch(css, /\.new-session-cta|\.new-session-form|\.new-session-start|\.fresh-toggle\b/, "new-session chunk migrated to utilities");
	// Sessions are session rows (was `.row`, now a `data-row` div carrying utilities) inside
	// the `data-scr-context` element. The optimistic pending/dragging dims are inline
	// opacity utilities now (were `.row.is-pending`/`.row.is-dragging`).
	assert.match(js, /dataset\.row = ""/);
	assert.match(js, /const ROW_CLASSES = /);
	// Ticket 025: the session-move drop target moved off the retired board card onto the
	// two live context surfaces — the sidebar handle and the context tile. Both migrated to
	// data hooks: the sidebar handle to `data-sb="context"` and the context tile to
	// `data-ctx-tile` (Tailwind chunk, ticket 026).
	assert.match(css, /\[data-sb="context"\]\.is-drop-target/);
	assert.match(css, /\[data-ctx-tile\]\.is-drop-target/);
	assert.doesNotMatch(`${html}\n${js}\n${css}`, /context-card|session-line|session-row/);
	// The monitor action buttons migrated to the MONITOR_ACTION utility helper (32px bordered
	// icon squares); the retired `.monitor-row`/`.monitor-action` rules are gone. The 32px
	// square still resolves through the `w-[32px]` utility.
	assert.match(js, /const MONITOR_ACTION =/);
	assert.match(js, /w-\[32px\] h-\[32px\]/);
	assert.doesNotMatch(css, /\.monitor-row\b|\.monitor-action\b|\.monitor-actions\b|\.section-value\b|\.board-section\b/, "monitor/section chunk migrated to utilities");
	assert.doesNotMatch(css, /repeat\(4, minmax\(0, 1fr\)\)/);
	assert.doesNotMatch(css, /\.session-move/);
	// The statusbar/dropdowns/modals chunk migrated to Tailwind utilities (ticket 026): the
	// shared custom dropdown (`.dropdown-*`/`.profile-menu`), the Codex-style add-remote modal
	// shell (`.remote-*`), the new-context intent textarea + model-picker menu, and the
	// watch-PRs rows are all utility class="" now, so those base.css rules are retired. Their
	// logic hooks live on ids + data-* (remoteHostRow → `data-remote-host-row`, dropdown items
	// → `data-dd-item`). The `.profile-host-picker` tombstone stays gone.
	assert.doesNotMatch(css, /\.profile-menu\b/, "dropdown chunk migrated to utilities");
	assert.doesNotMatch(css, /\.remote-modal\b|\.remote-host-row\b|\.remote-textarea\b|\.context-model-menu\b/, "modal chunk migrated to utilities");
	assert.doesNotMatch(css, /\.dropdown-trigger\b|\.dropdown-menu\b|\.dropdown-item\b/, "dropdown chunk migrated to utilities");
	assert.doesNotMatch(css, /\.profile-host-picker/);
	// custom-dropdown.js sets the item styling as a utility string on a `data-dd-item` hook.
	// Ticket 026 cleanup: the duplicate DROPDOWN_* consts in main.js were removed, so the
	// dropdown item/action utility strings + hooks now live ONLY in custom-dropdown.js.
	const dropdownJs = readFileSync("app/custom-dropdown.js", "utf8");
	assert.match(dropdownJs, /data-dd-item|dataset\.ddItem/);
	assert.match(dropdownJs, /aria-selected:text-accent/);
	// The remote host row is a `data-remote-host-row` structural hook (was `.remote-host-row`).
	assert.match(js, /data-remote-host-row|dataset\.remoteHostRow/);
	// The New-context CTA lives on the composer (empty-tile) now — the old docked
	// #new-context board card retired with the spatial board. The composer chunk migrated
	// to Tailwind utilities (ticket 026), so the `.composer` layout class is retired; the
	// centered empty tile is a `[aria-label="Composer"]` div carrying flex utilities.
	assert.doesNotMatch(css, /\.composer\b/, "composer chunk migrated to utilities");
	assert.match(html, /aria-label="Composer"/);
	// The three modals share one shell keyed by id + role=dialog (not by class).
	assert.match(html, /id="remote-modal"[^>]*role="dialog"/);
	assert.match(html, /id="context-model-menu"[^>]*role="listbox"/);
	// The manual name-field styling is gone now that naming is automatic.
	assert.doesNotMatch(css, /\.new-session-name/);
	// Ticket 026 final chunk: the upload-tray + in-app file-browser dormant panels
	// (`.upload-tray`/`.upload-row`/`.browser-panel`/…) had ZERO live emitter and retired
	// with this chunk — alongside the earlier workspace-files / file-preview / diff panels +
	// the board `.terminal-output` (a live diff renders through the review panel's own
	// utilities now). No upload/browser CSS rule remains.
	assert.doesNotMatch(css, /^\.upload-|^\.browser-/m, "upload/browser dormant panels deleted (no live emitter)");
	assert.doesNotMatch(css, /\.workspace-files-panel\b|\.workspace-file-row\b|\.file-preview-panel\b|\.file-preview-content\b|\.diff-actions\b|\.diff-preview\b|\.diff-file-row\b|\.terminal-output\b/, "dormant workspace/diff/file-preview panels retired with the session-tile chunk");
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
