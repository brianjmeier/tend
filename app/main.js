import {
	buildTerminalAttachRequest,
	buildTerminalCloseRequest,
	buildTerminalResizeRequest,
	buildTerminalWriteRequest,
	routeTerminalEvent,
} from "./vendor/core/terminal-bridge.js";
import {
	isRemoteProfile,
	profileLabel,
	resolveProfile,
} from "./vendor/core/transport-profile.js";
import {
	initialTransportState,
	isReconnectableCode,
	nextProbeAllowedAt,
	reduceTransport,
} from "./vendor/core/transport-state.js";
import {
	JOURNAL_RECORDS_EVENT,
	parseServeEventData,
	serveEventStreamUrl,
	TERMINAL_OUTPUT_EVENT,
} from "./vendor/core/transport-invoke.js";
import { createFeedChannel } from "./vendor/core/feed-channel.js";
import { createFeedSource } from "./vendor/core/feed-source.js";
import { applyJournalRecords } from "./vendor/core/board-reduce.js";
import { classifyAttention } from "./vendor/core/rail-groups.js";
import { nextFire, prevFire } from "./vendor/core/attention-route.js";
import { boardHeadline, contextCard } from "./vendor/core/board-screen.js";
import { contextScreen } from "./vendor/core/context-screen.js";
import { crumbs, formatScreenHash, parseScreenHash, reconcile } from "./vendor/core/screen-model.js";
import { createWorkspace, findPaneBySubject, focusedPane, focusPane, layoutFor, restoreWorkspace, serializeWorkspace, setPaneScreen, swapPanes } from "./vendor/core/pane-layout.js";
import { createHomes, deriveSidebar, elementKey, moveHomeToCanvas, normalizeHomes, openTransient, parkPane, promotePane, restoreHomes, serializeHomes } from "./vendor/core/element-homes.js";
import { createTendClient } from "./vendor/core/client.js";
import {
	formatProvisionFailure,
	formatProvisionProgress,
	formatProvisionSummary,
	PROVISION_COMMAND,
} from "./vendor/core/provision-remote.js";
import { createCustomDropdown } from "./custom-dropdown.js";
import { isCreatureName, pickCreatureName } from "./vendor/core/session-names.js";
import { formatModelLabel } from "./vendor/core/model-label.js";
import { installModalFocusTrap } from "./modal-focus-trap.js";
import { buildView, validateDescriptors } from "./vendor/core/view-schema.js";
import { mountMarkup } from "./view-markup.js";
import { parseUnifiedDiff } from "./vendor/core/diff-doc.js";
import { buildAskSubmission } from "./vendor/core/ask-form.js";

// ---------------------------------------------------------------- the canvas (ticket 025)
// Elements model (docs/proposals/elements.md): the canvas IS the pane multiplexer.
// #workspace holds 1–4 uniform panes; EVERY pane renders its OWN subject fully-live
// into its own .pane-body — no primary privilege, no read-only projections. There is
// no global `screenState`: the focused pane's subject is the source of truth for the
// hash + the session-screen sub-renders, read via focusedPane(workspace).screenState.
//
// Subjects reuse screen-model states: {level:"empty"} (composer) | {level:"context",
// contextId} | {level:"session", contextId, sessionId}. {level:"board"} retired.
let workspace = createWorkspace();
// Homes (element-homes.js): where each element LIVES (sidebar vs canvas). Changes ONLY
// on explicit drags; clicking opens a transient view (one reusable slot). Membership is
// DERIVED — deriveSidebar reads this + the board + the workspace.
let homes = createHomes();
// Expand-to-focus view state — one pane fills the canvas (an arrangement change, not a
// mode). Declared here because the first renderWorkspaceChrome runs at module eval.
let expandedPaneId = null;
let expandedPaneCount = 0;
const wsEl = document.querySelector("#workspace");
// Templates each pane instantiates into its own body (see index.html).
const paneShellTemplate = document.querySelector("#pane-shell-template");
const composerTemplate = document.querySelector("#composer-template");
const paneSessionTemplate = document.querySelector("#pane-session-template");
const paneContextTemplate = document.querySelector("#pane-context-template");

// ---- Shared primitive helpers (ticket 026): utility strings that reproduce the
// .btn/.chip/.status-pill etc. component CSS EXACTLY, so call-sites can build them
// with utilities as their chunks migrate. The matching CSS rules stay in base.css
// until every call-site stops referencing the class; a later chunk deletes them.

// .btn — soft-fill control (r2 Cursor-sleek: no border, surfaces separate by contrast).
const BTN =
	"inline-flex items-center gap-[5px] h-[26px] px-[10px] border-none rounded-md bg-muted text-sm font-medium text-foreground cursor-pointer hover:bg-slate-4";
// .btn.primary — the app's one solid CTA fill.
const BTN_PRIMARY = `${BTN} bg-primary text-primary-foreground hover:bg-primary-hover`;
// .btn.danger — destructive text tone with a red hover wash.
const BTN_DANGER = `${BTN} text-red-11 hover:bg-red-3`;

// Pane chrome (ticket 026): mirrors #pane-shell-template so the defensive fallback
// section (built when the template is missing) matches, and so renderPane can restate
// the base pane-head classes when it toggles the focused/transient state utilities.
const PANE_CLASSES = "min-w-0 min-h-0 flex flex-col bg-card rounded-lg overflow-hidden";
// .pane-head base: 30px grab-handle strip. The focused underline + transient dashed
// border-bottom are state layers renderPane adds on top (they were `.pane.focused
// .pane-head` / `.pane.transient > .pane-head` before the migration).
// NOTE: no text color here — renderPane picks text-faint (rest) vs text-muted-foreground
// (focused) explicitly, so the two same-property utilities never race on source order.
const PANE_HEAD_BASE =
	"flex-none h-[30px] flex items-center gap-2 px-[10px] bg-transparent text-sm cursor-grab active:cursor-grabbing";
// A session tile's head carries a solid hairline under the (light) chrome before the
// dark terminal well (was `.pane:has(.session-panel) > .pane-head`).
const PANE_HEAD_SESSION = "border-b border-border";
// Focused head: the color lifts to muted-foreground at ANY pane count (the pre-migration
// `.pane.focused .pane-head` set both color + underline; the n=1 override killed ONLY the
// box-shadow). The blue underline itself draws ONLY when ≥2 panes contest focus.
const PANE_HEAD_FOCUSED_COLOR = "text-muted-foreground";
const PANE_HEAD_FOCUSED_UNDERLINE = "shadow-[inset_0_-2px_0_var(--ring)]";
// A transient tile reads as a preview: a dashed hairline top edge on its head.
const PANE_HEAD_TRANSIENT = "border-b border-dashed border-border-strong";
// Pane-crumb segment + separator (were `.pc .seg` / `.pc .sep`). Ancestor segments are
// clickable, elided at 210px; the ▸ separator is a faint fixed glyph.
const PC_SEG =
	"cursor-pointer whitespace-nowrap overflow-hidden text-ellipsis max-w-[210px] hover:text-foreground";
const PC_SEP = "opacity-50 flex-none";

// .chip — 4px soft-fill state badge on the context head (r2 Cursor-sleek: fills, no
// boxes). The tone helpers layer the state color; the base `.chip` CSS rule stays in
// base.css until the count-chip chunk retires it, so both forms render identically.
const CHIP =
	"inline-flex items-center gap-1 h-[18px] px-[6px] rounded-sm text-xs font-medium bg-muted text-muted-foreground flex-none";
const CHIP_BAD = `${CHIP} text-red-11 bg-red-3`;
const CHIP_WARN = `${CHIP} text-amber-11 bg-amber-3`;
const CHIP_OK = `${CHIP} text-green-11 bg-green-3`;
// (`.chip.dim` has no call-site, so no CHIP_DIM helper; the base `.chip` CSS is kept.)

// ---- Shared custom dropdown (ticket 026) ----
// One glass dropdown for the whole app (was `.dropdown-*`). The full-pill TRIGGER + the
// elevated MENU surface style themselves in class="" on the index.html triggers/menus; the
// ITEM/ACTION strings below are set by custom-dropdown.js on every built <li>, so the built
// options carry the visuals (the retired `.dropdown-item`/`.dropdown-action` CSS is gone).
// Logic hooks: custom-dropdown.js queries the items via `[data-dd-item]` now.
// DROPDOWN_TRIGGER = the full bordered pill (PR picker + New-context model picker). The
// bar-minimal trigger variant lives inline on #profile-trigger / #theme-trigger.
const DROPDOWN_TRIGGER =
	"inline-flex items-center justify-between gap-2 w-full border border-border bg-surface-2 text-text py-[6px] px-3 text-base text-left cursor-pointer rounded-sm hover:enabled:border-accent focus-visible:border-accent focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)] disabled:cursor-not-allowed disabled:opacity-50";
// DROPDOWN_MENU = the elevated glass surface. Anchors bottom-right by default (top +8px);
// per-menu positioning (upward bar menus, left-anchored PR/model menus) is layered on the
// specific menu element. Carries the thin macOS scrollbar as utilities.
const DROPDOWN_MENU =
	"absolute top-[calc(100%+8px)] right-0 left-auto z-[var(--z-dropdown)] min-w-[200px] max-h-[280px] m-0 p-[6px] overflow-y-auto list-none border border-border bg-menu-bg rounded-md shadow-[var(--shadow-pop)] [animation:popIn_var(--dur-med)_var(--ease)] [scrollbar-width:thin] [scrollbar-color:var(--border-strong)_transparent]";
// DROPDOWN_ITEM = a menu option. `data-dd-item` is the query hook custom-dropdown.js uses;
// aria-selected drives the accent tint. The hover fill nests one radius step inside the menu.
const DROPDOWN_ITEM =
	"py-2 px-[10px] text-base text-text cursor-pointer rounded-[6px] hover:bg-blue-3 focus-visible:bg-blue-3 focus-visible:outline-none aria-selected:text-accent aria-selected:font-semibold";
// DROPDOWN_ACTION = a trailing non-value action item (e.g. "+ Add remote…"): item base + a
// hairline top divider, muted resting tone, accent on hover/focus.
const DROPDOWN_ACTION = `${DROPDOWN_ITEM} mt-1 border-t border-border rounded-b-[6px] text-muted-foreground hover:text-accent focus-visible:text-accent`;
// CARET = the ▾ glyph after a dropdown label.
const CARET = "text-muted-foreground text-2xs";

// ---- Modals (ticket 026) ----
// The three modals (add-remote / new-context / watch-PRs) share one shell, styled in
// class="" on index.html. These helpers cover the parts main.js BUILDS at runtime: the
// add-remote host rows + empty hint, and the watch-PR rows. (The retired `.remote-*` /
// `.watch-*` CSS is gone; the shell/field/footer visuals live on the static index.html.)
// REMOTE_HOST_ROW = a selectable ~/.ssh/config host row (was `.remote-host-row`). The row is
// a `group/hostrow` so the icon + radio can tint off its aria-selected state; `data-remote-
// host-row` is the query hook (renderRemoteHosts / selectRemoteHost / arrow-nav) — the class
// selector became a data hook so the logic and the styling are separated.
const REMOTE_HOST_ROW =
	"group/hostrow flex items-center gap-3 py-3 px-[14px] border border-border bg-input-bg rounded-sm cursor-pointer [transition:border-color_var(--dur-med)_var(--ease),background_var(--dur-med)_var(--ease)] hover:border-border-strong hover:bg-surface-2 aria-selected:border-accent aria-selected:bg-blue-3 focus-visible:outline-none focus-visible:border-accent focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]";
const REMOTE_HOST_ICON_CLASS = "inline-flex flex-none text-muted-foreground group-aria-selected/hostrow:text-accent";
const REMOTE_HOST_META = "flex flex-col gap-[2px] flex-1 min-w-0";
const REMOTE_HOST_NAME = "text-base font-semibold text-text overflow-hidden text-ellipsis whitespace-nowrap";
const REMOTE_HOST_SUB = "text-sm text-faint overflow-hidden text-ellipsis whitespace-nowrap";
const REMOTE_HOST_RADIO =
	"flex-none w-[18px] h-[18px] rounded-full border-[1.5px] border-border-strong [transition:border-color_var(--dur-med)_var(--ease),background_var(--dur-med)_var(--ease)] group-aria-selected/hostrow:border-accent group-aria-selected/hostrow:bg-accent";
const REMOTE_HOST_EMPTY = "py-[26px] px-[14px] text-center text-muted-foreground text-base";
// WATCH_* = the opt-in babysitting checkbox rows (was `.watch-*`).
const WATCH_ROW = "flex items-baseline gap-2 py-[6px] px-2 rounded-[6px] cursor-pointer hover:bg-muted";
const WATCH_TITLE = "text-foreground whitespace-nowrap overflow-hidden text-ellipsis";
const WATCH_SUB = "font-mono text-xs text-faint whitespace-nowrap overflow-hidden text-ellipsis";
const WATCH_QUIET = "m-0 py-[6px] px-[2px] text-sm text-faint";
// BOARD_OVERLAY_BTN = the overlay's Retry / "+ New context" button (was `.board-overlay-retry`
// / `.board-overlay-cta`, identical rules). pointer-events-auto re-enables clicks inside the
// otherwise click-through overlay; hover fills to the primary CTA.
const BOARD_OVERLAY_BTN =
	"pointer-events-auto mt-[14px] border border-border-strong bg-surface-2 text-text py-[6px] px-4 rounded-sm text-base font-semibold cursor-pointer [transition:all_var(--dur-base)_var(--ease)] hover:border-transparent hover:bg-primary hover:text-on-primary";

// The new-session-state pill KEEPS its shared `.status-pill` class (data-state drives the
// tone via the shared CSS, reused by `.session-count`); this is only its resting geometry
// echoed for the `justify-self:end` grid placement the retired `.new-session-state` set.

// Context-tile row (was `.row`): a dense flex row, glyph + title + sub + age (+ hover kill
// ✕ / split ⧉). The kill/split reveal on hover keys off `group-hover` now (the parent is
// `group/row`), reproducing the retired `.row:hover .session-kill`/`.split` opacity flip.
const ROW_CLASSES = "group/row relative flex items-center gap-2 py-[5px] px-3 min-h-[27px] cursor-pointer hover:bg-muted";
// A state-group row is inset + rounded (was `.grp .row { padding:5px 8px; border-radius }`).
const GRP_ROW_CLASSES = "group/row relative flex items-center gap-2 py-[5px] px-2 min-h-[27px] rounded-sm cursor-pointer hover:bg-muted";
// The glyph column keeps its shared `.gl`/tone classes (base.css); utilities add width.
const GL_CLASSES = "flex-none w-[15px] text-center font-semibold";
// A slab member row (was `.sl-row`): like ROW but 28px min-height, no kill, hover reveals
// the Retry/Dismiss acts group. group/slrow drives the acts opacity flip.
const SL_ROW_CLASSES = "group/slrow relative flex items-center gap-2 py-[5px] px-3 min-h-[28px] cursor-pointer hover:bg-muted";
// The age tail (was `.age`): mono, xs, faint, non-shrinking. The row builders add `ml-auto`
// to push it right (was `.row .age { margin-left:auto }`); the slab head uses it flush.
const AGE_CLASSES = "font-mono text-xs text-faint flex-none";
// A monitor action button (was `.monitor-action`): a 32px bordered icon square with an
// accent hover/focus wash. Reused by the ▶/↻ live actions and the ◉ Watch-PRs button.
const MONITOR_ACTION =
	"w-[32px] h-[32px] border border-border bg-transparent text-muted-foreground rounded-sm p-0 inline-flex items-center justify-center text-lg font-semibold leading-none cursor-pointer hover:border-accent hover:bg-blue-3 hover:text-text focus-visible:border-accent focus-visible:bg-blue-3 focus-visible:text-text focus-visible:outline-none";

// Seed the focused pane from the deep-link hash so a reload lands on the right subject.
// parseScreenHash → {level:"empty"} on anything malformed / board-ish.
{
	const seed = parseScreenHash(window.location?.hash);
	if (elementKey(seed)) workspace = setPaneScreen(workspace, workspace.focusedId, seed);
}
// True until the first live board has reconciled the hash-seeded subject. The first
// applyBoardData consumes it: a session deep-link re-enters (attaches the terminal).
let deepLinkPending = true;

function focusedSubject() {
	return focusedPane(workspace).screenState;
}

// ------------------------------------------------- layout persistence (024 slice 5 → 025)
// Arrangements + homes persist across restarts, per transport profile. Core owns the
// shapes (serialize/restore — structural validation); this section owns the medium:
// localStorage under tend-workspace:<profile> and tend-homes:<profile>, the same
// per-profile convention as the board order. `workspaceStoreKey` names the profile the
// CURRENT layout belongs to, so a profile switch saves under the old key and restores
// under the new one.
let workspaceStoreKey = "";
let homesStoreKey = "";

function workspaceStorageKey() {
	const target = activeProfile?.target;
	return `tend-workspace:${target ? `ssh:${target}` : "local"}`;
}

function homesStorageKey() {
	const target = activeProfile?.target;
	return `tend-homes:${target ? `ssh:${target}` : "local"}`;
}

function persistWorkspace() {
	if (!workspaceStoreKey) return; // boot renders before the first restore don't save
	try {
		window.localStorage?.setItem(workspaceStoreKey, JSON.stringify(serializeWorkspace(workspace)));
		if (homesStoreKey) {
			window.localStorage?.setItem(homesStoreKey, JSON.stringify(serializeHomes(homes)));
		}
	} catch {
		// storage unavailable — layouts live for the session only
	}
}

// Adopt the active profile's persisted layout + homes. A restored SESSION pane CAN
// cold-boot into a live terminal (attach on mount) — that is desired now. A non-empty
// location hash is an explicit deep link and wins for the initial focus. Vanished
// subjects walk back up per pane on the first board reconcile. The retired spatial
// storage keys are IGNORED (not read, migrated, or deleted).
function adoptWorkspaceForProfile() {
	const key = workspaceStorageKey();
	if (key === workspaceStoreKey) return;
	workspaceStoreKey = key;
	homesStoreKey = homesStorageKey();
	let restored = null;
	try {
		const raw = window.localStorage?.getItem(key);
		restored = raw ? restoreWorkspace(JSON.parse(raw)) : null;
	} catch {
		restored = null;
	}
	try {
		const rawHomes = window.localStorage?.getItem(homesStoreKey);
		homes = (rawHomes ? restoreHomes(JSON.parse(rawHomes)) : null) ?? createHomes();
	} catch {
		homes = createHomes();
	}
	if (restored) {
		const hashState = parseScreenHash(window.location?.hash ?? "");
		if (elementKey(hashState)) {
			// Open the deep-link subject as the focused pane (reuse an empty slot / split).
			const opened = openTransient(homes, restored, hashState);
			homes = opened.homes;
			restored = opened.ws;
		}
		workspace = restored;
	}
	renderWorkspaceChrome();
	syncScreenHash();
}
// ------------------------------------------------- (spatial canvas retired — ticket 025)

const boardOverlay = document.querySelector("#board-overlay");
const boardOverlayMessage = document.querySelector("#board-overlay-message");
const connectionState = document.querySelector("#connection-state");
// True unless the transport is Blocked/Reconnecting. A Start into a down transport
// is a guaranteed failure, so open composers disable their Start while this is false.
let connectionReady = true;
const boardSummary = document.querySelector("#board-summary");
// The Wire tail: docked in the statusbar (one line, mono, truncating) now that the
// rail is gone. Fed from the same journal tail as the floor.
const boardWire = document.querySelector("#board-wire");
// Session chrome is per-PANE now (ticket 025): every session tile owns its own header,
// terminal mounts, and surface panels (cloned from #pane-session-template). The pane's
// element handles live in its terminal registry entry, not in module-level singletons.
const profileTrigger = document.querySelector("#profile-trigger");
const profileMenu = document.querySelector("#profile-menu");
// The connection-profile picker is the shared custom dropdown; the PR picker
// (per-context) uses the same helper, so there is one dropdown look + behavior.
let profileDropdown;
// Add-remote modal (Codex-style): the default step is a LIST of the hosts in
// ~/.ssh/config; "Add manually" is a deliberate second step. See openRemoteModal.
const remoteModal = document.querySelector("#remote-modal");
const remoteListView = document.querySelector("#remote-list-view");
const remoteManualView = document.querySelector("#remote-manual-view");
const remoteHostList = document.querySelector("#remote-host-list");
const remoteAddSelected = document.querySelector("#remote-add-selected");
const remoteAddManual = document.querySelector("#remote-add-manual");
const remoteRescan = document.querySelector("#remote-rescan");
const remoteClose = document.querySelector("#remote-close");
const remoteManualBack = document.querySelector("#remote-manual-back");
const remoteManualName = document.querySelector("#remote-manual-name");
const remoteManualTarget = document.querySelector("#remote-manual-target");
const remoteManualState = document.querySelector("#remote-manual-state");
const remoteManualZellij = document.querySelector("#remote-manual-zellij");
// New-context modal: name + intent. Submit scaffolds the recipe, then opens a primed
// session whose agent interviews the user and authors the context. Opened from the
// composer tile's CTA (per-pane), not a global button.
// Sidebar containers (024 slice 2) — queried here (not in the sidebar section) because
// bootstrapRenderer() runs at module eval and its renderWorkspaceChrome →
// updateSidebarCurrent path reads them before the section's statements execute.
const sidebarContextsEl = document.querySelector("#sb-contexts");
const sidebarNeedYouEl = document.querySelector("#sb-needyou");
const sidebarFootEl = document.querySelector("#sb-foot");
const contextModal = document.querySelector("#context-modal");
const contextForm = document.querySelector("#context-form");
const contextNameInput = document.querySelector("#context-name");
const contextIntentInput = document.querySelector("#context-intent");
const contextIdHint = document.querySelector("#context-id-hint");
const contextCreateButton = document.querySelector("#context-create");
// Fractal v4.1: the modal confirm CTAs adopt the shared shadcn button recipe.
contextCreateButton?.classList.add("btn", "primary");
const contextCloseButton = document.querySelector("#context-close");
const contextStateLabel = document.querySelector("#context-state");
// The model picker is populated dynamically from `pi --list-models` (the
// tend_models backend command), so it never goes stale and includes whatever
// pi knows — including extension providers like ollama/gemma4:latest. The leading
// "Default" option (value "") keeps the scaffold's own default by sending no
// --model override; any other choice is threaded to BOTH `contexts scaffold
// --model` and the primed session's --model. Fetched lazily on open and cached.
const CONTEXT_MODEL_DEFAULT_OPTION = { value: "", label: "Default (gpt-5.5)" };
let contextModelsLoaded = false;
const contextModelTrigger = document.querySelector("#context-model-trigger");
const contextModelMenu = document.querySelector("#context-model-menu");
// The new context's model (its recipe default + the model the primed authoring
// session runs on). "" means "use the context/scaffold default" (no --model).
let contextModelDropdown;
let selectedContextModel = "";
// Bumped whenever the modal opens or closes, so an in-flight submit can detect it
// was dismissed (or superseded) mid-await and skip its remaining side effects.
let contextFlowToken = 0;
// The host alias highlighted in the list step (""), and a lifetime cache of the
// scanned hosts (the rescan button forces a refetch).
let selectedRemoteHost = "";
let remoteHostsCache = null;
let currentBoardState;
// A bounded in-memory tail of the newest journal records — the Rail's `records`
// input (its attention classifier reads asks/dead-letters/events off it) and the
// Wire's data. Appended in onFeedRecords before the reducer consumes them, capped
// so a long-lived window never grows unbounded.
const JOURNAL_TAIL_CAP = 200;
const recentJournalRecords = [];
// True once a journal read (tend_journal_get, via feedInvoke) has rejected — the Wire
// empty state uses it to explain a remote runtime that predates the journal.
let feedJournalFailing = false;
// Concurrent live terminals (ticket 025): every session TILE is live. The canvas is a
// real multiplexer of terminals — up to 4 agent PTYs side by side. The backend already
// multiplexes by (session_id, terminal_id); the renderer mirrors that with a registry
// keyed by a TERMINAL KEY that folds the workspace pane id in, so two tiles of two
// different sessions (or the agent + its side shell) never collide.
//
//   agentKey(paneId)  = "agent:<paneId>"   → backend terminalId "pane:<paneId>"
//   shellKey(paneId)  = "shell:<paneId>"   → backend terminalId "pane:<paneId>:shell"
//
// Each entry owns its own xterm, fit addon, ResizeObserver, DOM mount, and the attach
// record (whose real terminalId is what output routing matches on). Cap 4 bounds the
// agent PTY count.
const AGENT_ROLE = "pi";
const SHELL_ROLE = "shell";
function agentKey(paneId) {
	return `agent:${paneId}`;
}
function shellKey(paneId) {
	return `shell:${paneId}`;
}
function agentTerminalId(paneId) {
	return `pane:${paneId}`;
}
function shellTerminalId(paneId) {
	return `pane:${paneId}:shell`;
}
// terminalKey -> { term, fitAddon, resizeObserver, terminal (attach record), mount,
// paneId, role } for every live PTY across every tile.
const terminals = new Map();
// paneId -> per-pane session state: { session, shellOpen, shellBusy, surface, mount:
// the .session-panel node }. Retained so a tile's shell-toggle / surface swaps address
// only that tile, and a remote session's shell runs on the remote in the workspace.
const paneSessions = new Map();
function paneSession(paneId) {
	return paneSessions.get(paneId);
}
// Session ids whose placeholder creature name we have already tried to upgrade.
// The upgrade pass runs at most once per session id (per renderer lifetime) so a
// failed/slow model call is not retried on every board refresh.
const upgradedSessionNames = new Set();
// Transport-profile module state. Declared here, above the bootstrap calls
// below, because initTransportProfile() reads these during startup — leaving
// them in the transport section further down put them in their temporal dead
// zone at bootstrap and threw "Cannot access 'activeProfile' before
// initialization", halting the whole renderer.
const PROFILES_KEY = "tend.transportProfiles";
let activeProfile = { kind: "local" };
let remoteProfiles = [];
// The journal feed (below) now drives liveness: heartbeats patch the board in
// place and event-class records debounce one quiet reload. This poll is demoted to
// a flat 60s safety net — it catches anything the feed missed (a dropped native
// tail the reconnect hasn't yet healed) and, on a remote profile, is the connection
// pill's drop detector. It is self-scheduling (setTimeout, not setInterval) and
// repaints only when the board state actually differs, so a steady board is free.
const BOARD_POLL_INTERVAL_MS = 60000;
let boardPollInFlight = false;
let boardPollFailures = 0;
let boardPollTimer;
// The Journal feed: the live projection spine. feedSource owns the snapshot+tail
// protocol (anchor → drain → deliver); feedStopTail is the native tail's
// unsubscribe; feedReloadTimer debounces the one quiet reload an event-class record
// triggers. All three are torn down on a profile switch so a stale feed never
// bleeds across profiles.
let feedSource;
let feedStopTail;
let feedReloadTimer;
let feedResubscribeTimer;
// The live transport-reachability state (local | connecting | connected |
// reconnecting | offline). Fed by profile switches, connection probes, and command
// outcomes; drives the connection pill + re-probe scheduling for remote profiles.
let transportState = initialTransportState();
// A pending re-probe timer (a reconnecting remote's next activateProfile attempt),
// so a newer profile switch can cancel a stale scheduled re-probe.
let reprobeTimer;
let draggedSession;
// (draggedContextId is a tombstone — the context-reorder drag retired; sidebar order is
// homes.order and a context homes on the canvas via a sidebar→canvas drag.)
// Monotonic token for board loads. Every load/connect captures the current value;
// when it resolves, a mismatch means a newer load (usually a profile switch) has
// superseded it, so the stale result is discarded instead of painted over the new
// selection. This is what stops "local contexts under the dev-brian label".
let boardLoadToken = 0;

// The single transport-bound IPC client. invokeTend is the ONE choke point for
// every context command; it stamps the active transport profile onto each request
// (except the audited local-only commands) INSIDE the client, so a call site can
// no longer forget to stamp and silently run locally under a remote profile. The
// accessors read the LIVE profile/state dir per call so a mid-flight profile
// switch always applies.
const { invokeTend } = createTendClient({
	getProfile: () => activeProfile,
	getStateDir: () => currentStateDir(),
});

const EMPTY_BOARD_MESSAGE = "No contexts yet.";

// There is NO manual refresh: every mutation hot-reloads automatically. User-driven
// changes already call loadBoard; on top of that the board re-fetches when the
// window becomes visible and on a quiet background poll — so anything mutated
// elsewhere (an agent or monitor creating/closing sessions, a session renamed) shows
// up on its own. The poll is silent: it re-renders only when the board actually
// changed and never touches the connection indicator.
document.addEventListener("visibilitychange", () => {
	if (document.visibilityState === "visible" && !document.body.classList.contains("session-active")) {
		void loadBoard();
	}
});
// Self-scheduling poll loop: each pass schedules the next one, so the cadence can
// adapt (remote is slower; failures back off). Kick it off once at bootstrap.
scheduleBoardPoll();

// The safety-net poll runs on a flat, calm 60s cadence now that the feed carries
// liveness. No backoff math — a steady interval is simpler and, at one read a
// minute, cheap even against a wedged connection.
function boardPollDelay() {
	return BOARD_POLL_INTERVAL_MS;
}

// Arm the next quiet poll. Replaces any pending timer so a cadence change (profile
// switch, failure/recovery) takes effect immediately rather than on the next tick.
// The `.unref()` guard is preserved: under a Node import (the headless bootstrap
// test) an un-unref'd timer pins the event loop open and the test never exits.
// `.unref()` exists only on Node's Timeout handle (the browser returns a bare
// number), so guard it — production polling is unchanged.
function scheduleBoardPoll() {
	if (boardPollTimer) clearTimeout(boardPollTimer);
	boardPollTimer = setTimeout(() => void runBoardPoll(), boardPollDelay());
	if (boardPollTimer && typeof boardPollTimer.unref === "function") boardPollTimer.unref();
}

// One poll pass: do the work, then re-arm regardless of outcome so the loop is
// self-sustaining even if a poll throws.
async function runBoardPoll() {
	try {
		await pollBoardQuietly();
	} finally {
		scheduleBoardPoll();
	}
}
// Session tile controls (back / exit / stop / shell / review / docs / fullscreen) are
// wired PER TILE in mountSessionPane now (ticket 025) — no global session buttons.
// ⌘⇧F / Ctrl⇧F still toggles fullscreen on the FOCUSED session tile.
document.addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return;
	if (event.key !== "F" && event.key !== "f") return;
	if (focusedSubject().level !== "session") return;
	event.preventDefault();
	toggleTerminalFullscreen(workspace.focusedId);
});
// Slice 7: ⌘W closes the FOCUSED pane when the workspace has ≥2 panes. Uses metaKey +
// preventDefault so it doesn't fight the browser's close-tab default INSIDE Tauri (the
// desktop webview has no tabs); a lone pane never closes (never zero panes).
document.addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
	if (event.key !== "w" && event.key !== "W") return;
	event.preventDefault();
	parkWorkspacePane(workspace.focusedId);
});

// Ticket 024 slice 1: the theme rig. Three token value sets live in styles.css
// (`:root` slate default + [data-theme="porcelain"|"graphite"]); switching swaps
// the values behind the same semantic names. theme-boot.js applies the persisted
// choice before first paint (no flash); this section owns cycling (⌘T + the
// statusbar button), persistence, and re-deriving xterm chrome for every open
// terminal — xterm snapshots colors at construction, it doesn't track CSS.
const THEME_KEY = "tend.theme";
const THEMES = ["slate", "porcelain", "graphite"];
// The theme picker is the shared custom dropdown (same helper as the profile/PR/
// model pickers). Guarded: the bootstrap tests boot main.js against a mock
// document, so the elements may be absent.
const themeTrigger = document.querySelector("#theme-trigger");
const themeMenu = document.querySelector("#theme-menu");
const themeDropdown =
	themeTrigger && themeMenu
		? createCustomDropdown({ trigger: themeTrigger, menu: themeMenu, onSelect: (value) => applyTheme(value) })
		: null;

function currentTheme() {
	// Optional-chained: the bootstrap tests boot main.js against a mock
	// document that has no documentElement.
	const value = document.documentElement?.dataset?.theme;
	return THEMES.includes(value) ? value : "slate";
}

function themeLabel(name) {
	return name.charAt(0).toUpperCase() + name.slice(1);
}

function terminalChromeTheme() {
	const rootStyle = getComputedStyle(document.documentElement);
	const token = (name, fallback) => (rootStyle.getPropertyValue(name).trim() || fallback);
	const termBg = token("--term-bg", "#111113");
	return {
		background: termBg,
		foreground: token("--term-fg", "#edeef0"),
		cursor: token("--term-cursor", "#0090ff"),
		cursorAccent: termBg,
		selectionBackground: token("--term-selection", "#363a3f"),
	};
}

function applyTheme(name) {
	const theme = THEMES.includes(name) ? name : "slate";
	if (document.documentElement) document.documentElement.dataset.theme = theme;
	window.localStorage?.setItem(THEME_KEY, theme);
	themeDropdown?.setSelected(theme);
	const chrome = terminalChromeTheme();
	for (const entry of terminals.values()) {
		if (entry?.term) entry.term.options.theme = { ...entry.term.options.theme, ...chrome };
	}
}

themeDropdown?.setOptions(
	THEMES.map((name) => ({ value: name, label: themeLabel(name) })),
	currentTheme(),
);
// ⌘T still cycles themes (the dropdown is the pointer surface). Safe to claim
// inside the Tauri webview (no tabs), same rationale as the ⌘W pane-close
// shortcut above.
document.addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
	if (event.key !== "t" && event.key !== "T") return;
	event.preventDefault();
	applyTheme(THEMES[(THEMES.indexOf(currentTheme()) + 1) % THEMES.length]);
});

// 024 slice 6: ⌘↵ expands the focused tile to the whole canvas and back — view
// state only, the arrangement survives underneath (see toggleExpandFocusedPane).
document.addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
	if (event.key !== "Enter") return;
	if (workspace.panes.length < 2) return;
	event.preventDefault();
	toggleExpandFocusedPane();
});

// 024 slice 6: sidebar keyboard navigation — ↑/↓ rove across headers, folds, and
// rows; →/← expand/collapse on a context header; ↵ activates natively (they are
// buttons, and the synthesized click carries the modifier for ⌘↵-to-split).
sidebarContextsEl?.addEventListener("keydown", (event) => {
	const { key } = event;
	const active = document.activeElement;
	if (key === "ArrowDown" || key === "ArrowUp") {
		const stops = queryAll(sidebarContextsEl, '[data-sb="context-h"], [data-sb="fold"], [data-sb="row"]');
		if (stops.length === 0) return;
		const ix = stops.indexOf(active);
		const next = stops[ix < 0 ? 0 : Math.min(stops.length - 1, Math.max(0, ix + (key === "ArrowDown" ? 1 : -1)))];
		event.preventDefault();
		next?.focus();
		return;
	}
	if ((key === "ArrowRight" || key === "ArrowLeft") && active?.dataset?.sb === "context-h") {
		const collapsed = active.getAttribute("aria-expanded") === "false";
		if ((key === "ArrowRight") === collapsed) {
			event.preventDefault();
			active.querySelector('[data-sb="chev"]')?.click();
			// The repaint replaced the header node — restore keyboard focus to it.
			const contextId = active.closest('[data-sb="context"]')?.dataset.contextId;
			if (contextId) {
				const safeId = String(contextId).replace(/["\\]/g, "\\$&");
				sidebarContextsEl
					.querySelector(`[data-sb="context"][data-context-id="${safeId}"] [data-sb="context-h"]`)
					?.focus();
			}
		}
	}
});
// Esc collapses an EXPANDED tile back to the arrangement first; otherwise it rises the
// focused tile one level (session→context, context→composer). Inert while the terminal
// owns focus (Pi keeps its Esc) or a modal is open.
document.addEventListener("keydown", (event) => {
	if (event.key !== "Escape") return;
	if (!remoteModal.hidden || !contextModal.hidden || (watchModal && !watchModal.hidden)) return;
	// The focused session tile's terminal owns Esc while it holds keyboard focus.
	const focusedId = workspace.focusedId;
	const focused = focusedSubject();
	if (focused.level === "session") {
		const mount = paneSession(focusedId)?.mount?.querySelector?.(".agent-mount");
		if (mount && mount.contains?.(document.activeElement)) return;
	}
	if (expandedPaneId) {
		event.preventDefault();
		toggleExpandFocusedPane();
		return;
	}
	if (focused.level === "session") {
		event.preventDefault();
		jumpPaneBack(focusedId);
		return;
	}
	if (focused.level === "context") {
		event.preventDefault();
		jumpPaneTo(focusedId, { level: "empty" });
	}
});
// Fractal slice 8: attention routing keys. `n` fires the FOCUSED (primary) flow at the
// next waiting subject the router picks (skip-visible-in-any-pane + current); `p` walks
// it backward; digits 1-4 focus tiles (024 slice 6). Inert while typing in a form field OR while the
// terminal owns keyboard focus in a live session (Pi keeps its keys) — same discipline
// as the Esc chain above. A modal open swallows these too.
document.addEventListener("keydown", (event) => handleAttentionKeys(event));

// True when a keystroke belongs to text entry (a form field or the live terminal) and
// must NOT be hijacked by the attention router. Mirrors the Esc-chain guards: an
// input/textarea/select/contenteditable target, or the agent terminal holding focus in a
// session-active window.
function isTypingContext(event) {
	const target = event.target;
	if (target && typeof target.closest === "function") {
		if (target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return true;
	}
	const tag = target?.tagName ? String(target.tagName).toLowerCase() : "";
	if (tag === "input" || tag === "textarea" || tag === "select") return true;
	if (target?.isContentEditable) return true;
	// A live terminal (any tile) holding keyboard focus keeps its keys.
	if (target?.closest?.(".terminal-output")) return true;
	return false;
}

function handleAttentionKeys(event) {
	// Bare keys only — never steal a shortcut chord (⌘W, ⌘⇧F, etc.).
	if (event.metaKey || event.ctrlKey || event.altKey) return;
	// A modal open owns the keyboard.
	if (!remoteModal.hidden || !contextModal.hidden || (watchModal && !watchModal.hidden)) return;
	if (isTypingContext(event)) return;

	const key = event.key;
	if (key === "n" || key === "N") {
		event.preventDefault();
		fireAttention("next");
		return;
	}
	if (key === "p" || key === "P") {
		event.preventDefault();
		fireAttention("prev");
		return;
	}
	// 024 slice 6: digits focus TILES (the agent-manager gesture) — the old 1-9
	// context jump retired with the board-as-screen IA; contexts are one sidebar
	// click (or drag) away.
	if (key >= "1" && key <= "4") {
		const pane = workspace.panes[Number(key) - 1];
		if (!pane) return;
		event.preventDefault();
		focusWorkspacePane(pane.id);
	}
}

// The live attention snapshot the router reads — the same classifier the board headline
// runs, so `n` lands on exactly the subjects the "N need you" chip counts.
function currentAttention() {
	return classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
}

// Fire the FOCUSED flow (design rule 5: acts on the focused pane) at the next/previous
// waiting subject. The router skips subjects already visible in ANY pane and the primary's
// current subject, then wraps. Jump the PRIMARY flow to the target's session via the
// normal enterSession path. null → nothing to fire at.
function fireAttention(direction) {
	const query = { attention: currentAttention(), panes: workspace.panes, current: focusedSubject() };
	const fire = direction === "prev" ? prevFire(query) : nextFire(query);
	if (!fire || !fire.sessionId) return;
	void enterSession(fire.sessionId);
}
// Add-remote modal: Escape, the × button, and a backdrop click all close it;
// the dropdown keeps its own outside-click/Escape close.
document.addEventListener("keydown", (event) => {
	if (event.key === "Escape" && !remoteModal.hidden) closeRemoteModal();
});
remoteModal.addEventListener("click", (event) => {
	if (event.target.closest("[data-remote-dismiss]")) closeRemoteModal();
});
installModalFocusTrap(remoteModal, remoteFocusables);
remoteClose.addEventListener("click", () => closeRemoteModal());
remoteAddManual.addEventListener("click", () => showManualStep());
remoteManualBack.addEventListener("click", () => showListStep());
remoteRescan.addEventListener("click", () => loadRemoteHosts({ force: true }));
remoteAddSelected.addEventListener("click", () => commitSelectedHost());
remoteManualView.addEventListener("submit", (event) => submitManualRemote(event));

// New-context modal wiring: opened from the composer tile's CTA (per-pane); Escape / × /
// backdrop close; the name field previews the derived storage-safe id; submit runs the flow.
contextCloseButton.addEventListener("click", () => closeContextModal());
document.addEventListener("keydown", (event) => {
	if (event.key === "Escape" && !contextModal.hidden) closeContextModal();
});
contextModal.addEventListener("click", (event) => {
	if (event.target.closest("[data-context-dismiss]")) closeContextModal();
});
installModalFocusTrap(contextModal, contextFocusables);
contextNameInput.addEventListener("input", () => {
	const id = slugifyContextId(contextNameInput.value);
	contextIdHint.textContent = id ? `context id: ${id}` : "";
});
contextForm.addEventListener("submit", (event) => submitNewContext(event));

// ---------------------------------------------- watch-PRs modal (opt-in babysitting)
// Babysitting is a CHOICE: a github-prs monitor only acts on the PRs picked
// here (its poll.watchedPrs list; [] watches none). The list of open PRs comes
// from the same tend_list_prs the new-session picker uses; Save REPLACES the
// monitor's watch list via tend_monitor_runtime action=watch — which lands as
// a durable recipe param for recipe-managed monitors, so a re-sync never
// clobbers the choice.
const watchModal = document.querySelector("#watch-modal");
const watchPrList = document.querySelector("#watch-pr-list");
const watchStateEl = document.querySelector("#watch-state");
let watchModalSubject; // { monitorId } while open

function watchFocusables() {
	return [...watchModal.querySelectorAll("button:not([disabled]), input:not([disabled])")].filter(
		(el) => el.offsetParent !== null,
	);
}

async function openWatchModal(monitor, context) {
	if (!watchModal) return;
	watchModalSubject = { monitorId: monitor.id };
	if (watchStateEl) watchStateEl.textContent = "";
	watchPrList?.replaceChildren?.(el("p", WATCH_QUIET, "Loading open PRs…"));
	watchModal.hidden = false;
	const watched = new Set((Array.isArray(monitor.watchedPrs) ? monitor.watchedPrs : []).map(Number));
	const request = { contextId: context?.id ?? monitor.contextId, cwd: context?.cwd || DEFAULT_REPO_DIR };
	const response = await invokeTend("tend_list_prs", request);
	// Closed (or reopened for another monitor) while the list was in flight.
	if (watchModal.hidden || watchModalSubject?.monitorId !== monitor.id) return;
	if (!response.ok && watchStateEl) {
		watchStateEl.textContent = `Couldn’t list open PRs (${response.code}) — showing the saved watch list.`;
	}
	const prs = response.ok && Array.isArray(response.data?.prs) ? response.data.prs : [];
	const rows = [];
	const seen = new Set();
	for (const pr of prs) {
		const number = Number(pr.number);
		if (!Number.isInteger(number) || number <= 0) continue;
		seen.add(number);
		rows.push(watchPrRow(number, `#${number} ${pr.title ?? ""}`.trim(), pr.headRefName ?? "", watched.has(number)));
	}
	// Watched numbers that aren't open anymore stay visible (and checked) so the
	// operator can see and drop them — never silently forgotten.
	for (const number of [...watched].sort((a, b) => a - b)) {
		if (seen.has(number)) continue;
		rows.push(watchPrRow(number, `#${number}`, "not in open PRs — kept until unchecked", true));
	}
	if (!rows.length) rows.push(el("p", WATCH_QUIET, "No open PRs."));
	watchPrList?.replaceChildren?.(...rows);
}

function watchPrRow(number, title, sub, checked) {
	const row = document.createElement("label");
	row.className = WATCH_ROW;
	const box = document.createElement("input");
	box.type = "checkbox";
	box.className = "self-center [accent-color:var(--foreground)]";
	box.checked = checked;
	box.dataset.pr = String(number);
	row.append(box, el("span", WATCH_TITLE, title), el("span", WATCH_SUB, sub));
	return row;
}

function closeWatchModal() {
	if (!watchModal) return;
	watchModal.hidden = true;
	watchModalSubject = undefined;
}

async function saveWatchModal() {
	if (!watchModal || !watchModalSubject) return;
	const watchedPrs = queryAll(watchPrList, 'input[type="checkbox"]')
		.filter((box) => box.checked)
		.map((box) => Number(box.dataset.pr))
		.filter((pr) => Number.isInteger(pr) && pr > 0);
	if (watchStateEl) watchStateEl.textContent = "Saving…";
	const response = await invokeTend("tend_monitor_runtime", {
		action: "watch",
		monitorId: watchModalSubject.monitorId,
		watchedPrs,
	});
	if (!response.ok) {
		if (watchStateEl) watchStateEl.textContent = `Couldn’t save: ${response.code}: ${response.message}`;
		return;
	}
	closeWatchModal();
	await loadBoard();
}

document.querySelector("#watch-close")?.addEventListener("click", () => closeWatchModal());
document.querySelector("#watch-save")?.addEventListener("click", () => void saveWatchModal());
document.addEventListener("keydown", (event) => {
	if (event.key === "Escape" && watchModal && !watchModal.hidden) closeWatchModal();
});
watchModal?.addEventListener("click", (event) => {
	if (event.target.closest("[data-watch-dismiss]")) closeWatchModal();
});
if (watchModal) installModalFocusTrap(watchModal, watchFocusables);

// The model picker reuses the shared glass dropdown, like the profile/PR pickers.
// It starts with only the "Default" option; openContextModal lazily loads pi's
// full model list into it.
if (contextModelTrigger && contextModelMenu) {
	contextModelDropdown = createCustomDropdown({
		trigger: contextModelTrigger,
		menu: contextModelMenu,
		onSelect: (value) => {
			selectedContextModel = value;
		},
	});
	contextModelDropdown.setOptions([CONTEXT_MODEL_DEFAULT_OPTION], "");
}

// The browser (serve) transport needs the per-process token before any command
// is issued. There is no build step and we do not edit index.html, so the
// renderer fetches the generated `/config.js` itself: under Tauri this resolves
// to the static no-op (token stays null and the Tauri-IPC path is taken); under
// serve it returns `window.__TEND_SERVE__ = { token, base }`. Desktop never
// blocks because the fetch is local-origin and the no-op returns instantly.
// Serve-transport SSE streams, one per pane id ("pi"/"shell"). Desktop uses the
// single global Tauri listener instead, so this stays empty there.
const eventSources = new Map();

bootstrapRenderer();

async function bootstrapRenderer() {
	// Slice 7: paint the (single-pane) workspace chrome once at boot so data-n + the
	// multi-pane flag are set before the first board load.
	renderWorkspaceChrome();
	await loadServeConfig();
	initTransportProfile();
	// 024 slice 5: the profile is resolved — adopt its persisted tile arrangement
	// (an explicit deep-link hash still wins for the primary pane).
	adoptWorkspaceForProfile();
	startTerminalEventListener();
	// Route boot through activateProfile so a persisted remote profile probes the
	// connection first (showing "Connecting…" + the loader) instead of silently
	// firing a board_get over a cold SSH master; local just loads.
	void activateProfile();
}

// Populate window.__TEND_SERVE__ from the server-generated config when the
// Tauri bridge is absent. The served config.js is a single assignment of the
// form `window.__TEND_SERVE__ = { token: "<hex>", base: "..." };`. We extract
// and JSON.parse just that object literal — never eval the file — so the token
// reaches the renderer with no HTML change and no code-execution surface.
async function loadServeConfig() {
	if (window.__TAURI__?.core?.invoke) return;
	if (window.__TEND_SERVE__) return;
	try {
		const res = await fetch("./config.js", { cache: "no-store" });
		if (!res.ok) return;
		const config = parseServeConfig(await res.text());
		if (config) window.__TEND_SERVE__ = config;
	} catch {
		// No serve config available (e.g. opened as a bare file); the renderer
		// falls back to reporting the transport as unavailable on first command.
	}
}

// Pull the config fields out of `window.__TEND_SERVE__ = { token: "...",
// base: "..." };` without executing the served file. The serve emits unquoted JS
// keys with JSON-string values, so we read each known field's quoted value
// directly (JSON.parse of the string literal handles any escaping). No eval, no
// code-execution surface — only the fixed `token`/`base` fields are honored.
function parseServeConfig(source) {
	const token = readServeConfigString(source, "token");
	if (token === null) return null;
	const base = readServeConfigString(source, "base");
	return { token, base: base ?? "" };
}

function readServeConfigString(source, key) {
	const match = source.match(new RegExp(`${key}\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`));
	if (!match) return null;
	try {
		return JSON.parse(match[1]);
	} catch {
		return null;
	}
}

async function loadBoard(token = ++boardLoadToken) {
	setConnection("Loading");
	showBoardOverlay("loading", "Loading contexts…");
	const response = await invokeTend("tend_board_get", boardRequest());
	// A newer load/switch started while this was in flight — discard the stale result.
	if (token !== boardLoadToken) return;
	if (!response.ok) {
		// No backend bridge at all (a browser / design preview): fall back to the
		// sample board so the UI is still explorable. A real backend failure is NOT
		// masked with fake contexts — it surfaces the actual code/message so a broken
		// connection (e.g. SSH auth, missing remote state) is debuggable.
		if (response.code === "TAURI_UNAVAILABLE") {
			setConnection("Offline");
			hideBoardOverlay();
			renderBoard(sampleBoard());
			return;
		}
		// On a remote profile, route the failure through the reducer so the pill and
		// the error overlay agree (a reconnectable drop reads Reconnecting + re-probes;
		// a terminal one reads Offline). setTransportState owns the pill in that case.
		if (isRemoteProfile(activeProfile) && isReconnectableCode(response.code)) {
			setTransportState(reduceTransport(transportState, { type: "commandFailed", code: response.code, now: Date.now() }));
		} else {
			setConnection("Offline");
		}
		showBoardError(
			`Couldn’t load the board for ${profileLabel(activeProfile)}.`,
			response.code,
			response.message,
			() => void activateProfile(),
		);
		return;
	}
	const data = response.data;
	if (isRemoteProfile(activeProfile)) setTransportState(reduceTransport(transportState, { type: "commandOk" }));
	setConnection("Live");
	boardPollFailures = 0;
	applyBoardData(data);
	// The board is live: hand liveness to the journal feed. Fire-and-forget — a feed
	// that fails to start must never break the board (the safety-net poll covers it).
	startJournalFeed();
	// Best-effort, fire-and-forget: upgrade any still-placeholder names whose
	// session has since gained context. Never awaited, never blocks the board.
	upgradeSessionNames(data);
}

// Render a successful board payload and reconcile the canvas overlay: a focused
// session takes over (overlay hidden, terminal attached), a context-less board
// shows the gentle empty state, and a populated board hides the overlay. Shared by
// the initial load and the background poll so both keep the overlay in sync.
function applyBoardData(data) {
	renderBoard(data);
	renderBoardSummary(data.summary);
	renderWire();
	// Deep-link boot: the first live board reconciles the hash-seeded focused subject.
	// renderBoard already ran reconcile per pane, so consume the seed once here.
	if (deepLinkPending) {
		deepLinkPending = false;
		consumeDeepLink();
	}
	const contexts = Array.isArray(data.contexts) ? data.contexts : [];
	// The board-empty overlay only shows when the canvas is otherwise idle (a lone empty
	// composer pane and nothing homed).
	const anyContent = workspace.panes.some((p) => elementKey(p.screenState));
	if (anyContent) {
		hideBoardOverlay();
	} else if (contexts.length === 0) {
		showBoardEmpty();
	} else {
		hideBoardOverlay();
	}
}

// Land the boot deep-link: a focused SESSION subject cold-attaches its terminal (the tile
// already mounts it on render, so a re-render nudge is enough). Context/empty need
// nothing beyond the render that already ran. The hash is re-synced honestly.
function consumeDeepLink() {
	const focused = focusedSubject();
	if (focused.level === "session") {
		// The session tile is already mounted by renderWorkspaceChrome; just keep the hash.
		syncScreenHash();
		return;
	}
	// A context/empty subject is already painted by renderWorkspaceChrome.
	syncScreenHash();
}

// The board summary line in the status bar, composed from the payload's `summary`
// object (tend_state.rs app_state_from_board_state): total sessions and how many
// monitors are live vs total. Tolerant of a missing/partial summary — an absent
// summary just clears the line rather than rendering "undefined".
function renderBoardSummary(summary) {
	if (!boardSummary) return;
	if (!summary || typeof summary !== "object") {
		boardSummary.textContent = "";
		return;
	}
	const parts = [];
	const sessions = Number(summary.sessions ?? 0);
	if (Number.isFinite(sessions) && sessions > 0) {
		parts.push(sessions === 1 ? "1 session" : `${sessions} sessions`);
	}
	const monitors = Number(summary.monitors ?? 0);
	if (Number.isFinite(monitors) && monitors > 0) {
		const running = Number(summary.runningSchedulers ?? 0);
		const live = Number.isFinite(running) ? running : 0;
		parts.push(`${live}/${monitors} monitors live`);
	}
	boardSummary.textContent = parts.join(" · ");
}

// Resume all: start every stopped monitor on the board via the existing monitor
// runtime path, then ONE quiet reload — a per-monitor reload would thrash the
// board mid-start. This is the automation control that used to live on the
// automation-notice strip; it now rides the headline.
function resumeAllMonitors() {
	const monitors = allBoardMonitors();
	void (async () => {
		for (const monitor of monitors) {
			if (monitorScheduler(monitor).status === "running") continue;
			try {
				await invokeTend("tend_monitor_runtime", { action: "start", id: monitor.id });
			} catch {
				// A monitor that won't start is non-fatal; the reload reconciles the rest.
			}
		}
		await loadBoard();
	})();
}

// --- The Wire tail ------------------------------------------------------------
// Docked in the statusbar now (the rail is gone): the newest event-class journal
// line, one line, mono, truncating. Quiet states say why (wireEmptyMessage) rather
// than render as silent dead space.

// Event-class records worth showing on the Wire (heartbeats are collapsed out).
// Anything not a heartbeat is an event by our record schema.
function isWireEvent(record) {
	return record && record.class !== "heartbeat";
}

function renderWire() {
	if (!boardWire) return;
	const events = recentJournalRecords.filter(isWireEvent);
	const newest = events[events.length - 1];
	boardWire.textContent = newest ? wireLineText(newest) : wireEmptyMessage();
	boardWire.title = boardWire.textContent;
}

// The Wire's quiet-state line. On a remote profile whose journal reads have been
// failing, the runtime predates the journal spine — say so and point at the fix;
// otherwise the feed is simply idle.
function wireEmptyMessage() {
	if (isRemoteProfile(activeProfile) && feedJournalFailing) {
		return "Wire quiet — the remote runtime predates the journal. Run “Set up remote” to upgrade.";
	}
	return "Wire quiet — no activity yet.";
}

// One Wire entry: HH:MM:SS + kind + the context/session it touched.
function wireLineText(record) {
	const ts = wireTime(record?.ts);
	const kind = typeof record?.kind === "string" ? record.kind : "record";
	const target = record?.sessionId || record?.contextId || record?.eventId || "";
	return target ? `${ts} ${kind} · ${target}` : `${ts} ${kind}`;
}

function wireTime(iso) {
	if (!iso) return "--:--:--";
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return "--:--:--";
	return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
}

// Append a batch of journal records to the bounded Wire tail, capped so a
// long-lived window never grows without bound. Called from onFeedRecords BEFORE
// the reducer consumes the batch.
function appendJournalTail(records) {
	if (!Array.isArray(records)) return;
	for (const record of records) {
		if (record && typeof record === "object") recentJournalRecords.push(record);
	}
	if (recentJournalRecords.length > JOURNAL_TAIL_CAP) {
		recentJournalRecords.splice(0, recentJournalRecords.length - JOURNAL_TAIL_CAP);
	}
}

// True full-bleed toggle: collapses the rail to zero and gives the terminal the
// whole viewport (today's exact experience). Only meaningful while a session is
// focused. Re-fits the agent terminal so xterm tracks the new layout.
// Expand a session tile to fill the canvas (the shared expand path) AND toggle its
// full-bleed header-hidden mode. Acts on the given (focused) session tile.
function toggleTerminalFullscreen(paneId) {
	const state = paneSession(paneId);
	if (!state) return;
	const node = state.mount;
	const full = node?.classList?.toggle?.("session-fullscreen");
	node?.querySelector?.('[data-ss="toggle-fullscreen"]')?.setAttribute("aria-pressed", full ? "true" : "false");
	// Also expand the tile to the whole canvas if it isn't already.
	if (full && expandedPaneId !== paneId) toggleExpandFocusedPane();
	else if (!full && expandedPaneId === paneId) toggleExpandFocusedPane();
	fitPane(agentKey(paneId));
	if (state.shellOpen) fitPane(shellKey(paneId));
}

// Paint the board state overlay. `variant` is loading | error | empty. It's a sibling of
// #workspace (covers the whole canvas region) — the panes stay put underneath.
function showBoardOverlay(variant, message) {
	if (!boardOverlay) return;
	// State moved off `.is-*` classes onto `data-overlay-state` (ticket 026); the state-keyed
	// glow + error-message tint in base.css key off this attribute.
	boardOverlay.dataset.overlayState = variant;
	boardOverlayMessage.replaceChildren(document.createTextNode(message ?? ""));
	boardOverlay.hidden = false;
}

// Error variant of the overlay: a headline, the backend error code as an inline
// code chip (so the failure is scannable), the detail message, and a Retry button.
function showBoardError(headline, code, detail, onRetry) {
	if (!boardOverlay) return;
	showBoardOverlay("error", "");
	const fragments = [document.createTextNode(headline)];
	if (code) {
		const chip = document.createElement("code");
		chip.textContent = code;
		fragments.push(document.createElement("br"), chip);
	}
	if (detail) {
		fragments.push(document.createTextNode(`\n${detail}`));
	}
	if (typeof onRetry === "function") {
		const retry = document.createElement("button");
		retry.type = "button";
		retry.className = BOARD_OVERLAY_BTN;
		retry.textContent = "Retry";
		retry.addEventListener("click", onRetry);
		fragments.push(document.createElement("br"), retry);
	}
	boardOverlayMessage.replaceChildren(...fragments);
}

// Empty variant of the overlay: the gentle message plus a REAL "+ New context"
// button. showBoardOverlay clears the grid — including the docked #new-context
// card — so the overlay must carry the action itself, never just point at it.
function showBoardEmpty() {
	if (!boardOverlay) return;
	showBoardOverlay("empty", EMPTY_BOARD_MESSAGE);
	const cta = document.createElement("button");
	cta.type = "button";
	cta.className = BOARD_OVERLAY_BTN;
	cta.textContent = "+ New context";
	cta.addEventListener("click", () => openContextModal());
	boardOverlayMessage.append(document.createElement("br"), cta);
}

function hideBoardOverlay() {
	if (!boardOverlay) return;
	boardOverlay.hidden = true;
	delete boardOverlay.dataset.overlayState;
}

// An exact structural equality on the board's visible payload — contexts + summary.
// The feed does the fine-grained work; this is the safety-net poll's cheap guard so
// an unchanged board costs one board_get and no DOM churn. Honest equality (a full
// JSON compare), not the old minute-bucketed staleness hack that could mask a real
// change for up to a minute.
function boardStatesEqual(a, b) {
	return (
		JSON.stringify({ contexts: a?.contexts ?? [], summary: a?.summary ?? null }) ===
		JSON.stringify({ contexts: b?.contexts ?? [], summary: b?.summary ?? null })
	);
}

// Silent board refresh for the safety-net poll: no connection-pill churn, and it
// only re-renders when the board actually differs. Skipped while a session is
// focused (the terminal owns the screen) or the window is hidden. The FEED keeps
// running regardless — only this poll pauses.
async function pollBoardQuietly() {
	if (boardPollInFlight) return;
	if (document.hidden || document.body.classList.contains("session-active")) return;
	// A loading or error overlay owns the canvas: don't let a quiet poll fight the
	// loader or paint over an error the user is reading. The empty state still polls
	// so a newly-created context appears without a manual refresh.
	if (boardOverlay && !boardOverlay.hidden && boardOverlay.dataset.overlayState !== "empty") return;
	const token = boardLoadToken;
	const remote = isRemoteProfile(activeProfile);
	boardPollInFlight = true;
	try {
		const response = await invokeTend("tend_board_get", boardRequest());
		// A load or profile switch happened mid-poll — discard this stale result.
		if (token !== boardLoadToken) return;
		if (!response?.ok) {
			// The poll normally swallows failures (it must not fight a load or nag the
			// pill). But on a REMOTE profile a reconnectable SSH drop is exactly the
			// signal that the connection died between polls: feed the reducer and flip
			// the pill to Reconnecting so the connection pill reflects the drop.
			boardPollFailures += 1;
			if (remote && isReconnectableCode(response.code)) {
				setTransportState(reduceTransport(transportState, { type: "commandFailed", code: response.code, now: Date.now() }));
			}
			return;
		}
		boardPollFailures = 0;
		if (remote) setTransportState(reduceTransport(transportState, { type: "commandOk" }));
		if (document.body.classList.contains("session-active")) return;
		if (boardStatesEqual(response.data, currentBoardState)) return;
		applyBoardData(response.data);
	} finally {
		boardPollInFlight = false;
	}
}

// --- Journal feed --------------------------------------------------------------
// Wire the finished feed building blocks (feed-channel + feed-source + board-reduce)
// into the live board. Heartbeats patch the affected context cards in place; an
// event-class record debounces one quiet board_get; a lineage gap re-anchors (inside
// the source) and restarts the native tail from the new cursor.

// The transport mode the feed runs in: remote profiles poll (no tail); a serve
// transport streams over SSE; desktop pushes over Tauri events.
function feedMode() {
	if (isRemoteProfile(activeProfile)) return "remote";
	if (window.__TEND_SERVE__) return "serve";
	return "desktop";
}

// Unwrap the IpcResult the feed channel consumes: the feed speaks in plain data +
// throws, so a failed command surfaces as a rejected promise the source's own
// try/catch counts as a failure rather than a silently-applied bad page.
async function feedInvoke(command, request) {
	const result = await invokeTend(command, request);
	if (!result?.ok) {
		// A rejected journal read is the tell that a remote runtime predates the
		// journal spine; the Wire empty state reads this to explain the quiet.
		if (command === "tend_journal_get") feedJournalFailing = true;
		throw new Error(`${result?.code ?? "FEED_ERROR"}: ${result?.message ?? command}`);
	}
	if (command === "tend_journal_get") feedJournalFailing = false;
	return result.data;
}

// A setTimeout that unrefs (like the board poll) so the headless bootstrap test's
// event loop is never pinned open by a feed timer.
function feedSetTimer(fn, ms) {
	const id = setTimeout(fn, ms);
	if (id && typeof id.unref === "function") id.unref();
	return id;
}

// Start the journal feed for the active profile. Idempotent: a feed already running
// (a repeat loadBoard from the poll/detach) is left alone. Never throws — a failed
// start is logged and the safety-net poll carries liveness until the next reload.
function startJournalFeed() {
	if (feedSource) return;
	void (async () => {
		try {
			const channel = createFeedChannel({
				mode: feedMode(),
				invoke: feedInvoke,
				subscribe: (eventName, handler) => window.__TAURI__?.event?.listen(eventName, handler),
				openStream: (url, onData) => {
					const source = new EventSource(url);
					source.addEventListener(JOURNAL_RECORDS_EVENT, (event) => onData(event.data));
					source.onmessage = (event) => onData(event.data);
					return () => source.close();
				},
				serve: window.__TEND_SERVE__,
			});
			const source = createFeedSource({
				mode: channel.mode,
				snapshot: channel.snapshot,
				fetch: channel.fetch,
				onRecords: onFeedRecords,
				onGap: onFeedGap,
				pollIntervalMs: channel.mode === "poll" ? 12000 : 5000,
				setTimer: feedSetTimer,
				clearTimer: clearTimeout,
			});
			feedSource = source;
			await source.start();
			// A profile switch may have torn the feed down while start() awaited — if
			// this source is no longer the live one, don't attach a tail to it.
			if (feedSource !== source) return;
			if (channel.subscribeTail) {
				feedStopTail = await channel.subscribeTail(source.cursor(), (payload) => source.deliver(payload));
			}
		} catch (error) {
			console.error(`Journal feed failed to start: ${String(error?.message ?? error)}`);
		}
	})();
}

// Tear the feed down: stop the source, drop the native tail, and clear any pending
// debounce / re-subscribe timers. Called on a profile switch so no stale feed bleeds
// into the next profile.
function stopJournalFeed() {
	if (feedSource) {
		feedSource.stop();
		feedSource = undefined;
	}
	if (typeof feedStopTail === "function") {
		try {
			feedStopTail();
		} catch {
			// A best-effort unsubscribe; a throwing listener teardown is not fatal.
		}
	}
	feedStopTail = undefined;
	if (feedReloadTimer) {
		clearTimeout(feedReloadTimer);
		feedReloadTimer = undefined;
	}
	if (feedResubscribeTimer) {
		clearTimeout(feedResubscribeTimer);
		feedResubscribeTimer = undefined;
	}
}

// Fold a batch of journal records onto the live board. Heartbeats patch in place;
// anything structural (event-class / unknown) debounces one quiet reload.
function onFeedRecords(records) {
	// Feed the Wire tail BEFORE the reducer consumes the batch, then repaint the
	// headline + Wire from the fresh state + tail. Both are chrome that renders
	// whether or not the floor repaints (heartbeat, reload, or focused session).
	appendJournalTail(records);
	const result = applyJournalRecords(currentBoardState, records);
	currentBoardState = result.state;
	renderWire();
	if (result.needsReload) {
		// Coalesce a burst of event-class records into a single quiet board_get.
		if (feedReloadTimer) clearTimeout(feedReloadTimer);
		feedReloadTimer = feedSetTimer(() => {
			feedReloadTimer = undefined;
			void quietReload();
		}, 300);
		return;
	}
	// A heartbeat-only batch: patch the sidebar's touched context groups, then reconcile
	// every pane against the fresh state and refresh its live body in place (ticket 025 —
	// the panes ARE the board, so there is no separate card grid to patch).
	if (result.changedContextIds.length === 0) return;
	for (const contextId of result.changedContextIds) repaintSidebarContext(contextId);
	homes = normalizeHomes(homes, currentBoardState.contexts, workspace);
	reconcileAllPanes(currentBoardState);
	renderWorkspaceChrome();
}

// ------------------------------------------------------------ sidebar (024 slice 2)
// The agent-manager sidebar: a persistent projection of the SAME models the board
// renders — orderContexts for context order, contextCard for cause folds / state rows /
// chips, boardHeadline for the rollup + vitals. Read-only this slice: rows enter the
// session on the focused flow, headers descend to the context, ⌘click opens a split.
// Collapse state is view comfort, persisted like the board order. (The sb-* element
// consts live up in the DOM-queries block — bootstrap reads them at module eval.)
const SIDEBAR_COLLAPSED_KEY = "tend.sidebarCollapsed";

function readSidebarCollapsed() {
	try {
		const raw = window.localStorage?.getItem(SIDEBAR_COLLAPSED_KEY);
		const list = raw ? JSON.parse(raw) : [];
		return new Set(Array.isArray(list) ? list.map(String) : []);
	} catch {
		return new Set();
	}
}
let sidebarCollapsed = readSidebarCollapsed();

function persistSidebarCollapsed() {
	try {
		window.localStorage?.setItem(SIDEBAR_COLLAPSED_KEY, JSON.stringify([...sidebarCollapsed]));
	} catch {
		// storage unavailable — collapse state lives for the session only
	}
}

// Sidebar row order inside a context: attention first, then activity, then the
// tail — the classifier already assigned the states; this is display order only.
const SIDEBAR_STATE_WEIGHT = { failed: 0, waiting: 1, working: 2, idle: 3, done: 4 };

// Shared row utilities (baseline .sb-row): a 3-col grid, inset from the sidebar edges,
// rounded soft-fill selection, hover = background shift, the house inset focus ring, and
// the dragging fade via the data-dragging hook. Reused by mention rows + pinned rows.
const SB_ROW_CLASSES = [
	"grid grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-[7px]",
	"w-[calc(100%-12px)] mx-[6px] py-[4px] pr-[6px] pl-[8px] min-h-[30px] rounded",
	"text-foreground cursor-pointer text-left text-base",
	"transition-[background-color,color] duration-[120ms] ease-[cubic-bezier(0.22,0.61,0.36,1)]",
	"hover:bg-muted aria-current:bg-muted",
	"focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]",
	"data-[dragging]:opacity-55",
].join(" ");

function renderSidebar(attention) {
	if (!sidebarContextsEl) return;
	const state = currentBoardState;
	const contexts = Array.isArray(state?.contexts) ? state.contexts : [];
	const groups =
		attention ?? classifyAttention({ board: state, records: recentJournalRecords, now: Date.now() });

	// Rollup: the sidebar's copy of the board headline. Click = `n` (next fire).
	if (sidebarNeedYouEl) {
		const head = boardHeadline({ attention: groups, board: state });
		sidebarNeedYouEl.hidden = head.clear;
		if (!head.clear) {
			sidebarNeedYouEl.replaceChildren(
				el("span", "", `${head.total} need you`),
				el(
					"span",
					"ml-auto min-w-0 font-normal text-xs opacity-85 whitespace-nowrap overflow-hidden text-ellipsis",
					head.causeText,
				),
			);
			sidebarNeedYouEl.title = head.causeText
				? `${head.total} need you — ${head.causeText}. Go to the next session that needs you (n)`
				: "Go to the next session that needs you (n)";
		}
		if (sidebarFootEl) {
			const parts = [`${head.sessionCount} session${head.sessionCount === 1 ? "" : "s"}`];
			if (head.monitorsAll > 0) parts.push(`${head.monitorsUp}/${head.monitorsAll} monitors`);
			const footKids = [el("span", "min-w-0 overflow-hidden text-ellipsis", parts.join(" · "))];
			// The automation strip: when a monitor is paused/stopped, the footer offers a
			// one-click "Resume all" (ticket 025 moved this affordance off the retired board
			// headline into the sidebar rollup). Starts every stopped monitor + reloads once.
			if (head.automationPaused) {
				footKids.push(el("span", "min-w-0 overflow-hidden text-ellipsis text-warn", "· automation paused"));
				const resume = el(
					"button",
					"flex-none ml-auto border border-border-strong bg-transparent text-foreground text-xs py-[6px] px-[10px] rounded-sm cursor-pointer hover:border-accent hover:text-accent",
					"Resume all",
				);
				resume.type = "button";
				resume.title = "Start every stopped monitor on the board";
				resume.addEventListener("click", () => resumeAllMonitors());
				footKids.push(resume);
			}
			sidebarFootEl.replaceChildren(...footKids);
		}
	}

	// Rows are DERIVED (ticket 025): every context WITHOUT a non-transient canvas tile,
	// plus every pinned session without one. A row open as the transient pane renders as
	// a STUB. Ordered by homes.order. Canvas-homed elements have no handle (no duplication).
	const rows = deriveSidebar(homes, contexts, workspace);
	if (rows.length === 0) {
		sidebarContextsEl.replaceChildren(el("p", "pt-[4px] pr-[10px] pb-[4px] pl-[20px] text-faint text-sm", "No contexts yet — + New context to start."));
		return;
	}
	const byId = new Map(contexts.map((c) => [String(c?.id ?? ""), c]));
	const nodes = rows.map((row) => {
		if (row.kind === "context") {
			return renderSidebarContext(byId.get(row.contextId), groups, row.open);
		}
		return renderSidebarPinnedSession(row, byId.get(row.contextId), groups);
	});
	sidebarContextsEl.replaceChildren(...nodes);
}

function renderSidebarContext(context, attention, open) {
	if (!context) return el("p", "pt-[4px] pr-[10px] pb-[4px] pl-[20px] text-faint text-sm", "");
	const card = contextCard({ context, attention });
	const section = document.createElement("section");
	section.className = "mt-[14px]";
	section.dataset.sb = "context";
	section.dataset.contextId = card.id;
	if (open) section.dataset.open = "";
	// A session dragged from another context can be dropped onto this handle to move it.
	configureSessionDropTarget(section, context);
	const collapsed = !open && sidebarCollapsed.has(card.id);

	// Header: chevron (collapse toggle) + name (open the context transiently; drag homes
	// it) + count chips. A row open on the canvas shows an open-dot and focuses the tile.
	// The OPEN handle reads via a persistent fill + brighter, heavier label (baseline
	// .sb-context.is-open > .sb-context-h) — applied here since the renderer knows `open`.
	const header = document.createElement("button");
	header.type = "button";
	header.dataset.sb = "context-h";
	header.className = [
		"flex items-center gap-[6px] w-full py-[3px] pr-[12px] pl-[10px] rounded text-sm cursor-pointer text-left",
		"transition-[background-color,color] duration-[120ms] ease-[cubic-bezier(0.22,0.61,0.36,1)]",
		"focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring)]",
		"data-[dragging]:opacity-55",
		open
			? "bg-muted text-foreground font-semibold"
			: "text-faint font-medium hover:bg-muted hover:text-muted-foreground",
	].join(" ");
	header.setAttribute("aria-expanded", String(!collapsed));
	const chev = el("span", "flex-none w-[10px] text-faint text-[9px]", collapsed ? "▸" : "▾");
	chev.dataset.sb = "chev";
	chev.title = collapsed ? "Expand" : "Collapse";
	chev.addEventListener("click", (event) => {
		event.stopPropagation();
		if (open) return; // a stub has no body to expand
		if (sidebarCollapsed.has(card.id)) sidebarCollapsed.delete(card.id);
		else sidebarCollapsed.add(card.id);
		persistSidebarCollapsed();
		repaintSidebarContext(card.id);
	});
	const chips = el("span", "ml-auto flex gap-1 flex-none");
	chips.replaceChildren(...contextChips(card.chips));
	const name = el("span", "min-w-0 whitespace-nowrap overflow-hidden text-ellipsis", card.name);
	// Open state reads via a background fill on the handle (CSS .sb-context.is-open),
	// not an appended dot — so the count chips never shift when a context opens.
	header.replaceChildren(chev, name, chips);
	header.title = `Open ${card.name} — drag onto the canvas to keep it there`;
	configureNavDragSource(header, `context:${card.id}`);
	header.addEventListener("click", () => {
		if (open) return focusPaneShowing({ level: "context", contextId: card.id });
		openTransientSubject({ level: "context", contextId: card.id });
	});
	section.appendChild(header);
	if (collapsed || open) return section; // stub body suppressed

	// Cause folds lead (the anomaly stays loud), then state rows attention-first.
	for (const fold of card.causeRows) section.appendChild(renderSidebarFold(fold, context));
	const rows = [...card.rows].sort(
		(a, b) => (SIDEBAR_STATE_WEIGHT[a.state] ?? 9) - (SIDEBAR_STATE_WEIGHT[b.state] ?? 9),
	);
	const foldedOrEmpty = card.causeRows.length === 0 && rows.length === 0;
	if (foldedOrEmpty) section.appendChild(el("p", "pt-[4px] pr-[10px] pb-[4px] pl-[20px] text-faint text-sm", "no sessions"));
	for (const row of rows) section.appendChild(renderSidebarRow(row, context));
	return section;
}

// A pinned-session handle (compact): glyph + name + narration + context crumb. A pinned
// session's home is the sidebar; click opens it transiently, drag homes it on the canvas.
function renderSidebarPinnedSession(row, context, attention) {
	const section = document.createElement("section");
	section.className = "mt-[6px]";
	section.dataset.sb = "context";
	section.dataset.sbPinned = "";
	section.dataset.sessionId = row.sessionId;
	const session = (Array.isArray(context?.sessions) ? context.sessions : []).find(
		(entry) => String(entry?.id ?? "") === row.sessionId,
	);
	const button = document.createElement("button");
	button.type = "button";
	// A pinned row is a compact single row: the base row utilities but full-width
	// (baseline .sb-pinned .sb-pinned-row { width: 100% }). Open reads as a fill.
	button.className = `${SB_ROW_CLASSES} !w-full${row.open ? " bg-muted text-foreground" : ""}`;
	button.dataset.sb = "row";
	button.dataset.sessionId = row.sessionId;
	button.dataset.nav = `session:${row.sessionId}`;
	const status = String(session?.status ?? "idle").toLowerCase();
	const tone = status === "failed" ? "bad" : status === "running" ? "ok" : "idle";
	const glyph = el("span", `gl ${tone} text-sm text-center`, ROW_GLYPH[status] ?? "○");
	const narration =
		typeof session?.narrationLine === "string" && session.narrationLine.trim()
			? session.narrationLine.trim()
			: (context?.name ? `in ${context.name}` : (session?.status ?? ""));
	const body = el("span", "min-w-0");
	body.replaceChildren(
		el("span", "block font-medium whitespace-nowrap overflow-hidden text-ellipsis", sessionTitleOf(session) || row.sessionId),
		el("span", "block font-mono text-xs text-faint whitespace-nowrap overflow-hidden text-ellipsis mt-[1px]", narration),
	);
	const tail = el("span", "text-faint text-xs [font-variant-numeric:tabular-nums] self-start mt-[3px]", "");
	button.replaceChildren(glyph, body, tail);
	button.title = `${sessionTitleOf(session) || row.sessionId}${context?.name ? ` — ${context.name}` : ""}`;
	configureNavDragSource(button, `session:${row.sessionId}`);
	button.addEventListener("click", () => {
		if (row.open) return focusPaneShowing({ level: "session", contextId: row.contextId, sessionId: row.sessionId });
		void enterSession(row.sessionId);
	});
	section.appendChild(button);
	return section;
}

// Focus the pane already showing a subject (a stub click).
function focusPaneShowing(subject) {
	const pane = findPaneBySubject(workspace, subject);
	if (pane) focusWorkspacePane(pane.id);
}

function renderSidebarFold(fold, context) {
	const button = document.createElement("button");
	button.type = "button";
	button.dataset.sb = "fold";
	button.className = [
		"flex items-center gap-[7px] w-[calc(100%-12px)] mx-[6px] py-[4px] pr-[6px] pl-[8px] min-h-[26px] rounded",
		"text-red-11 text-sm font-medium cursor-pointer text-left hover:bg-muted",
	].join(" ");
	button.dataset.nav = `context:${context.id}`;
	button.title = fold.reason ? `“${fold.reason}” — open ${context.name ?? context.id}` : `Open ${context.name ?? context.id}`;
	button.replaceChildren(
		el("span", "", `✕ ${fold.label} ×${fold.count}`),
		el("span", "ml-auto text-muted-foreground text-xs font-normal", "Retry all"),
	);
	button.addEventListener("click", () => {
		openTransientSubject({ level: "context", contextId: context.id });
	});
	return button;
}

// A session MENTION row inside a context handle. Click opens it transiently; a session
// that has its OWN canvas tile shows an ↗ marker (its content already renders there).
function renderSidebarRow(rowModel, context) {
	const session = (Array.isArray(context.sessions) ? context.sessions : []).find(
		(entry) => String(entry?.id ?? "") === rowModel.id,
	);
	const button = document.createElement("button");
	button.type = "button";
	button.className = SB_ROW_CLASSES;
	button.dataset.sb = "row";
	button.dataset.sessionId = rowModel.id;
	button.dataset.nav = `session:${rowModel.id}`;

	const glyph = el("span", `gl ${ROW_GLYPH_TONE[rowModel.state] ?? "idle"} text-sm text-center`, ROW_GLYPH[rowModel.state] ?? "○");

	const narration =
		typeof session?.narrationLine === "string" && session.narrationLine.trim() ? session.narrationLine.trim() : "";
	const subText = narration || (session?.branch ? session.branch : (session?.status ?? ""));
	const body = el("span", "min-w-0");
	body.replaceChildren(
		el("span", "block font-medium whitespace-nowrap overflow-hidden text-ellipsis", rowModel.title),
		el("span", "block font-mono text-xs text-faint whitespace-nowrap overflow-hidden text-ellipsis mt-[1px]", subText),
	);

	// A session with its own canvas tile: mark the mention with ↗ (renders there, not here).
	const subject = { level: "session", contextId: context.id, sessionId: rowModel.id };
	const homedTile = findPaneBySubject(workspace, subject);
	const hasTile = homedTile && homedTile.id !== homes.transientPaneId;
	const tail = hasTile
		? el("span", "flex-none text-faint text-sm", "↗")
		: el("span", "text-faint text-xs [font-variant-numeric:tabular-nums] self-start mt-[3px]", rowModel.age);

	button.replaceChildren(glyph, body, tail);
	button.title = subText ? `${rowModel.title} — ${subText}` : rowModel.title;
	configureNavDragSource(button, `session:${rowModel.id}`);
	// Current-subject marker: a session shown in the focused pane gets the accent edge.
	const focused = focusedSubject();
	if (focused.level === "session" && focused.sessionId === rowModel.id) {
		button.setAttribute("aria-current", "true");
	}
	button.addEventListener("click", () => {
		if (hasTile) return focusWorkspacePane(homedTile.id);
		void enterSession(rowModel.id);
	});
	return button;
}

// Patch ONE context group in place (heartbeats), mirroring repaintContextCard. The
// sidebar is always on screen (board, context, even multi-pane session views), so this
// runs before the board's own visibility early-returns.
function repaintSidebarContext(contextId) {
	if (!sidebarContextsEl) return;
	const contexts = Array.isArray(currentBoardState?.contexts) ? currentBoardState.contexts : [];
	const context = contexts.find((entry) => entry?.id === contextId);
	if (!context) return;
	const safeId = String(contextId).replace(/["\\]/g, "\\$&");
	const existing = sidebarContextsEl.querySelector(`[data-sb="context"][data-context-id="${safeId}"]`);
	if (!existing || typeof existing.replaceWith !== "function") return;
	const attention = classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
	existing.replaceWith(renderSidebarContext(context, attention));
}

// ------------------------------------------------------- element drags (ticket 025)
// Homes change ONLY on explicit drags. Drag a sidebar handle onto the CANVAS →
// moveHomeToCanvas (a non-transient tile; the handle leaves the sidebar). Drag a canvas
// tile (by its head) onto the SIDEBAR → park (the view closes, the handle returns). Drag
// a tile onto another tile → swapPanes (order is the layout). HTML5 DnD; payloads coexist
// by dnd type: x-tend-nav (subject) / x-tend-pane (tile).
const NAV_DND = "application/x-tend-nav";
const PANE_DND = "application/x-tend-pane";

function configureNavDragSource(el, nav) {
	el.draggable = true;
	el.addEventListener("dragstart", (event) => {
		if (!event.dataTransfer) return;
		event.dataTransfer.setData(NAV_DND, nav);
		event.dataTransfer.setData("text/plain", nav);
		event.dataTransfer.effectAllowed = "copy";
		el.dataset.dragging = "";
	});
	el.addEventListener("dragend", () => {
		delete el.dataset.dragging;
		clearCanvasDropHints();
	});
}

function clearCanvasDropHints() {
	if (wsEl) {
		delete wsEl.dataset.dropSplit;
		for (const pane of queryAll(wsEl, "[data-pane][data-drop-target]")) delete pane.dataset.dropTarget;
	}
	const sb = document.querySelector("#sidebar");
	if (sb) delete sb.dataset.parkActive;
}

function canvasDndKind(event) {
	const types = event.dataTransfer?.types;
	if (!types) return "";
	if (Array.from(types).includes(PANE_DND)) return "pane";
	if (Array.from(types).includes(NAV_DND)) return "nav";
	return "";
}

function configureCanvasDropTargets() {
	if (!wsEl) return;
	wsEl.addEventListener("dragover", (event) => {
		const kind = canvasDndKind(event);
		if (!kind) return;
		const pane = event.target?.closest?.("[data-pane]");
		event.preventDefault();
		event.dataTransfer.dropEffect = kind === "pane" ? "move" : "copy";
		clearCanvasDropHints();
		if (kind === "pane" && pane) pane.dataset.dropTarget = "";
		else if (kind === "nav") {
			if (pane) pane.dataset.dropTarget = "";
			else if (workspace.panes.length < 4) wsEl.dataset.dropSplit = "";
		}
	});
	wsEl.addEventListener("dragleave", (event) => {
		if (event.target === wsEl && !wsEl.contains(event.relatedTarget)) clearCanvasDropHints();
	});
	wsEl.addEventListener("drop", (event) => {
		const kind = canvasDndKind(event);
		if (!kind) return;
		event.preventDefault();
		clearCanvasDropHints();
		const pane = event.target?.closest?.("[data-pane]");
		if (kind === "pane") {
			// Tile onto tile: swap grid positions.
			const draggedId = event.dataTransfer.getData(PANE_DND);
			const targetId = pane?.dataset.paneId;
			if (!draggedId || !targetId || draggedId === targetId) return;
			const next = swapPanes(workspace, draggedId, targetId);
			if (next === workspace) return;
			workspace = next;
			// A drag promotes a transient tile (real interaction).
			if (homes.transientPaneId === draggedId) homes = promotePane(homes, workspace, draggedId);
			renderWorkspaceChrome();
			renderSidebar();
			return;
		}
		// A sidebar handle dropped on the canvas HOMES the element (non-transient). Drop
		// onto a specific tile replaces that tile's subject as a home.
		const nav = event.dataTransfer.getData(NAV_DND);
		const target = screenStateFromNav(nav);
		if (!elementKey(target)) return;
		if (pane && !findPaneBySubject(workspace, target)) {
			// Home it into THIS tile (replace its subject), non-transient.
			teardownPaneTerminals(pane.dataset.paneId);
			workspace = setPaneScreen(workspace, pane.dataset.paneId, target);
			homes = promotePane({ ...homes, transientPaneId: pane.dataset.paneId }, workspace, pane.dataset.paneId);
			workspace = focusPane(workspace, pane.dataset.paneId);
			renderWorkspaceChrome();
			renderSidebar();
			syncScreenHash();
			return;
		}
		moveSubjectHome(target);
	});
}
configureCanvasDropTargets();

// Tile heads carry their pane id: drag onto another tile swaps; drag onto the sidebar
// parks. The sidebar container is the park drop target (wired here, once).
function configurePaneDragSource(headEl, paneId) {
	if (!headEl || headEl.dataset.dragWired) return;
	headEl.dataset.dragWired = "1";
	headEl.draggable = true;
	headEl.addEventListener("dragstart", (event) => {
		if (!event.dataTransfer) return;
		event.dataTransfer.setData(PANE_DND, paneId);
		event.dataTransfer.effectAllowed = "move";
	});
	headEl.addEventListener("dragend", () => clearCanvasDropHints());
}

// The sidebar is a park drop target: drag a canvas tile onto it → parkPane.
(function wireSidebarParkTarget() {
	const sb = document.querySelector("#sidebar");
	if (!sb?.addEventListener) return;
	sb.addEventListener("dragover", (event) => {
		if (canvasDndKind(event) !== "pane") return;
		event.preventDefault();
		event.dataTransfer.dropEffect = "move";
		sb.dataset.parkActive = "";
	});
	sb.addEventListener("dragleave", (event) => {
		if (event.target === sb && !sb.contains(event.relatedTarget)) delete sb.dataset.parkActive;
	});
	sb.addEventListener("drop", (event) => {
		if (canvasDndKind(event) !== "pane") return;
		event.preventDefault();
		delete sb.dataset.parkActive;
		const paneId = event.dataTransfer.getData(PANE_DND);
		if (paneId) parkWorkspacePane(paneId);
	});
})();

// Cheap current-subject refresh: toggle the accent edge on the focused session's row
// without rebuilding the list. Called from renderWorkspaceChrome so every navigation
// keeps the sidebar marker honest.
function updateSidebarCurrent() {
	if (!sidebarContextsEl) return;
	const focused = focusedSubject();
	const currentId = focused.level === "session" ? String(focused.sessionId ?? "") : "";
	for (const row of queryAll(sidebarContextsEl, '[data-sb="row"]')) {
		if (row.dataset.sessionId === currentId) row.setAttribute("aria-current", "true");
		else row.removeAttribute("aria-current");
	}
}

// The rollup fires the same routing as the `n` key and the board headline chip.
sidebarNeedYouEl?.addEventListener("click", () => fireAttention("next"));

// A lineage gap: feed-source has already re-anchored + refetched from disk. Restart
// the native tail from the new cursor. Deferred (and coalesced) so the source's
// in-flight anchor()/drain() finish first and source.cursor() reflects the new
// lineage before we resubscribe.
function onFeedGap() {
	if (feedResubscribeTimer) return;
	feedResubscribeTimer = feedSetTimer(() => {
		feedResubscribeTimer = undefined;
		void resubscribeFeedTail();
	}, 50);
}

async function resubscribeFeedTail() {
	const source = feedSource;
	if (!source) return;
	if (typeof feedStopTail === "function") {
		try {
			feedStopTail();
		} catch {
			// best-effort teardown
		}
		feedStopTail = undefined;
	}
	try {
		const channel = createFeedChannel({
			mode: feedMode(),
			invoke: feedInvoke,
			subscribe: (eventName, handler) => window.__TAURI__?.event?.listen(eventName, handler),
			openStream: (url, onData) => {
				const es = new EventSource(url);
				es.addEventListener(JOURNAL_RECORDS_EVENT, (event) => onData(event.data));
				es.onmessage = (event) => onData(event.data);
				return () => es.close();
			},
			serve: window.__TEND_SERVE__,
		});
		if (channel.subscribeTail && feedSource === source) {
			feedStopTail = await channel.subscribeTail(source.cursor(), (payload) => source.deliver(payload));
		}
	} catch (error) {
		console.error(`Journal tail re-subscribe failed: ${String(error?.message ?? error)}`);
	}
}

// The one debounced quiet reload an event-class record triggers: re-fetch the whole
// board (the atomic JSON store owns structure). Mirrors pollBoardQuietly's overlay
// guard so it never fights the loader/error overlay, and — like the poll — updates
// state but skips the repaint while a session is focused.
async function quietReload() {
	if (boardOverlay && !boardOverlay.hidden && boardOverlay.dataset.overlayState !== "empty") return;
	const token = boardLoadToken;
	try {
		const response = await invokeTend("tend_board_get", boardRequest());
		if (token !== boardLoadToken) return;
		if (!response?.ok) return; // the safety net + transport reducer own failures
		applyBoardData(response.data);
	} catch {
		// Swallow: a transient failure is caught by the safety-net poll.
	}
}

// Fold a transport-state transition into the connection pill + re-probe schedule.
// The pill mirrors the reducer's state (Reconnecting / Offline) so the pill and the
// board overlay always agree; a reconnecting remote schedules its next activateProfile
// attempt on the backoff schedule the reducer computed.
function setTransportState(next) {
	const previous = transportState;
	transportState = next;
	if (next.status === "reconnecting") {
		setConnection("Reconnecting");
		scheduleReprobe();
	} else if (next.status === "offline") {
		setConnection("Offline");
	} else if (next.status === "connected" && previous.status !== "connected") {
		clearReprobe();
		// When recovery arrived via a quiet poll (the backend's one-shot retry rescued
		// a dropped master between re-probes), no loadBoard runs to repaint the pill —
		// restore Live here so the pill and the board agree. The probe/load paths set
		// the pill themselves right after, so this only matters for reconnecting.
		if (previous.status === "reconnecting") setConnection("Live");
	}
}

// Schedule the reconnecting remote's next connection probe via activateProfile,
// honoring the reducer's backoff (5s → 15s → 60s). Replaces any pending re-probe so
// the delay always reflects the latest failure count; the `.unref()` guard keeps
// the headless bootstrap test's event loop from being pinned open.
function scheduleReprobe() {
	clearReprobe();
	const at = nextProbeAllowedAt(transportState);
	if (at === null) return;
	const delay = Math.max(0, at - Date.now());
	reprobeTimer = setTimeout(() => {
		reprobeTimer = undefined;
		// Only re-probe if we're still reconnecting on a remote profile (a manual
		// switch or a recovery in the meantime cancels the need).
		if (transportState.status === "reconnecting" && isRemoteProfile(activeProfile)) {
			void activateProfile();
		}
	}, delay);
	if (reprobeTimer && typeof reprobeTimer.unref === "function") reprobeTimer.unref();
}

function clearReprobe() {
	if (reprobeTimer) {
		clearTimeout(reprobeTimer);
		reprobeTimer = undefined;
	}
}

// Background pass: for each session whose current name is still a creature
// placeholder AND that now has naming context (a non-empty lastPrompt), ask the
// local model for a better name and persist it via tend_session_rename. Runs
// at most once per session id, skips the focused session (so we never disrupt
// active work), and is entirely best-effort — any failure is logged and ignored.
// Remote sessions are owned by the devbox CLI, so the local rename is skipped.
async function upgradeSessionNames(state) {
	if (isRemoteProfile(activeProfile)) return;
	// Skip any session currently open in a tile (never disrupt active work).
	const openSessionIds = new Set(
		workspace.panes.map((p) => p.screenState?.sessionId).filter(Boolean),
	);
	const focusedId = focusedSubject().sessionId;
	const contexts = Array.isArray(state?.contexts) ? state.contexts : [];
	const candidates = contexts
		.flatMap((context) => (Array.isArray(context.sessions) ? context.sessions : []))
		.filter((session) => {
			if (!session?.id || session.id === focusedId || openSessionIds.has(session.id)) return false;
			if (upgradedSessionNames.has(session.id)) return false;
			if (!isCreatureName(session.name)) return false;
			return Boolean(sessionNameContext(session));
		});
	for (const session of candidates) {
		upgradedSessionNames.add(session.id);
		await upgradeOneSessionName(session);
	}
}

// The naming context carried on a persisted session record. lastPrompt is set
// when a session is detached with a prompt (see tend_session.rs), so it is the
// signal that a placeholder-named session now has something worth naming after.
function sessionNameContext(session) {
	const prompt =
		typeof session?.lastPrompt === "string" && session.lastPrompt.trim()
			? session.lastPrompt.trim()
			: typeof session?.prompt === "string" && session.prompt.trim()
				? session.prompt.trim()
				: "";
	const branch =
		typeof session?.branch === "string" && session.branch.trim() ? session.branch.trim() : "";
	if (!prompt) return undefined;
	const context = { prompt };
	if (branch) context.branch = branch;
	return context;
}

async function upgradeOneSessionName(session) {
	const context = sessionNameContext(session);
	if (!context) return;
	try {
		const suggestRequest = { context };
		const suggested = await invokeTend("tend_session_suggest_name", suggestRequest);
		if (!suggested.ok) {
			console.error(`Name upgrade suggestion failed: ${suggested.code}: ${suggested.message}`);
			return;
		}
		const name = String(suggested.data?.name ?? "").trim();
		if (!name || isCreatureName(name)) return;
		const renameRequest = { sessionId: session.id, name };
		const renamed = await invokeTend("tend_session_rename", renameRequest);
		if (!renamed.ok) {
			console.error(`Name upgrade rename failed: ${renamed.code}: ${renamed.message}`);
		}
		// The new name lands on the record; the next loadBoard renders it. We do
		// not force a re-render here to avoid disrupting the user mid-interaction.
	} catch (error) {
		console.error(`Name upgrade failed: ${String(error?.message ?? error)}`);
	}
}

// Render a fresh board snapshot into the uniform pane canvas (ticket 025). Stores the
// state, normalizes homes + reconciles every pane against the fresh board (a vanished
// subject falls back per pane), then repaints the workspace chrome + the sidebar. There
// is no primary privilege and no spatial surface — the panes ARE the board.
function renderBoard(state) {
	currentBoardState = state;
	const attention = classifyAttention({ board: state, records: recentJournalRecords, now: Date.now() });
	// Prune homes for dead entities + clear a dangling transient marker.
	homes = normalizeHomes(homes, state.contexts, workspace);
	// Reconcile each pane's subject against the fresh board, independently.
	reconcileAllPanes(state);
	renderWorkspaceChrome();
	renderSidebar(attention);
}

// Reconcile EVERY pane's subject against a fresh board so a dismissed/moved subject
// falls back per pane (screen-model reconcile; empty subjects are left alone). A focused
// pane whose subject changed re-syncs the hash.
function reconcileAllPanes(state) {
	let changed = false;
	for (const pane of workspace.panes) {
		const next = reconcile(pane.screenState, state);
		if (next !== pane.screenState) {
			workspace = setPaneScreen(workspace, pane.id, next);
			changed = true;
		}
	}
	if (changed) syncScreenHash();
}


// ---------------------------------------------------------------- pane rendering
// Paint the whole #workspace from the pane model: the data-n layout key, the focused
// underline (n≥2), and — for EVERY pane — its own head (crumb + pin + expand + close)
// and its own fully-live body (composer / context overview / live session terminal).
// Called on every workspace mutation (add/close/focus/swap) and on every feed batch.
// DOM nodes are keyed by pane id and reused so live xterms are never churned; only a
// real order change re-appends.
function queryAll(root, selector) {
	const found = root?.querySelectorAll?.(selector);
	if (!found || typeof found[Symbol.iterator] !== "function") return [];
	return Array.from(found);
}

function renderWorkspaceChrome() {
	if (!wsEl) return;
	updateSidebarCurrent();
	const n = workspace.panes.length;
	wsEl.dataset.n = String(n);
	wsEl.dataset.layout = layoutFor(n);

	// Reconcile a .pane DOM node per pane id, reusing existing nodes so live terminals
	// survive a repaint. Build a shell (from the template) for any new pane.
	const existing = new Map(queryAll(wsEl, ":scope > [data-pane]").map((el) => [el.dataset.paneId, el]));
	const keep = new Set();
	for (const pane of workspace.panes) {
		keep.add(pane.id);
		let el = existing.get(pane.id);
		if (!el) {
			el = buildPane(pane.id);
			wsEl.appendChild(el);
		}
		renderPane(el, pane);
	}
	// Tear down panes that closed — dispose their terminals first (single teardown path).
	for (const [id, el] of existing) {
		if (keep.has(id)) continue;
		teardownPaneTerminals(id);
		el.remove();
	}

	// DOM order === pane order (grid cells follow DOM order). appendChild MOVES nodes
	// (detach/reattach churns a live xterm), so only re-append when the order actually
	// changed — the same guard the multiplexer used for the primary's live terminal.
	const want = workspace.panes.map((p) => p.id);
	const have = queryAll(wsEl, ":scope > [data-pane]").map((el) => el.dataset.paneId);
	if (want.join("|") !== have.join("|")) {
		const byId = new Map(queryAll(wsEl, ":scope > [data-pane]").map((el) => [el.dataset.paneId, el]));
		for (const id of want) {
			const el = byId.get(id);
			if (el) wsEl.appendChild(el);
		}
	}

	applyExpandState();
	persistWorkspace();
}

// Mint a bare pane shell (head + empty body) from the template, wired for focus, drag,
// pin, expand, and close. The body is filled per-subject by renderPane.
function buildPane(id) {
	const frag = paneShellTemplate?.content?.firstElementChild?.cloneNode(true);
	const section = frag ?? document.createElement("section");
	if (!frag) {
		section.dataset.pane = "";
		section.className = PANE_CLASSES;
	}
	section.dataset.paneId = id;
	section.addEventListener("pointerdown", () => focusWorkspacePane(id));
	const head = section.querySelector?.(":scope > [data-pane-head]");
	configurePaneDragSource(head, id);
	const pin = head?.querySelector?.('[data-ph="pin"]');
	pin?.addEventListener("click", (event) => {
		event.stopPropagation();
		focusWorkspacePane(id);
		homes = promotePane(homes, workspace, id);
		renderWorkspaceChrome();
		renderSidebar();
	});
	const expand = head?.querySelector?.('[data-ph="expand"]');
	expand?.addEventListener("click", (event) => {
		event.stopPropagation();
		focusWorkspacePane(id);
		toggleExpandFocusedPane();
	});
	const close = head?.querySelector?.('[data-ph="close"]');
	close?.addEventListener("click", (event) => {
		event.stopPropagation();
		parkWorkspacePane(id);
	});
	return section;
}

// Paint one pane: focus class, transient marker, crumb, and its subject body. Bodies are
// keyed by a subject signature so a live terminal is only rebuilt on a real subject swap.
function renderPane(el, pane) {
	const isFocused = workspace.focusedId === pane.id;
	const isTransient = homes.transientPaneId === pane.id && Boolean(elementKey(pane.screenState));
	if (isTransient) el.dataset.transient = "";
	else delete el.dataset.transient;
	const head = el.querySelector(":scope > [data-pane-head]");
	// Head state layers (were `.pane.focused/.transient/:has(.session-panel) > .pane-head`
	// CSS): the transient dashed edge wins over the session solid hairline (later source
	// order pre-migration), and the focused underline draws only when ≥2 panes contest it.
	if (head) {
		const isSession = pane.screenState?.level === "session" && Boolean(pane.screenState.sessionId);
		const edge = isTransient ? PANE_HEAD_TRANSIENT : isSession ? PANE_HEAD_SESSION : "";
		const color = isFocused ? PANE_HEAD_FOCUSED_COLOR : "text-faint";
		const focusUnderline = isFocused && workspace.panes.length >= 2 ? PANE_HEAD_FOCUSED_UNDERLINE : "";
		head.className = `${PANE_HEAD_BASE} ${color} ${edge} ${focusUnderline}`
			.replace(/\s+/g, " ")
			.trim();
	}
	const pin = head?.querySelector?.('[data-ph="pin"]');
	if (pin) pin.hidden = !isTransient;
	// Expand is a no-op at one tile (was `#workspace[data-n="1"] … [data-ph="expand"]
	// { display: none }`). A base-layer display:none can't beat the head button's own
	// inline-flex utility, so gate it with the `hidden` attribute instead.
	const expand = head?.querySelector?.('[data-ph="expand"]');
	if (expand) expand.hidden = workspace.panes.length < 2;
	const crumbEl = head?.querySelector?.("[data-pc]");
	if (crumbEl) renderPaneCrumb(crumbEl, pane.screenState);

	const body = el.querySelector(":scope > [data-pane-body]");
	if (!body) return;
	const sig = subjectSignature(pane.screenState);
	if (el.dataset.subjectSig === sig) {
		// Same subject — patch the live body in place (session header, context repaint).
		refreshPaneBody(el, pane);
		return;
	}
	// Subject changed: tear down the old terminal (if any) and rebuild the body.
	teardownPaneTerminals(pane.id);
	el.dataset.subjectSig = sig;
	buildPaneBody(el, body, pane);
}

// A stable signature for a pane's subject so a body is only rebuilt on a real change.
function subjectSignature(state) {
	if (state?.level === "session" && state.sessionId) return `session:${state.sessionId}`;
	if (state?.level === "context" && state.contextId) return `context:${state.contextId}`;
	return "empty";
}

// Build a pane's body for its subject level: empty → composer, context → the full
// interactive context overview, session → this pane's OWN live terminal.
function buildPaneBody(el, body, pane) {
	const state = pane.screenState;
	if (state?.level === "session" && state.sessionId) {
		const node = paneSessionTemplate.content.firstElementChild.cloneNode(true);
		body.replaceChildren(node);
		mountSessionPane(pane.id, node, state);
		return;
	}
	if (state?.level === "context" && state.contextId) {
		const tile = paneContextTemplate.content.firstElementChild.cloneNode(true);
		body.replaceChildren(tile);
		const screen = tile.querySelector("[data-scr-context]");
		renderContextScreen(screen, state.contextId, pane.id);
		const context = contextById(state.contextId);
		// The new-session CTA footer is persistent (survives the per-poll .scr-context
		// repaint), so wire it ONCE here on the .ctx-tile, not inside renderContextScreen.
		configureNewSession(tile, context);
		reflectConnectionInComposers();
		// A session dragged from another context can be dropped onto this tile to move it.
		configureSessionDropTarget(tile, context);
		return;
	}
	// Empty (composer).
	const node = composerTemplate.content.firstElementChild.cloneNode(true);
	body.replaceChildren(node);
	const composerNew = node.querySelector('[data-composer="new"]');
	if (composerNew) {
		composerNew.className = BTN_PRIMARY;
		composerNew.addEventListener("click", () => openContextModal());
	}
}

// Patch a pane's live body from a fresh board without rebuilding it (same subject). A
// session pane repaints its slim header; a context pane repaints its overview.
function refreshPaneBody(el, pane) {
	const state = pane.screenState;
	const body = el.querySelector(":scope > [data-pane-body]");
	if (state?.level === "session" && state.sessionId) {
		const node = body?.querySelector?.(".session-panel");
		if (node) renderSessionScreen(pane.id, node, state);
		return;
	}
	if (state?.level === "context" && state.contextId) {
		const node = body?.querySelector?.("[data-scr-context]");
		if (node) renderContextScreen(node, state.contextId, pane.id);
	}
}

// The per-pane breadcrumb — ANCESTORS ONLY. The current level's name already
// lives in the in-body screen header (context title / session crumb), so
// including it here rendered the same name twice per tile. Every shown segment
// is an ancestor this pane can jump to. textContent only.
function renderPaneCrumb(el, state) {
	const segments = crumbs(state, currentBoardState).slice(0, -1);
	const paneId = el.closest?.("[data-pane]")?.dataset?.paneId;
	const nodes = [];
	segments.forEach((segment, index) => {
		if (index > 0) {
			const sep = document.createElement("span");
			sep.className = PC_SEP;
			sep.textContent = "▸";
			nodes.push(sep);
		}
		const seg = document.createElement("span");
		seg.className = PC_SEG;
		seg.textContent = segment.label;
		seg.title = segment.label;
		if (paneId) {
			seg.addEventListener("click", (event) => {
				event.stopPropagation();
				jumpPaneTo(paneId, segment);
			});
		}
		nodes.push(seg);
	});
	el.replaceChildren(...nodes);
}

// Jump a pane to a crumb segment (Board→empty or Context). Navigating a session pane
// back to its context detaches that pane's terminal (handled by the subject-swap
// teardown in renderPane).
function jumpPaneTo(paneId, segment) {
	focusWorkspacePane(paneId);
	let target;
	if (segment.level === "board") target = { level: "empty" };
	else if (segment.level === "context" && segment.id) target = { level: "context", contextId: segment.id };
	if (!target) return;
	workspace = setPaneScreen(workspace, paneId, target);
	if (homes.transientPaneId === paneId) homes = promotePane(homes, workspace, paneId);
	renderWorkspaceChrome();
	renderSidebar();
	syncScreenHash();
}

// Focus a pane by id (pane click). Moves the underline + tracks the focused pane in the
// hash. Read-only take-focus — no navigation side effects.
function focusWorkspacePane(id) {
	const next = focusPane(workspace, id);
	if (next === workspace) return;
	workspace = next;
	renderWorkspaceChrome();
	syncScreenHash();
}

// Open a subject as a TRANSIENT view + focus it (click a sidebar handle / mention /
// attention fire / deep link). Homes are untouched except the transient marker; the
// slot is reused (preview-tab model). A session subject cold-mounts its terminal.
function openTransientSubject(subject) {
	if (!subject || !elementKey(subject)) return;
	const opened = openTransient(homes, workspace, subject);
	homes = opened.homes;
	workspace = opened.ws;
	renderWorkspaceChrome();
	renderSidebar();
	syncScreenHash();
}

// The sidebar→canvas drag: home a subject on the canvas as a NON-transient tile.
function moveSubjectHome(subject) {
	if (!subject || !elementKey(subject)) return;
	const moved = moveHomeToCanvas(homes, workspace, subject);
	homes = moved.homes;
	workspace = moved.ws;
	renderWorkspaceChrome();
	renderSidebar();
	syncScreenHash();
}

// Expand-to-focus: one pane fills the canvas (an arrangement change, not a mode). Pure
// VIEW state; any pane-count change clears it so a new tile is never born invisible.
function toggleExpandFocusedPane() {
	if (workspace.panes.length < 2) return;
	expandedPaneId = expandedPaneId === workspace.focusedId ? null : workspace.focusedId;
	expandedPaneCount = workspace.panes.length;
	renderWorkspaceChrome();
}

function applyExpandState() {
	if (!wsEl) return;
	if (expandedPaneId) {
		const stillThere = workspace.panes.some((pane) => pane.id === expandedPaneId);
		if (!stillThere || workspace.panes.length !== expandedPaneCount) expandedPaneId = null;
	}
	if (expandedPaneId) wsEl.dataset.expanded = "1";
	else delete wsEl.dataset.expanded;
	for (const paneEl of queryAll(wsEl, ":scope > [data-pane]")) {
		const isExpanded = paneEl.dataset.paneId === expandedPaneId;
		if (isExpanded) paneEl.dataset.paneExpanded = "";
		else delete paneEl.dataset.paneExpanded;
		// The pane carries a `flex` display utility (winning layer), so a base-layer
		// `display:none` can't hide siblings in expand-view. Drive display inline: hide
		// non-expanded tiles when a tile is expanded; clear back to the utility otherwise.
		if (!expandedPaneId) paneEl.style.removeProperty("display");
		else paneEl.style.display = isExpanded ? "flex" : "none";
	}
}

// ✕ / drag-to-sidebar / ⌘W: park a pane per the elements model. A transient view just
// closes; a homed element goes home to the sidebar (session → pinned; context → derived).
// The last pane swaps to the empty/composer subject (never zero panes). Disposes the
// pane's terminal first (the subject is leaving).
function parkWorkspacePane(id) {
	const pane = workspace.panes.find((p) => p.id === id);
	if (!pane) return;
	teardownPaneTerminals(id);
	const parked = parkPane(homes, workspace, id);
	homes = parked.homes;
	workspace = parked.ws;
	renderWorkspaceChrome();
	renderSidebar();
	syncScreenHash();
}

// Parse a data-nav id ("context:<id>" | "session:<id>") into a subject, resolving a
// session's owning context off the live board so the crumb is complete. "board"/garbage
// → the empty subject (carries no element).
function screenStateFromNav(nav) {
	if (!nav || nav === "board") return { level: "empty" };
	const [kind, rest] = String(nav).split(/:(.+)/);
	if (kind === "context" && rest) return { level: "context", contextId: rest };
	if (kind === "session" && rest) {
		const contextId = ownerContextId(currentBoardState, rest);
		return contextId ? { level: "session", contextId, sessionId: rest } : { level: "empty" };
	}
	return { level: "empty" };
}

// ⧉ / ⌘click: home a subject on the canvas as its OWN tile (a deliberate second view).
// Already visible → focus it; else moveHomeToCanvas.
function openInSplitPane(target) {
	if (!target || !elementKey(target)) return;
	const existing = findPaneBySubject(workspace, target);
	if (existing) {
		focusWorkspacePane(existing.id);
		return;
	}
	moveSubjectHome(target);
}

// A ⧉ split button for a card/row nav target (hover-revealed). Click homes it on the canvas.
function splitButton(nav) {
	const btn = document.createElement("button");
	btn.type = "button";
	// Keep the shared `.split` class (base geometry + the session-head hover reveal). The
	// context row/slab-member reveal migrated to group-hover: the row is `group/row`, the
	// slab member `group/slrow`, so the ⧉ fades in when either parent is hovered.
	btn.className = "split group-hover/row:opacity-100 group-hover/slrow:opacity-100";
	btn.dataset.split = nav;
	btn.title = "Open in its own canvas tile";
	btn.setAttribute("aria-label", "Open in its own canvas tile");
	btn.textContent = "⧉";
	btn.addEventListener("click", (event) => {
		event.stopPropagation();
		openInSplitPane(screenStateFromNav(nav));
	});
	return btn;
}

// Mirror the FOCUSED pane's screen-model into the location hash so a reload deep-links
// back to it (parseScreenHash seeds it on boot). Slice 7: the hash tracks the FOCUSED
// pane — which may be a read-only secondary — not the primary's `screenState`. Guard
// against redundant sets: writing an identical hash would push a needless history entry
// and, for the empty board hash, thrash "#" onto the URL.
function syncScreenHash() {
	const loc = window.location;
	if (!loc) return;
	const next = formatScreenHash(focusedPane(workspace).screenState);
	const current = loc.hash ?? "";
	if (next === current) return;
	// The board state serializes to "" — only clear the hash if one is actually set,
	// so we don't rewrite "" → "" (which some engines normalize to a stray "#").
	if (next === "" && current === "") return;
	loc.hash = next;
}

// Paint a session TILE's slim header (title, meta, breadcrumb, error banner) from the
// live board snapshot. Scoped to the tile's own .session-panel node — no singletons.
function renderSessionScreen(paneId, node, state) {
	if (state?.level !== "session") return;
	const context = contextById(state.contextId);
	const sessions = Array.isArray(context?.sessions) ? context.sessions : [];
	const session = sessions.find((entry) => String(entry?.id ?? "") === String(state.sessionId));

	renderSessionCrumb(paneId, node.querySelector('[data-ss="crumb"]'), crumbs(state, currentBoardState));

	const titleEl = node.querySelector('[data-ss="title"]');
	if (titleEl) {
		titleEl.textContent = sessionTitleOf(session) || state.sessionId;
		titleEl.title = titleEl.textContent;
	}
	const metaEl = node.querySelector('[data-ss="meta"]');
	if (metaEl) metaEl.textContent = sessionMetaText(session, context);

	const errorEl = node.querySelector('[data-ss="error"]');
	if (errorEl) {
		const failed = String(session?.status ?? "").toLowerCase() === "failed";
		const message = failed ? sanitizeErrorLine(session?.lastError ?? session?.error) : "";
		if (message) {
			errorEl.textContent = `✕ ${message}`;
			errorEl.hidden = false;
		} else {
			errorEl.textContent = "";
			errorEl.hidden = true;
		}
	}
}

// (currentSessionRecord retired with the morph flyers in 024 slice 7 — its only
// job was labeling the descent flight.)

// The session title as the board record names it, with the legacy `.title` fallback.
function sessionTitleOf(session) {
	if (!session) return "";
	if (typeof session.name === "string" && session.name) return session.name;
	if (typeof session.title === "string" && session.title) return session.title;
	return "";
}

// The one-line meta strip: workspace/branch · last-activity age · context. Only the
// facts the board snapshot actually carries are shown, joined by middots.
function sessionMetaText(session, context) {
	const parts = [];
	const branch = typeof session?.branch === "string" ? session.branch : "";
	if (branch) parts.push(branch);
	const workspace = typeof session?.workspace === "string" ? session.workspace : "";
	if (workspace) parts.push(workspace);
	const age = sessionAgeText(session);
	if (age) parts.push(age);
	const contextName = typeof context?.name === "string" ? context.name : "";
	if (contextName) parts.push(contextName);
	return parts.join(" · ");
}

// A compact "Nm ago" / "Nh ago" age from the session's last-activity timestamp, or ""
// when the board snapshot has no timestamp to age from.
function sessionAgeText(session) {
	const at = session?.lastActivityAt ?? session?.updatedAt ?? session?.closedAt;
	const ms = at ? Date.parse(at) : NaN;
	if (!Number.isFinite(ms)) return "";
	const secs = Math.max(0, Math.round((Date.now() - ms) / 1000));
	if (secs < 60) return `${secs}s ago`;
	const mins = Math.round(secs / 60);
	if (mins < 60) return `${mins}m ago`;
	const hours = Math.round(mins / 60);
	if (hours < 24) return `${hours}h ago`;
	return `${Math.round(hours / 24)}d ago`;
}

// Flatten a backend error to a single, safe line for the banner: collapse whitespace,
// drop control chars, and cap the length so a stack trace can't blow out the header.
function sanitizeErrorLine(value) {
	if (typeof value !== "string") return "";
	const line = value.replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim();
	if (!line) return "";
	return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

// Paint the breadcrumb from the crumbs() trail. Board + context segments jump the
// screen to that level; the current (last) segment is inert text. Segments are joined
// by a faint ▸ separator (textContent-only — no markup from record names).
function renderSessionCrumb(paneId, crumbEl, trail) {
	if (!crumbEl) return;
	crumbEl.replaceChildren();
	// Was `.crumb .sep` (faint fixed ▸) / `.crumb .seg` (elided clickable ancestor) /
	// `.seg.here` (inert current). Session breadcrumb only — migrated to utilities (ticket 026).
	const SEG = "max-w-[200px] whitespace-nowrap overflow-hidden text-ellipsis border-none bg-transparent text-muted-foreground font-[inherit] p-0 cursor-pointer hover:text-foreground";
	const SEG_HERE = "max-w-[200px] whitespace-nowrap overflow-hidden text-ellipsis text-foreground font-medium cursor-default";
	trail.forEach((crumb, index) => {
		if (index > 0) {
			const sep = document.createElement("span");
			sep.className = "flex-none opacity-50";
			sep.textContent = "▸";
			crumbEl.appendChild(sep);
		}
		const isLast = index === trail.length - 1;
		if (isLast) {
			const here = document.createElement("span");
			here.className = SEG_HERE;
			here.textContent = crumb.label;
			crumbEl.appendChild(here);
			return;
		}
		const seg = document.createElement("button");
		seg.type = "button";
		seg.className = SEG;
		seg.textContent = crumb.label;
		seg.addEventListener("click", () => jumpPaneTo(paneId, { level: crumb.level, id: crumb.id }));
		crumbEl.appendChild(seg);
	});
}

// Look up the live context record by id off currentBoardState — the source both the
// context model and the row builders (which need the live session for narration / drag /
// kill) read from.
function contextById(contextId) {
	const contexts = Array.isArray(currentBoardState?.contexts) ? currentBoardState.contexts : [];
	return contexts.find((entry) => String(entry?.id ?? "") === String(contextId));
}

// Paint the Context screen for one context id from the pure contextScreen() model. Called
// on descend, on every board repaint while the context is open, and on the reconcile
// path. Rebuilds #context-screen wholesale (dense, cheap) — a scr-head, the cause
// slab(s), the hairline state groups, and the machinery cards with live actions. If the
// context has vanished (razed), reconcile has already fallen us to the board; guard it.
// Paint a context overview into a tile's own .scr-context node (ticket 025). Rebuilds it
// wholesale (dense, cheap): a scr-head, the cause slab(s), the hairline state groups, and
// the machinery cards with live actions. Row/mention interactions open sessions
// transiently. If the context has vanished, reconcile already fell the pane back; guard it.
function renderContextScreen(target, contextId, paneId) {
	if (!target) return;
	const context = contextById(contextId);
	if (!context) return;
	const attention = classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
	const model = contextScreen({ context, attention });

	const children = [renderScreenHead(model, paneId)];
	// The two-column overview: attention (1.5fr) beside machinery (1fr), stacking to one
	// column under 760px. Was `.ctx-body`.
	const body = document.createElement("div");
	body.className =
		"grid grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-[18px] pt-[14px] px-[22px] items-start max-[760px]:grid-cols-1";

	// A column (was `.col-att`/`.col-side`): a vertical flex stack.
	const COL_CLASSES = "flex flex-col gap-[14px] min-w-0";
	// The quiet fallback line (was `.side-quiet`).
	const QUIET_CLASSES = "text-sm text-faint py-1 px-[2px]";
	const attention_col = document.createElement("div");
	attention_col.className = COL_CLASSES;
	for (const slab of model.slabs) attention_col.appendChild(renderSlab(slab, context));
	for (const group of model.groups) attention_col.appendChild(renderStateGroup(group, context));
	if (!model.slabs.length && !model.groups.length) {
		const quiet = document.createElement("div");
		quiet.className = QUIET_CLASSES;
		quiet.textContent = "Nothing needs attention on this context.";
		attention_col.appendChild(quiet);
	}
	body.appendChild(attention_col);

	const side = document.createElement("div");
	side.className = COL_CLASSES;
	side.appendChild(renderMachinerySection(context));
	body.appendChild(side);

	children.push(body);
	target.replaceChildren(...children);
}

// The screen header: a back ‹ button (rise the tile to the board/composer), the context
// name, "N sessions" meta, and the state chips.
function renderScreenHead(model, paneId) {
	// The CONTEXT header (was `.scr-head` built in JS): a tall flex-column strip, gutter
	// inset, 60px top clearance, hairline bottom. The SESSION template keeps the `.scr-head`
	// class (its `.scr-session-head` override needs the base rule), so those CSS rules stay;
	// only the context header moves to utilities here.
	const head = document.createElement("div");
	head.className = "flex flex-col gap-2 mx-[22px] pt-[60px] px-[2px] pb-3 border-b border-border";

	// The header's single row (was `.sh-main`): back + title + chips + meta.
	const main = document.createElement("div");
	main.className = "flex items-center gap-[10px] min-w-0";

	// The back ‹ button (was `.back` in the context header): a 26px soft-fill square.
	const back = document.createElement("button");
	back.type = "button";
	back.className =
		"flex-none w-[26px] h-[26px] rounded border border-border-strong bg-muted text-muted-foreground text-lg leading-none cursor-pointer hover:bg-slate-4 hover:border-slate-8 hover:text-foreground";
	back.textContent = "‹";
	back.title = "Back to the composer (Esc)";
	back.setAttribute("aria-label", "Back to the composer");
	back.addEventListener("click", () => jumpPaneTo(paneId, { level: "empty" }));
	main.appendChild(back);

	// The context title (was `.sh-title` in the context header): the tile's heading.
	const title = document.createElement("span");
	title.className = "text-lg font-semibold [letter-spacing:-0.01em] min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";
	title.textContent = model.name;
	main.appendChild(title);

	for (const chip of contextChips(model.chips)) main.appendChild(chip);

	// The "N sessions" meta (was `.sh-meta` in the context header): pushed to the right.
	const meta = document.createElement("span");
	meta.className = "ml-auto text-sm text-faint flex-none";
	meta.textContent = `${model.sessionCount} session${model.sessionCount === 1 ? "" : "s"}`;
	main.appendChild(meta);

	head.appendChild(main);
	return head;
}

// One cause slab: the deliberately-ONE bordered object on the screen (its edge bar is
// the only red container mark). slab-head carries the fold glyph + label ×N, the oldest
// age, and the bulk Retry all / Dismiss all actions; slab-reason quotes the shared cause
// (mono); each member is an sl-row with hover Retry / Dismiss + row-click enter.
function renderSlab(slab, context) {
	// The cause fold: the ONE bordered object on the screen (was `.slab`). Red lives in the
	// headline + glyphs, never in a container fill.
	const slabEl = document.createElement("div");
	slabEl.className = "border border-border rounded-md bg-card overflow-hidden pb-1";

	// The slab head (was `.slab-head`): glyph + red label + oldest age + bulk actions.
	const headEl = document.createElement("div");
	headEl.className = "flex items-center gap-[9px] py-2 px-3 flex-wrap border-b border-border";
	const glyph = document.createElement("span");
	glyph.className = `gl bad ${GL_CLASSES}`;
	glyph.textContent = "✕";
	headEl.appendChild(glyph);
	// The fold headline (was `.slab-head b`): red, base size, semibold.
	const label = document.createElement("b");
	label.className = "text-red-11 text-base font-semibold";
	label.textContent = `${slab.label} ×${slab.count}`;
	headEl.appendChild(label);
	const age = document.createElement("span");
	age.className = AGE_CLASSES;
	age.textContent = slab.age ? `oldest ${slab.age}` : "";
	headEl.appendChild(age);

	// The bulk actions cluster (was `.slab-head .actions`): pushed right.
	const actions = document.createElement("span");
	actions.className = "ml-auto inline-flex gap-[7px]";
	// The slab-head buttons override the BTN base to 28px / xs (was `.slab-head .btn`).
	// py-0 restores the explicit `padding:0 10px` the old rule set (the BTN helper only sets
	// horizontal padding, so a button's 1px UA vertical padding would otherwise leak).
	const SLAB_BTN = "h-[28px] py-0 !px-[10px] text-xs";
	const retryAll = document.createElement("button");
	retryAll.type = "button";
	retryAll.className = `${BTN} ${SLAB_BTN}`;
	retryAll.textContent = `Retry all ${slab.count}`;
	retryAll.title = `Retry ${slab.count} failed session${slab.count === 1 ? "" : "s"}`;
	retryAll.addEventListener("click", (event) => {
		event.stopPropagation();
		void retryCauseGroup(slab.sessionIds);
	});
	const dismissAll = document.createElement("button");
	dismissAll.type = "button";
	dismissAll.className = `${BTN_DANGER} ${SLAB_BTN}`;
	dismissAll.textContent = "Dismiss all";
	dismissAll.title = `Dismiss ${slab.count} session${slab.count === 1 ? "" : "s"}`;
	dismissAll.addEventListener("click", (event) => {
		event.stopPropagation();
		void dismissCauseGroup(slab, context);
	});
	actions.append(retryAll, dismissAll);
	headEl.appendChild(actions);
	slabEl.appendChild(headEl);

	if (slab.reason) {
		// The quoted cause (was `.slab-reason`): mono, truncating, hairline-ruled.
		const reason = document.createElement("div");
		reason.className =
			"pt-[7px] px-3 pb-[6px] font-mono text-xs text-muted-foreground border-b border-border whitespace-nowrap overflow-hidden text-ellipsis";
		reason.textContent = `“${slab.reason}”`;
		reason.title = slab.reason;
		slabEl.appendChild(reason);
	}

	for (const member of slab.members) slabEl.appendChild(renderSlabMember(member, context));
	return slabEl;
}

// One slab member row: ✕ glyph, title, hover Retry / Dismiss actions, age. The row
// background enters the session (revive-and-enter, the locked Retry semantics); the
// inner buttons stopPropagation. The live session record (found by id) powers Dismiss's
// archive-vs-stop wording.
function renderSlabMember(member, context) {
	const session =
		(Array.isArray(context.sessions) ? context.sessions : []).find((entry) => String(entry?.id ?? "") === member.id) ??
		{ id: member.id, title: member.title, status: "failed" };

	const row = document.createElement("div");
	row.className = SL_ROW_CLASSES;
	row.dataset.slrow = "";
	row.dataset.sessionId = member.id;
	row.dataset.nav = `session:${member.id}`;
	// Slice 7: ⌘/Ctrl-click opens this session in a new pane; a plain click enters it.
	row.addEventListener("click", (event) => {
		if (event.metaKey || event.ctrlKey) {
			event.preventDefault();
			openInSplitPane(screenStateFromNav(`session:${member.id}`));
			return;
		}
		enterSession(member.id);
	});

	const glyph = document.createElement("span");
	glyph.className = `gl bad ${GL_CLASSES}`;
	glyph.textContent = "✕";

	// The member title (was `.sl-row .rt`): medium, truncating.
	const title = document.createElement("span");
	title.className = "font-medium min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";
	title.textContent = member.title;
	title.title = member.title;

	// The hover actions (was `.sl-row .acts`): fade in on row hover/focus-within.
	const acts = document.createElement("span");
	acts.className =
		"ml-auto inline-flex gap-[6px] opacity-0 transition-opacity duration-[120ms] ease-[cubic-bezier(0.22,0.61,0.36,1)] group-hover/slrow:opacity-100 group-focus-within/slrow:opacity-100";
	// A member action button (was `.sl-row .acts button`): 20px bordered soft control.
	// py-0 restores the old explicit `padding:0 8px` (no leaking UA button vertical padding).
	const MEMBER_BTN =
		"h-[20px] py-0 px-2 text-xs border border-border-strong rounded-sm text-muted-foreground bg-muted cursor-pointer hover:bg-slate-4 hover:text-foreground";
	const retry = document.createElement("button");
	retry.type = "button";
	retry.className = MEMBER_BTN;
	retry.textContent = "Retry";
	retry.title = "Revive and open this session";
	retry.addEventListener("click", (event) => {
		event.stopPropagation();
		void enterSession(member.id);
	});
	const dismiss = document.createElement("button");
	dismiss.type = "button";
	dismiss.className = MEMBER_BTN;
	dismiss.textContent = "Dismiss";
	dismiss.title = "Dismiss this session (archive the record)";
	dismiss.addEventListener("click", (event) => {
		event.stopPropagation();
		void dismissSessionFromContext(session);
	});
	acts.append(retry, dismiss);

	const age = document.createElement("span");
	age.className = AGE_CLASSES;
	age.textContent = member.age;

	row.replaceChildren(glyph, title, acts, age, splitButton(`session:${member.id}`));
	return row;
}

// A hairline state group: a micro-label header with the state name + count, then the
// board row builder reused verbatim (kill ✕, drag, row-click enter all carry over) so a
// session reads identically on the board and the context.
function renderStateGroup(group, context) {
	// A flat state group (was `.grp`): a micro-label + hairline rule, no nested box.
	const groupEl = document.createElement("div");
	groupEl.className = "flex flex-col";

	// The group micro-label (was `.grp-label`): uppercase, hairline-ruled.
	const label = document.createElement("div");
	label.className = "pt-0 px-[2px] pb-[6px] mb-1 text-xs font-semibold [letter-spacing:0.02em] uppercase text-faint border-b border-border";
	label.appendChild(document.createTextNode(`${group.label} `));
	// The count (was `.grp-label .cnt`): amber tone.
	const cnt = document.createElement("span");
	cnt.className = "text-amber-11";
	cnt.textContent = String(group.rows.length);
	label.appendChild(cnt);
	groupEl.appendChild(label);

	for (const row of group.rows) groupEl.appendChild(renderSession(row, context, true));
	return groupEl;
}

// The machinery column: the monitors as mon-cards WITH their live action buttons (the
// board card foot only shows compact one-liners now — the actionable rendering lives
// here). Reuses monitorActionButton → operateMonitor / runMonitorOnce, and the health /
// meta helpers, so the pinned monitor-action wiring stays true.
function renderMachinerySection(context) {
	// The machinery section (was `.side-sec`): a hairline-headed stack of mon-cards.
	const section = document.createElement("div");
	section.className = "flex flex-col gap-2";
	// The section heading (was `.side-sec h4`): uppercase micro-label, hairline-ruled.
	const heading = document.createElement("h4");
	heading.className = "text-xs font-semibold [letter-spacing:0.02em] uppercase text-faint pt-0 px-[2px] pb-[6px] border-b border-border";
	heading.textContent = "Machinery";
	section.appendChild(heading);

	const monitors = Array.isArray(context.monitors) ? context.monitors : [];
	if (!monitors.length) {
		const quiet = document.createElement("div");
		quiet.className = "text-sm text-faint py-1 px-[2px]"; // was `.side-quiet`
		quiet.textContent = "No monitors on this context.";
		section.appendChild(quiet);
		return section;
	}
	for (const monitor of monitors) section.appendChild(renderMonitorCard(monitor, context));
	return section;
}

// One monitor mon-card: name + status + meta/health note, then the same start/stop +
// run-now action buttons the board used to carry. monitorActionButton dispatches through
// operateMonitor / runMonitorOnce exactly as before, so the pinned classes (monitor-row,
// monitor-action) still render wherever the actionable monitor lives.
function renderMonitorCard(monitor, context) {
	const scheduler = monitorScheduler(monitor);
	const running = scheduler.status === "running";

	// A flat mon-card (was `.mon-card`): name + status + meta + action buttons, hairline-
	// separated from its predecessor via the kept `[data-mon-card]+[data-mon-card]` rule.
	const card = document.createElement("div");
	card.className = "flex flex-col gap-1 py-2 px-[2px]";
	card.dataset.monCard = "";

	// The name row (was `.mon-name`): label + a right-aligned status word.
	const name = document.createElement("div");
	name.className = "font-medium text-base flex items-center gap-2 min-w-0";
	const nameLabel = document.createElement("span");
	nameLabel.className = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap"; // was `.mn-label`
	nameLabel.textContent = monitorTitle(monitor);
	name.appendChild(nameLabel);
	// The status word (was `.mon-name .st`): amber, or green when running (`.mon-card.ok .st`).
	const st = document.createElement("span");
	st.className = `ml-auto flex-none text-xs font-medium ${running ? "text-green-11" : "text-amber-11"}`;
	st.textContent = scheduler.status ?? "stopped";
	name.appendChild(st);
	card.appendChild(name);

	// The meta/health note (was `.mon-meta`): muted, truncating.
	const meta = document.createElement("div");
	meta.className = "text-xs text-muted-foreground overflow-hidden text-ellipsis whitespace-nowrap";
	const health = monitorHealthText(monitor);
	const parts = [monitorMetaText(monitor)];
	if (health) parts.push(health);
	// Opt-in watching: say out loud how many PRs are chosen — "watching 0 PRs"
	// is the honest resting state of an opt-in monitor, not an error.
	if (Array.isArray(monitor.watchedPrs)) {
		parts.push(`watching ${monitor.watchedPrs.length} PR${monitor.watchedPrs.length === 1 ? "" : "s"}`);
	}
	meta.textContent = parts.join(" · ");
	if (health && scheduler.lastError) meta.title = String(scheduler.lastError);
	card.appendChild(meta);

	// The action row (was `.mon-card .monitor-actions`): left-aligned inside the card.
	const actions = document.createElement("div");
	actions.className = "flex justify-start gap-[6px] mt-[2px]";
	actions.replaceChildren(
		monitorActionButton({
			action: running ? "stop" : "start",
			icon: running ? "Ⅱ" : "▶",
			label: running ? "Pause monitor" : "Start monitor",
			monitorId: monitor.id,
		}),
		monitorActionButton({ action: "run", icon: "↻", label: "Run monitor now", monitorId: monitor.id }),
	);
	// A github-prs poller (or any monitor already in opt-in mode) gets the
	// Watch PRs picker: choose exactly which PRs this monitor babysits.
	if (monitor.pollTool === "github-prs" || Array.isArray(monitor.watchedPrs)) {
		const watch = document.createElement("button");
		watch.type = "button";
		watch.className = MONITOR_ACTION;
		watch.textContent = "◉";
		watch.title = "Watch PRs — choose which PRs this monitor babysits (opt-in)";
		watch.setAttribute("aria-label", "Watch PRs");
		watch.addEventListener("click", (event) => {
			event.stopPropagation();
			void openWatchModal(monitor, context);
		});
		actions.appendChild(watch);
	}
	card.appendChild(actions);
	return card;
}

// Dismiss a single failed session from the Context screen. Confirm-gated once (the same
// wording as the board kill), then the existing tend_session_close path; the board
// reload reconciles the slab.
async function dismissSessionFromContext(session) {
	const label = session.title || session.name || session.id;
	if (!window.confirm(`Dismiss “${label}”? The session record is archived off the board.`)) return;
	await closeSessionFromBoard(session, true);
}

// Dismiss a whole cause fold in one gesture. ONE confirm listing the count (never N
// popups), then close each member via tend_session_close; a single board reload at the
// end reconciles the now-empty slab. closeSessionFromBoard reloads per call, but the
// confirm is asked exactly once — the brief's "confirm-gated ONCE per bulk action".
async function dismissCauseGroup(slab, context) {
	const count = slab.sessionIds.length;
	if (!count) return;
	if (!window.confirm(`Dismiss all ${count} “${slab.label}” session${count === 1 ? "" : "s"}? The records are archived off the board.`)) {
		return;
	}
	const byId = new Map((Array.isArray(context.sessions) ? context.sessions : []).map((entry) => [String(entry?.id ?? ""), entry]));
	for (const sessionId of slab.sessionIds) {
		const session = byId.get(String(sessionId)) ?? { id: sessionId, status: "failed" };
		await closeSessionFromBoard(session, true);
	}
}


// The ctx-head state chips, from the context model's chip counts. Count chips carry
// state color where state IS (bad/warn/ok tones); a paused monitor gets a warn chip.
// Zero-count states render nothing — a calm context carries no chrome.
function contextChips(chips) {
	const nodes = [];
	// Count chips (was `.chip.bad/.warn/.ok`): a soft-fill state badge per non-zero count.
	const chip = (classes, text) => {
		const span = document.createElement("span");
		span.className = classes;
		span.textContent = text;
		return span;
	};
	if (chips.failed > 0) nodes.push(chip(CHIP_BAD, `✕ ${chips.failed}`));
	if (chips.waiting > 0) nodes.push(chip(CHIP_WARN, `◆ ${chips.waiting}`));
	if (chips.working > 0) nodes.push(chip(CHIP_OK, `● ${chips.working}`));
	if (chips.paused) nodes.push(chip(CHIP_WARN, "paused"));
	return nodes;
}

// Retry a cause fold. JUDGMENT CALL (transitional, slice 3): there is no dedicated
// session-retry/restart backend command, and the rail's group action was Dismiss, not
// retry — so "the existing per-session retry command loop" the brief names does not
// exist yet (real retry semantics — re-materialize from route — are an OPEN slice-4
// decision in tmp/tdd-plan-tend-fractal.md). The board's only in-scope recovery is
// tend_session_enter, which REVIVES + focuses a session. Entering N sessions in a loop
// would fight over terminal attachment, so Retry all enters the FIRST failed session:
// the operator lands on the one they'll act on, its process revived. Bulk retry lands
// with the Context screen in slice 4.
async function retryCauseGroup(sessionIds) {
	const first = (Array.isArray(sessionIds) ? sessionIds : []).find(Boolean);
	if (first) await enterSession(first);
}

function monitorActionButton({ action, icon, label, monitorId }) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = MONITOR_ACTION;
	button.dataset.action = action;
	button.ariaLabel = label;
	button.title = label;
	button.textContent = icon;
	button.addEventListener("click", (event) => {
		event.stopPropagation();
		void operateMonitor(monitorId, action);
	});
	return button;
}

function monitorScheduler(monitor) {
	if (typeof monitor?.scheduler === "string") return { status: monitor.scheduler };
	return monitor?.scheduler ?? { status: "stopped" };
}

// Every monitor on the live board, flattened across contexts — the automation
// notice reasons over the whole board, not a single card.
function allBoardMonitors() {
	const contexts = Array.isArray(currentBoardState?.contexts) ? currentBoardState.contexts : [];
	return contexts.flatMap((context) => (Array.isArray(context?.monitors) ? context.monitors : []));
}

// Known acronyms so a humanized slug reads "GitHub PRs", not "Github Prs".
const MONITOR_TITLE_ACRONYMS = {
	pr: "PR",
	prs: "PRs",
	ci: "CI",
	cd: "CD",
	api: "API",
	url: "URL",
	id: "ID",
	github: "GitHub",
	gitlab: "GitLab",
};

// Monitors may ship without a display name, leaving only a kebab id like
// "babysit-prs-github-prs" — a bare slug reads as broken on the board. Prefer
// an explicit name; otherwise humanize the id (split on - / _, title-case each
// word, upper-case known acronyms) so it always presents as a friendly label.
function monitorTitle(monitor) {
	if (monitor?.name) return monitor.name;
	const id = String(monitor?.id ?? "monitor");
	const words = id
		.split(/[-_]+/)
		.filter(Boolean)
		.map((word) => MONITOR_TITLE_ACRONYMS[word.toLowerCase()] ?? word[0].toUpperCase() + word.slice(1));
	return words.length ? words.join(" ") : id;
}

// "last never · next never · 0 open" read as broken: a monitor that has never
// run shouldn't report a "next never" tick, and "open" never named what it
// counted. Build the line from only the parts that are meaningful right now,
// and label the count as the open (unresolved) inbox events it actually is.
function monitorMetaText(monitor) {
	const scheduler = monitorScheduler(monitor);
	const lastIso = scheduler.lastTickAt ?? monitor.lastTickAt;
	const nextIso = scheduler.nextTickAt;
	const open = Number(monitor.events?.open ?? 0);

	const parts = [lastIso ? `last ${compactTime(lastIso)}` : "never run"];
	if (nextIso) parts.push(`next ${compactTime(nextIso)}`);
	parts.push(open === 1 ? "1 open event" : `${open} open events`);
	return parts.join(" · ");
}

// The scheduler-health fields the summary drops on the floor today
// (consecutiveFailures / circuit / deadLetters), normalized off the scheduler
// summary (tend_state.rs scheduler_summary_for_monitor). Read once so both the
// warning fragment and the board signature agree on what "unhealthy" means.
function monitorHealth(monitor) {
	const scheduler = monitorScheduler(monitor);
	const failures = Number(scheduler.consecutiveFailures ?? 0);
	const circuitState = typeof scheduler.circuit === "object" ? scheduler.circuit?.state : scheduler.circuit;
	const deadLetters = Number(scheduler.deadLetters ?? monitor.events?.deadLetters ?? 0);
	const circuitOpen = Boolean(circuitState) && circuitState !== "closed";
	return {
		failures: Number.isFinite(failures) ? failures : 0,
		circuitState: circuitState ?? "closed",
		circuitOpen,
		deadLetters: Number.isFinite(deadLetters) ? deadLetters : 0,
		unhealthy: (Number.isFinite(failures) && failures > 0) || circuitOpen || (Number.isFinite(deadLetters) && deadLetters > 0),
	};
}

// A compact warning fragment (e.g. "3 failures · circuit open · 2 dead-letters")
// for an unhealthy monitor, or "" when everything is nominal. Only the parts that
// are actually in trouble are shown.
function monitorHealthText(monitor) {
	const health = monitorHealth(monitor);
	if (!health.unhealthy) return "";
	const parts = [];
	if (health.failures > 0) parts.push(health.failures === 1 ? "1 failure" : `${health.failures} failures`);
	if (health.circuitOpen) parts.push(health.circuitState === "half_open" ? "circuit half-open" : "circuit open");
	if (health.deadLetters > 0) {
		parts.push(health.deadLetters === 1 ? "1 dead-letter" : `${health.deadLetters} dead-letters`);
	}
	return parts.join(" · ");
}

function compactTime(iso) {
	if (!iso) return "never";
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return "unknown";
	return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

// How fresh a live-turn flag must be to count as "active" — a longer-lived flag is
// treated as stale (an abandoned/crashed turn that never flipped back to idle).
const SESSION_ACTIVE_FRESHNESS_MS = 15 * 60 * 1000;

// Per-session live activity: "turn" ONLY when the record says a turn is running
// AND its lastActivityAt is fresher than the freshness window (so a stuck "turn"
// flag decays to "stale"); otherwise "idle". Pure — `now` is passed in so the
// board signature can bucket it deterministically.
function sessionActivity(session, now = Date.now()) {
	if (session?.activity !== "turn") return "idle";
	const at = Date.parse(session.lastActivityAt ?? "");
	if (Number.isNaN(at)) return "idle";
	return now - at <= SESSION_ACTIVE_FRESHNESS_MS ? "turn" : "stale";
}

// A UI Context is a canvas other contexts draw into. It holds no sessions — instead a
// list of UI Elements, each authored as free HTML by a (possibly different) source
// context and rendered inert via mountMarkup. The same card chrome is reused so UI and
// agent contexts sit side by side on the board.

// A state row's glyph + tone by state (fractal glyph set): ✕ failed / ◆ waiting /
// ● working / ○ idle / ✓ done. The .gl tone classes carry the state color.
const ROW_GLYPH = { failed: "✕", waiting: "◆", working: "●", idle: "○", done: "✓" };
const ROW_GLYPH_TONE = { failed: "bad", waiting: "warn", working: "ok", idle: "idle", done: "done" };

// One per-session state row, painted from the pure context-model row ({id, state,
// title, age}) but carrying the LIVE session record for narration / drag / kill.
// Per the prototype the row is a DIV (not a button) with inner spans, so the kill
// ✕ can be a normal child; a click on the row background enters the session, inner
// buttons stopPropagation.
function renderSession(rowModel, context, inGroup = false) {
	// The row model classifies + titles the session; the live record (found by id)
	// supplies narration, activity, status, and drag identity.
	const session =
		(Array.isArray(context.sessions) ? context.sessions : []).find((entry) => String(entry?.id ?? "") === rowModel.id) ??
		{ id: rowModel.id, title: rowModel.title, status: rowModel.state };

	// Was `.row` (flush) / `.grp .row` (inset + rounded when nested in a state group). The
	// `data-row` hook replaces the retired `.row` class as the optimistic-close query target.
	const row = document.createElement("div");
	row.className = inGroup ? GRP_ROW_CLASSES : ROW_CLASSES;
	row.dataset.row = "";
	if (rowModel.state === "done") row.classList.add("opacity-55"); // was `.row.done-row`
	row.draggable = true;
	row.dataset.sessionId = session.id;
	row.dataset.contextId = context.id;
	row.dataset.nav = `session:${session.id}`;
	row.setAttribute("aria-grabbed", "false");
	row.addEventListener("dragstart", (event) => startSessionDrag(event, row, session, context));
	row.addEventListener("dragend", () => finishSessionDrag(row));
	// A click on the row background enters the session; inner controls stopPropagation.
	// The row IS the source of the descent flyer (it grows into the session panel).
	// Slice 7: ⌘/Ctrl-click opens the session in a NEW pane instead of entering.
	row.addEventListener("click", (event) => {
		if (event.metaKey || event.ctrlKey) {
			event.preventDefault();
			openInSplitPane(screenStateFromNav(`session:${session.id}`));
			return;
		}
		enterSession(session.id);
	});

	// Live activity drives a subtle per-row treatment: a pulsing dot while a turn is
	// actually running. data-activity is on the row so CSS can target it; the value
	// is "turn" | "idle" | "stale" (a stuck turn flag decays to stale, no pulse).
	const activity = sessionActivity(session);
	row.dataset.activity = activity;

	const glyph = document.createElement("span");
	glyph.className = `gl ${ROW_GLYPH_TONE[rowModel.state] ?? "idle"} ${GL_CLASSES}`;
	glyph.textContent = ROW_GLYPH[rowModel.state] ?? "○";

	// The title (was `.row .r-title`): medium, truncating.
	const title = document.createElement("span");
	title.className = "font-medium min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";
	if (activity === "turn") {
		// Was `.session-activity-dot`: a pulsing accent dot (the `session-pulse` keyframe stays
		// in base.css; the reduced-motion stop is the motion-reduce variant).
		const dot = document.createElement("span");
		dot.className =
			"inline-block w-[7px] h-[7px] mr-[7px] rounded-full bg-accent align-middle animate-[session-pulse_1.8s_var(--ease)_infinite] motion-reduce:animate-none motion-reduce:opacity-90";
		dot.setAttribute("aria-hidden", "true");
		title.appendChild(dot);
	}
	title.appendChild(document.createTextNode(rowModel.title));

	// A live narration line (patched in by the journal feed via the reduced record)
	// is the freshest, most human summary of what the session is doing, so it wins the
	// sub slot when present; otherwise fall back to the branch / status default.
	const narration =
		typeof session.narrationLine === "string" && session.narrationLine.trim() ? session.narrationLine.trim() : "";
	let subText = narration || (session.branch ? session.branch : session.status ?? "waiting");
	if (!narration && activity === "turn") subText += ` · active ${compactTime(session.lastActivityAt)}`;
	// Was `.row .r-sub` (faint sm) / `.r-sub.mono` (mono xs green — the live-narration tone).
	const sub = document.createElement("span");
	sub.className = narration
		? "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-mono text-xs text-green-11"
		: "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-sm text-faint";
	sub.textContent = subText;
	sub.title = subText;

	const age = document.createElement("span");
	age.className = `${AGE_CLASSES} ml-auto`; // was `.row .age { margin-left:auto }`
	age.textContent = rowModel.age;

	row.replaceChildren(glyph, title, sub, age, splitButton(`session:${session.id}`), sessionKillButton(session));
	return row;
}

// Statuses where the session has already ended: the board ✕ archives (dismisses)
// the record instead of stopping a live process.
const ENDED_SESSION_STATUSES = new Set(["failed", "exited", "closed", "archived"]);

// The board-level kill affordance: an ✕ child of the row. The row is a DIV now
// (fractal .row), so the kill button is a normal child that stops propagation to
// keep the row-background click (enter session) from firing. Live sessions are
// stopped (process killed, record closed); ended ones are dismissed (archived).
// Hover/focus-revealed via CSS.
function sessionKillButton(session) {
	const ended = ENDED_SESSION_STATUSES.has(session.status);
	const kill = document.createElement("button");
	kill.type = "button";
	// Keep `.session-kill` (base geometry + the :focus-visible reveal); the row-hover
	// reveal migrated to group-hover on the `group/row` parent (was `.row:hover .session-kill`).
	kill.className = "session-kill group-hover/row:opacity-100";
	kill.textContent = "✕";
	kill.title = ended ? "Dismiss this session (archive the record)" : "Stop this session (kills its process)";
	kill.setAttribute("aria-label", kill.title);
	kill.addEventListener("click", (event) => {
		// The row background enters the session — never let a kill click fall through.
		event.stopPropagation();
		event.preventDefault();
		const label = session.title || session.name || session.id;
		const question = ended
			? `Dismiss “${label}”? The session record is archived off the board.`
			: `Stop “${label}”? Its process is killed and the session is closed.`;
		if (!window.confirm(question)) return;
		void closeSessionFromBoard(session, ended);
	});
	return kill;
}

// Stop (or archive) a session straight from the board via tend_session_close.
// Optimistic: the row dims immediately; the board reload reconciles.
async function closeSessionFromBoard(session, archive) {
	// Optimistic dim on the live row (was `.row.is-closing`; the row is a `data-row` div now).
	const line = document.querySelector(`[data-row][data-session-id="${session.id}"]`);
	line?.classList.add("opacity-40", "pointer-events-none");
	const response = await invokeTend("tend_session_close", { sessionId: session.id, archive });
	if (!response.ok) {
		line?.classList.remove("opacity-40", "pointer-events-none");
		showBoardError(
			`Couldn’t ${archive ? "dismiss" : "stop"} session ${session.id}.`,
			response.code,
			response.message,
			() => void loadBoard(),
		);
		return;
	}
	await loadBoard();
}

function startSessionDrag(event, row, session, context) {
	draggedSession = { sessionId: session.id, fromContextId: context.id };
	row.classList.add("opacity-45"); // was `.row.is-dragging { opacity:0.45 }`
	row.setAttribute("aria-grabbed", "true");
	document.body.classList.add("session-drag-active");
	if (!event.dataTransfer) return;
	event.dataTransfer.effectAllowed = "move";
	event.dataTransfer.setData("application/x-tend-session", JSON.stringify(draggedSession));
	event.dataTransfer.setData("text/plain", session.id);
}

function finishSessionDrag(row) {
	row.classList.remove("opacity-45");
	row.setAttribute("aria-grabbed", "false");
	clearSessionDropState();
	draggedSession = undefined;
}

// (Ticket 025: context reorder + the spatial place-move drag retired — sidebar order is
// homes.order; a context opens transiently on click and homes on a sidebar→canvas drag.)

function currentDraggedSession(event) {
	if (draggedSession?.sessionId) return draggedSession;
	const raw = event?.dataTransfer?.getData("application/x-tend-session");
	if (!raw) return undefined;
	try {
		const parsed = JSON.parse(raw);
		if (
			!parsed ||
			typeof parsed.sessionId !== "string" ||
			typeof parsed.fromContextId !== "string"
		) {
			return undefined;
		}
		return parsed;
	} catch {
		return undefined;
	}
}

function canDropSessionOnContext(session, contextId) {
	return Boolean(session?.sessionId && contextId && session.fromContextId !== contextId);
}

function clearSessionDropState() {
	document.body.classList.remove("session-drag-active");
	for (const node of document.querySelectorAll(".is-drop-target")) {
		node.classList.remove("is-drop-target");
	}
}

// A session drop target: dropping a dragged session mention onto ANOTHER context moves
// it there (tend_session_move via moveSession). Wired on both context representations —
// the context TILE (.ctx-tile in a pane) and the sidebar context HANDLE (.sb-context) —
// so a session can be moved from either surface (ticket 025 case map: "move session
// between contexts — unchanged"). A drop onto the session's own context is a no-op.
function configureSessionDropTarget(node, context) {
	if (!node || !context?.id) return;
	node.dataset.contextId = context.id;
	node.dataset.dropTarget = "session";
	node.addEventListener("dragenter", (event) => {
		if (!canDropSessionOnContext(currentDraggedSession(event), context.id)) return;
		event.preventDefault();
		node.classList.add("is-drop-target");
	});
	node.addEventListener("dragover", (event) => {
		if (!canDropSessionOnContext(currentDraggedSession(event), context.id)) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
		node.classList.add("is-drop-target");
	});
	node.addEventListener("dragleave", (event) => {
		if (!node.contains(event.relatedTarget)) node.classList.remove("is-drop-target");
	});
	node.addEventListener("drop", (event) => {
		const session = currentDraggedSession(event);
		if (!canDropSessionOnContext(session, context.id)) return;
		event.preventDefault();
		clearSessionDropState();
		void moveSession(session.sessionId, context.id);
	});
}

// --- Per-context "+ New session" CTA -----------------------------------------
// context.newSession (recipe → board passthrough) drives which inputs show:
//   { input: "branch"|"pr", defaultBranch?, promptField?, freshToggle?, label? }
// All hooks are class-based: the template is cloned per context, so ids would
// collide. The branch input, PR picker, prompt, and fresh toggle are shown or
// hidden per the recipe config.

// Per-cloned-node PR dropdown instances. The context template is cloned, so the
// custom dropdown helper is instantiated once per card and stashed here (keyed
// by the card node) instead of looked up by id.
const prDropdowns = new WeakMap();

// Wire the per-context "New session" CTA on a context tile's persistent footer
// (`.context-new-session`, a sibling of `.scr-context` — see #pane-context-template).
// `node` is the `.ctx-tile`; all hooks are class-scoped within it. Driven by
// context.newSession (recipe → board passthrough); a context with none shows no CTA.
function configureNewSession(node, context) {
	const wrap = node.querySelector('[data-ns="cta-wrap"]');
	if (!wrap) return;
	const ns = context?.newSession;
	if (!ns || (ns.input !== "branch" && ns.input !== "pr")) {
		wrap.hidden = true;
		return;
	}
	wrap.hidden = false;
	node.querySelector('[data-ns="label"]').textContent = ns.label ?? "New session";
	const cta = node.querySelector('[data-ns="cta"]');
	setNewSessionState(node, "Ready");

	// Branch contexts (e.g. Working) need no input: "+ New session" just creates a
	// fresh session on the default branch — no form, no choices to make.
	if (ns.input === "branch") {
		node.querySelector('[data-ns="form"]').hidden = true;
		cta.addEventListener("click", () => createSessionDirect(node, context));
		return;
	}

	// PR contexts (e.g. Reviewers) require picking a PR, so show the picker form.
	const form = node.querySelector('[data-ns="form"]');
	const picker = node.querySelector('[data-ns="pr-picker"]');
	node.querySelector('[data-ns="branch"]').hidden = true;
	picker.hidden = false;
	node.querySelector('[data-ns="prompt"]').hidden = ns.promptField === false;
	node.querySelector('[data-ns="fresh-wrap"]').hidden = ns.freshToggle === false;
	// Same custom glass dropdown as the connection profile. Session names are assigned
	// automatically at creation, so picking a PR toggles no naming control — the PR's
	// title just becomes the auto-name context.
	const dropdown = createCustomDropdown({
		trigger: picker.querySelector('[data-ns="pr-trigger"]'),
		menu: picker.querySelector('[data-ns="pr-menu"]'),
		placeholder: "Select a PR…",
	});
	prDropdowns.set(node, dropdown);

	cta.addEventListener("click", () => toggleNewSessionForm(node, context));
	form.addEventListener("submit", (event) => submitNewSession(event, node, context));
}

function toggleNewSessionForm(node, context) {
	const form = node.querySelector('[data-ns="form"]');
	const opening = form.hidden;
	form.hidden = !opening;
	if (!opening) return;
	if (context.newSession.input === "pr") {
		node.querySelector('[data-ns="pr-trigger"]')?.focus();
		loadPrOptions(node, context);
	} else {
		node.querySelector('[data-ns="branch"]')?.focus();
	}
}

// Lazily fetch the context's open PRs and populate the picker. Each option's
// dataset carries the head ref + title (branch/title), exactly as the old
// <select> options did, so submitNewSession can derive the branch without a
// second round-trip.
async function loadPrOptions(node, context) {
	const dropdown = prDropdowns.get(node);
	const picker = node.querySelector('[data-ns="pr-picker"]');
	if (!dropdown || picker.dataset.loaded === "true") return;
	dropdown.setOptions([{ value: "", label: "Loading PRs…" }], "");
	const request = { contextId: context.id };
	request.cwd = context.cwd || DEFAULT_REPO_DIR;
	const response = await invokeTend("tend_list_prs", request);
	if (!response.ok) {
		dropdown.setOptions([{ value: "", label: "No PRs available" }], "");
		console.error(`List PRs failed: ${response.code}: ${response.message}`);
		return;
	}
	const prs = Array.isArray(response.data?.prs) ? response.data.prs : [];
	if (prs.length === 0) {
		dropdown.setOptions([{ value: "", label: "No open PRs" }], "");
		return;
	}
	dropdown.setOptions(
		prs.map((pr) => ({
			value: String(pr.number),
			label: `#${pr.number} ${pr.title}`,
			dataset: { branch: pr.headRefName ?? "", title: pr.title ?? "" },
		})),
		"",
	);
	picker.dataset.loaded = "true";
}

async function submitNewSession(event, node, context) {
	event.preventDefault();
	const request = await newSessionStartRequest(node, context);
	if (!request) return;
	await startNewSessionFromRequest(node, context, request);
}

// Direct create for contexts that need no input (branch contexts like Working):
// a fresh session on the context's default branch, with no form to fill in.
// There is no creation-time context here, so the session is born with a random

// Which repo a context's sessions clone. The context record's repoUrl is the
// source of truth; the window global stays as a console/e2e override; the
// final fallback is the personal michiadas repo — Tend is Brian's single-user
// tool and must never default to a work repo (Brian, 2026-07-02).
const DEFAULT_WORKING_REPO = "git@github.com:brianjmeier/michiadas.git";
const DEFAULT_REPO_DIR = "/Users/brianmeier/dev/michiadas";
function resolveContextRepoUrl(context) {
	const global = typeof window.TEND_WORKING_REPO_URL === "string" ? window.TEND_WORKING_REPO_URL : "";
	return String(context?.repoUrl ?? (global.trim() || DEFAULT_WORKING_REPO)).trim();
}
// (collision-free) creature name; the background upgrade pass refines it later if
// the session gains a prompt.
async function createSessionDirect(node, context) {
	const ns = context.newSession;
	const request = { contextId: context.id, forceNew: false, branch: ns.defaultBranch ?? "main" };
	const repoUrl = resolveContextRepoUrl(context);
	if (repoUrl) request.repoUrl = repoUrl;
	request.name = pickCreatureName(usedSessionNames());
	await startNewSessionFromRequest(node, context, request);
}

async function startNewSessionFromRequest(node, context, request) {
	setNewSessionState(node, "Cloning");
	setNewSessionFormDisabled(node, true);
	const pending = appendPendingRow(node, context);
	const started = await invokeTend("tend_working_session_start", request);
	if (!started.ok || !started.data?.session?.id) {
		setNewSessionState(node, "Blocked");
		setConnection("Blocked");
		setNewSessionFormDisabled(node, false);
		pending?.remove();
		console.error(
			`New session start failed: ${started.code ?? "NO_SESSION"}: ${started.message ?? "no session id returned"}`,
		);
		return;
	}
	const promptField = node.querySelector('[data-ns="prompt"]');
	if (promptField) promptField.value = "";
	setNewSessionState(node, started.data.reused ? "Reused" : "Started");
	// enterSession takes over the screen; the next loadBoard reconciles the
	// optimistic pending row with real session state.
	await enterSession(started.data.session.id);
}

// The selected PR's <li>, whose dataset carries branch/title (the data the old
// <select>.selectedOptions[0] exposed).
function selectedPrItem(node) {
	return prDropdowns.get(node)?.getSelectedItem();
}

async function newSessionStartRequest(node, context) {
	const ns = context.newSession;
	const request = { contextId: context.id, forceNew: false };
	if (ns.input === "pr") {
		const opt = selectedPrItem(node);
		const branch = opt?.dataset.branch?.trim();
		if (!branch) {
			setNewSessionState(node, "Blocked");
			console.error("New session: no pull request selected");
			return undefined;
		}
		request.branch = branch;
	} else {
		request.branch =
			node.querySelector('[data-ns="branch"]').value.trim() || (ns.defaultBranch ?? "main");
	}
	if (ns.freshToggle !== false) {
		request.forceNew = node.querySelector('[data-ns="fresh"]').checked;
	}
	const prompt =
		ns.promptField === false ? "" : node.querySelector('[data-ns="prompt"]').value.trim();
	if (prompt) request.prompt = prompt;
	const repoUrl = resolveContextRepoUrl(context);
	if (repoUrl) request.repoUrl = repoUrl;
	// Names are fully automatic. When there is creation-time context (a chosen
	// PR's title, or a typed prompt) we ask the local model for a descriptive
	// name; otherwise — and on any model failure — we fall back to a collision-
	// free creature placeholder. Threaded to the CLI as --name so it lands on the
	// session record and the board shows it. Never blocks: a bounded model call.
	request.name = await autoNameForNewSession(node, context);
	return request;
}

// The creation-time naming context for a new-session form: a chosen PR's title
// (PR contexts) and/or a typed prompt. Branch is intentionally NOT used here — a
// bare branch name is poor naming signal and most branch contexts have none.
function creationNameContext(node, contextRecord) {
	const naming = {};
	if (contextRecord.newSession.input === "pr") {
		const opt = selectedPrItem(node);
		if (opt?.dataset.title) naming.prTitle = opt.dataset.title;
	}
	const promptField = node.querySelector('[data-ns="prompt"]');
	const prompt = promptField && !promptField.hidden ? promptField.value.trim() : "";
	if (prompt) naming.prompt = prompt;
	return naming;
}

// Resolve the automatic name for a new session. With context, try the local
// model (bounded, non-blocking); fall back to a unique creature name on empty
// context, a down/slow model, or an empty/duplicate suggestion. Always resolves
// to a non-empty name so every session is born named.
async function autoNameForNewSession(node, contextRecord) {
	const naming = creationNameContext(node, contextRecord);
	const creature = pickCreatureName(usedSessionNames());
	if (!naming.prTitle && !naming.prompt) return creature;
	try {
		const request = { context: naming };
		const response = await invokeTend("tend_session_suggest_name", request);
		if (response.ok) {
			const name = String(response.data?.name ?? "").trim();
			if (name) return name;
		} else {
			console.error(`Auto-name suggestion failed: ${response.code}: ${response.message}`);
		}
	} catch (error) {
		console.error(`Auto-name suggestion failed: ${String(error?.message ?? error)}`);
	}
	return creature;
}

// Names already in use across the board, so a random creature placeholder does
// not collide with an existing session's name.
function usedSessionNames() {
	const contexts = Array.isArray(currentBoardState?.contexts) ? currentBoardState.contexts : [];
	return contexts
		.flatMap((context) => (Array.isArray(context.sessions) ? context.sessions : []))
		.map((session) => session?.name)
		.filter((name) => typeof name === "string" && name.trim());
}

// Optimistic, purely client-side pending row. The shallow clone runs
// synchronously inside tend_working_session_start with no progress stream,
// so we show a spinner row immediately; the next loadBoard reconciles it.
function appendPendingRow(node, context) {
	// Was `.row.is-pending` (cursor-default, inert, dimmed). Keeps the shared `.gl` glyph class.
	const row = document.createElement("div");
	row.className = `${ROW_CLASSES} !cursor-default pointer-events-none opacity-70`;
	row.dataset.row = "";
	// Was `.session-spinner`: a spinning ring (the `spin` keyframe stays in base.css; the
	// reduced-motion stop is the motion-reduce variant). GL_CLASSES sizes the glyph column.
	const spinner = document.createElement("span");
	spinner.className = `gl ${GL_CLASSES} !w-[14px] h-[14px] rounded-full border-2 border-blue-7 border-t-accent animate-[spin_0.7s_linear_infinite] motion-reduce:animate-none motion-reduce:border-t-blue-7`;
	spinner.setAttribute("aria-hidden", "true");
	const title = document.createElement("span");
	title.className = "font-medium min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";
	title.textContent = pendingRowTitle(node, context);
	const meta = document.createElement("span");
	meta.className = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-sm text-faint";
	meta.textContent = "cloning…";
	row.replaceChildren(spinner, title, meta);
	// The context TILE has no flat `.ctx-rows` list to graft an optimistic row into (the
	// overview groups sessions by attention state instead). When absent, skip the
	// optimistic row — enterSession + the next loadBoard reconcile the real one.
	const rows = node.querySelector(".ctx-rows");
	if (!rows) return undefined;
	rows.append(row);
	return row;
}

function pendingRowTitle(node, context) {
	// The auto-name is resolved asynchronously at start, so the optimistic row
	// shows the best available human label (PR title / prompt / branch); the next
	// loadBoard reconciles it with the real record's name.
	if (context.newSession.input === "pr") {
		const opt = selectedPrItem(node);
		return opt?.dataset.title?.trim() || opt?.textContent?.trim() || "New session";
	}
	const promptField = node.querySelector('[data-ns="prompt"]');
	const prompt = promptField && !promptField.hidden ? promptField.value.trim() : "";
	if (prompt) return prompt;
	return node.querySelector('[data-ns="branch"]').value.trim() || "New session";
}

function setNewSessionState(node, label) {
	const pill = node.querySelector('[data-ns="state"]');
	if (!pill) return;
	pill.textContent = label;
	pill.dataset.state = String(label).toLowerCase().replaceAll(" ", "-");
	// The pill is a status label, not a control — say what "Blocked" means so it
	// isn't mistaken for a dead button.
	pill.title = String(label) === "Blocked" ? "The last start failed — check the connection in the status bar, then try again." : "";
}

function setNewSessionFormDisabled(node, disabled) {
	for (const el of node.querySelectorAll(
		'[data-ns="branch"], [data-ns="pr-trigger"], [data-ns="prompt"], [data-ns="fresh"], [data-ns="start"]',
	)) {
		el.disabled = disabled;
	}
	node.querySelector('[data-ns="cta"]').disabled = disabled;
	// Re-enabling never overrides the connection gate — a down transport keeps Start off.
	if (!disabled && !connectionReady) {
		for (const control of queryAll(node, '[data-ns="start"], [data-ns="cta"]')) control.disabled = true;
	}
}

// ---- Agent-authored surface renderer (ticket 018) ----
// A board section / context surface can be authored as a list of inert descriptor
// blocks (see app/view-schema.js). Rust forwards them verbatim; here we validate,
// build a DOM-free view, and mount it as INERT DOM (textContent only). Actions
// carry only an intent id and route through executeIntent — never a command string.

// An action affordance carries only an intent id (never a command). Send the id to
// the backend, which looks it up in a CLOSED allowlist and returns the safe action
// it resolves to; the renderer then performs only that resolved action against
// trusted, id-bound state. An unknown/hostile id is rejected by the backend.
async function executeIntent(intent, data) {
	if (!intent) return;
	const request = { intent };
	// Bind to the live record's trusted session id when present — never to anything
	// the surface itself supplied.
	if (data?.id) request.sessionId = data.id;
	const response = await invokeTend("tend_execute_intent", request);
	if (!response.ok) {
		console.error("intent rejected:", response.code, response.message);
		return;
	}
	const action = response.data?.action;
	if (action?.kind === "enter-session" && data?.id) {
		await enterSession(data.id);
	} else if (action?.kind === "refresh-board") {
		await loadBoard();
	}
}

// Turn a DOM-free view node into real DOM. textContent-only: untrusted inbox/monitor
// data (PR titles, CI logs) can never inject markup or script.
function mountView(view) {
	if (!view || typeof view.tag !== "string") return null;
	const el = document.createElement(view.tag);
	if (view.class) el.className = view.class;
	if (view.attrs && typeof view.attrs === "object") {
		for (const [key, value] of Object.entries(view.attrs)) el.setAttribute(key, String(value));
	}
	// v2 doc blocks carry untrusted html/diff payloads as DATA FIELDS (never
	// interpreted here). Surface them onto data-* attributes so the doc renderer
	// can mount them through the sanitizer (html) / diff line-rows (diff) — the
	// browser mounter is the only place that ever touches these payloads.
	if (typeof view.htmlMarkup === "string") el.setAttribute("data-html-markup", view.htmlMarkup);
	if (typeof view.diffPatch === "string") el.setAttribute("data-diff-patch", view.diffPatch);
	if (Array.isArray(view.children) && view.children.length) {
		for (const child of view.children) {
			const childEl = mountView(child);
			if (childEl) el.appendChild(childEl);
		}
	} else if (view.text !== undefined) {
		el.textContent = view.text;
	}
	return el;
}

// Render a validated surface (descriptor list) bound to `data` into a fragment.
// On ANY schema violation the whole surface fails soft to an inert placeholder —
// no partially-rendered agent-authored UI. Returns null when there's nothing to draw.
function renderSurface(blocks, data, allowedCategories = ["display", "action"]) {
	if (!Array.isArray(blocks) || blocks.length === 0) return null;
	const check = validateDescriptors(blocks, { allowedCategories, maxNodes: 200, maxDepth: 8 });
	const fragment = document.createDocumentFragment();
	if (!check.ok) {
		const placeholder = document.createElement("div");
		placeholder.className = "vs-invalid";
		placeholder.textContent = "Surface unavailable";
		fragment.appendChild(placeholder);
		console.error("invalid surface descriptors:", check.errors);
		return fragment;
	}
	for (const block of blocks) {
		const el = mountView(buildView(block, data));
		if (el) fragment.appendChild(el);
	}
	// Every action affordance is wired to the intent path — the click sends an
	// allowlisted intent id to the backend; the renderer never holds a command.
	for (const button of fragment.querySelectorAll(".vs-action[data-intent]")) {
		button.addEventListener("click", () => executeIntent(button.dataset.intent, data));
	}
	return fragment;
}

async function operateMonitor(monitorId, action) {
	if (!monitorId || !action) return;
	const labels = { start: "Starting", stop: "Stopping", run: "Running" };
	setConnection(labels[action] ?? "Working");
	const response = action === "run"
		? await runMonitorOnce(monitorId)
		: await invokeTend("tend_monitor_runtime", { action, id: monitorId });
	if (!response.ok) {
		setConnection("Blocked");
		showBoardError(`Couldn’t ${action} monitor ${monitorId}.`, response.code, response.message, () => void loadBoard());
		return;
	}
	setConnection("Live");
	await loadBoard();
}

async function runMonitorOnce(monitorId) {
	const tick = await invokeTend("tend_monitor_runtime", { action: "tick", id: monitorId });
	if (!tick.ok) return tick;
	const dispatch = await invokeTend("tend_monitor_runtime", {
		action: "dispatch",
		id: monitorId,
		force: true,
	});
	if (!dispatch.ok) return dispatch;
	return { ok: true, data: { tick: tick.data, dispatch: dispatch.data } };
}

async function moveSession(sessionId, contextId) {
	if (!sessionId || !contextId) return;
	setConnection("Moving");
	const state = await invokeTend("tend_board_get", boardRequest());
	if (!state.ok) {
		setConnection("Blocked");
		showBoardError("Couldn’t refresh the board before moving the session.", state.code, state.message, () => void loadBoard());
		return;
	}
	const response = await invokeTend("tend_session_move", {
		state: state.data,
		sessionId,
		contextId,
	});
	if (!response.ok) {
		setConnection("Blocked");
		showBoardError(`Couldn’t move session ${sessionId}.`, response.code, response.message, () => void loadBoard());
		return;
	}
	setConnection("Live");
	await loadBoard();
}

// Open a session as a transient view + focus it (a sidebar mention / attention fire /
// deep link). The tile cold-mounts its own live terminal on render. Kept async so the
// deep-link boot path can await a settled attach.
async function enterSession(sessionId) {
	const contextId = ownerContextId(currentBoardState, sessionId);
	if (!contextId) return;
	openTransientSubject({ level: "session", contextId, sessionId });
}

// Find the id of the context that currently owns a session, off a board snapshot.
function ownerContextId(board, sessionId) {
	const contexts = Array.isArray(board?.contexts) ? board.contexts : [];
	for (const context of contexts) {
		const sessions = Array.isArray(context?.sessions) ? context.sessions : [];
		if (sessions.some((entry) => String(entry?.id ?? "") === String(sessionId))) {
			return context.id;
		}
	}
	return null;
}

// Mount a session TILE: wire its header buttons and cold-attach its own live agent
// terminal into the tile's agent mount. Called by renderPane on a session subject.
function mountSessionPane(paneId, node, state) {
	paneSessions.set(paneId, { session: undefined, shellOpen: false, shellBusy: false, surface: "terminal", mount: node });
	// Header buttons scoped to THIS tile.
	node.querySelector('[data-ss="back"]')?.addEventListener("click", () => jumpPaneBack(paneId));
	node.querySelector('[data-ss="exit"]')?.addEventListener("click", () => jumpPaneBack(paneId));
	node.querySelector('[data-ss="close"]')?.addEventListener("click", () => void closeSessionInPane(paneId));
	node.querySelector('[data-ss="toggle-shell"]')?.addEventListener("click", () => void toggleShellTerminal(paneId));
	node.querySelector('[data-ss="toggle-review"]')?.addEventListener("click", () => void toggleSessionSurface(paneId, "review"));
	node.querySelector('[data-ss="toggle-docs"]')?.addEventListener("click", () => void toggleSessionSurface(paneId, "docs"));
	node.querySelector('[data-ss="toggle-fullscreen"]')?.addEventListener("click", () => toggleTerminalFullscreen(paneId));
	renderSessionScreen(paneId, node, state);
	void attachPaneTerminal(paneId, state.sessionId);
}

// Rise a session tile back to its context (back / exit). Detaches this tile's terminal
// (the subject-swap teardown in renderPane) and best-effort detaches the backend.
function jumpPaneBack(paneId) {
	const pane = workspace.panes.find((p) => p.id === paneId);
	const sessionId = pane?.screenState?.sessionId;
	const contextId = pane?.screenState?.contextId;
	void detachPaneSession(paneId, sessionId);
	const target = contextId ? { level: "context", contextId } : { level: "empty" };
	workspace = setPaneScreen(workspace, paneId, target);
	renderWorkspaceChrome();
	renderSidebar();
	syncScreenHash();
}

// Dispose EVERY terminal a tile owns (agent + side shell), close its streams, and drop
// its per-pane session state. The SINGLE teardown path — called on ✕/park/subject-swap/
// pane-close/restore/profile-switch.
function teardownPaneTerminals(paneId) {
	for (const key of [shellKey(paneId), agentKey(paneId)]) {
		closeTerminalEventStream(key);
		disposeTerminal(key);
	}
	paneSessions.delete(paneId);
}

// Cold-attach a tile's agent terminal. Idempotent per tile: a re-render with the same
// subject skips (renderPane only mounts on a real subject change).
async function attachPaneTerminal(paneId, sessionId) {
	const state = paneSessions.get(paneId);
	if (!state) return;
	// Resolve the live session record so the attach carries workspace/profile context.
	const contextId = ownerContextId(currentBoardState, sessionId) ?? workspace.panes.find((p) => p.id === paneId)?.screenState?.contextId;
	const context = contextId ? contextById(contextId) : undefined;
	const sessions = Array.isArray(context?.sessions) ? context.sessions : [];
	const session = sessions.find((entry) => String(entry?.id ?? "") === String(sessionId)) ?? { id: sessionId };
	state.session = session;
	setTerminalState(paneId, "Attaching");
	const key = agentKey(paneId);
	const opts = { paneId, role: AGENT_ROLE, mount: agentMount(paneId) };
	const attached = await invokeTend(
		"tend_session_terminal_attach",
		buildTerminalAttachRequest(session, { ...terminalDimensions(key), role: AGENT_ROLE, terminalId: agentTerminalId(paneId) }),
	);
	if (!attached.ok) {
		setTerminalState(paneId, "Blocked");
		noteSession(paneId, `${attached.code}: ${attached.message}\n`);
		return;
	}
	// The tile may have been re-subjected (closed, or swapped to another session) while we
	// awaited — bail unless this pane still holds THIS session, or the backend PTY leaks.
	if (paneSessions.get(paneId)?.session?.id !== sessionId) {
		if (attached.data?.sessionId) {
			void invokeTend("tend_session_terminal_close", buildTerminalCloseRequest(attached.data));
		}
		return;
	}
	const entry = registerTerminal(key, opts, attached.data);
	ensureTerminalEventStream(attached.data, key);
	if (entry?.term) {
		entry.term.reset();
		if (attached.data.history) entry.term.write(attached.data.history);
		fitPane(key);
		if (workspace.focusedId === paneId) entry.term.focus();
	}
	setTerminalState(paneId, attached.data.status ?? "Attached");
	setConnection("Attached");
}

// Best-effort backend detach for a tile's session (marks it running, records lastPrompt).
// Local teardown already happened via the subject swap; this is bookkeeping.
async function detachPaneSession(paneId, sessionId) {
	if (!sessionId) return;
	const detached = await invokeTend("tend_session_detach", { state: currentBoardState, sessionId });
	if (detached.ok) {
		renderBoard(boardStateFromSessionResult(currentBoardState, detached.data));
	}
	void loadBoard();
}

// Stop the Pi process for a tile's session (the only user action that kills the PTY),
// then rise the tile back to its context.
async function closeSessionInPane(paneId) {
	const agent = terminals.get(agentKey(paneId))?.terminal;
	if (!agent?.sessionId) {
		jumpPaneBack(paneId);
		return;
	}
	await closeShellTerminal(paneId);
	setTerminalState(paneId, "Closing");
	const closed = await invokeTend("tend_session_terminal_close", buildTerminalCloseRequest(agent));
	if (!closed.ok) {
		setTerminalState(paneId, "Blocked");
		noteSession(paneId, `${closed.code}: ${closed.message}\n`);
		return;
	}
	jumpPaneBack(paneId);
}

// --- Side shell terminal (per-tile HUD toggle) ------------------------------
// Opens/closes a SECOND terminal in a tile's session: a login shell in the session
// workspace, with a distinct backend terminalId so it never collides with the agent or
// with another tile's shell. On a remote session the shell runs on the remote host.
async function toggleShellTerminal(paneId) {
	const state = paneSessions.get(paneId);
	if (!state || state.shellBusy) return;
	state.shellBusy = true;
	try {
		if (state.shellOpen) await closeShellTerminal(paneId);
		else await openShellTerminal(paneId);
	} finally {
		state.shellBusy = false;
	}
}

async function openShellTerminal(paneId) {
	const state = paneSessions.get(paneId);
	if (!state || state.shellOpen || !state.session?.id) return;
	state.shellOpen = true;
	setShellToggle(paneId, true);
	const shellMountEl = shellMount(paneId);
	if (shellMountEl) shellMountEl.hidden = false;
	fitPane(agentKey(paneId));
	const key = shellKey(paneId);
	const attached = await invokeTend(
		"tend_session_terminal_attach",
		buildTerminalAttachRequest(state.session, { ...terminalDimensions(key), role: SHELL_ROLE, terminalId: shellTerminalId(paneId) }),
	);
	if (!attached.ok) {
		state.shellOpen = false;
		setShellToggle(paneId, false);
		if (shellMountEl) shellMountEl.hidden = true;
		fitPane(agentKey(paneId));
		noteSession(paneId, `${attached.code}: ${attached.message}\n`);
		return;
	}
	if (!paneSessions.has(paneId)) return;
	const entry = registerTerminal(key, { paneId, role: SHELL_ROLE, mount: shellMountEl }, attached.data);
	ensureTerminalEventStream(attached.data, key);
	if (entry?.term) {
		entry.term.reset();
		if (attached.data.history) entry.term.write(attached.data.history);
		requestAnimationFrame(() => {
			fitPane(key);
			entry.term.focus();
		});
	}
}

async function closeShellTerminal(paneId) {
	const state = paneSessions.get(paneId);
	const key = shellKey(paneId);
	if (!state?.shellOpen && !terminals.has(key)) return;
	if (state) state.shellOpen = false;
	setShellToggle(paneId, false);
	const record = terminals.get(key)?.terminal;
	closeTerminalEventStream(key);
	disposeTerminal(key);
	const shellMountEl = shellMount(paneId);
	if (shellMountEl) shellMountEl.hidden = true;
	requestAnimationFrame(() => fitPane(agentKey(paneId)));
	if (record?.sessionId) {
		await invokeTend("tend_session_terminal_close", buildTerminalCloseRequest(record));
	}
}

function setShellToggle(paneId, on) {
	paneSession(paneId)?.mount?.querySelector?.('[data-ss="toggle-shell"]')?.setAttribute("aria-pressed", on ? "true" : "false");
}

// The DOM mounts for a tile's agent + shell xterms (inside the tile's session panel).
function agentMount(paneId) {
	return paneSession(paneId)?.mount?.querySelector?.(".agent-mount") ?? null;
}
function shellMount(paneId) {
	return paneSession(paneId)?.mount?.querySelector?.(".shell-mount") ?? null;
}

// --- Transport profile (local-first; SSH is a selectable, persisted profile) ---
// Module state (PROFILES_KEY/activeProfile/remoteProfiles) is declared near the
// top of the file so it is initialized before the bootstrap calls run.

function loadProfileStore() {
	try {
		const raw = window.localStorage?.getItem(PROFILES_KEY);
		if (raw) return JSON.parse(raw);
	} catch {
		/* ignore malformed storage */
	}
	return undefined;
}

function persistProfileStore() {
	try {
		window.localStorage?.setItem(PROFILES_KEY, JSON.stringify({ active: activeProfile, remotes: remoteProfiles }));
	} catch {
		/* storage unavailable; profile stays active for this session */
	}
}

function initTransportProfile() {
	const store = loadProfileStore();
	if (store) {
		remoteProfiles = Array.isArray(store.remotes) ? store.remotes.map(resolveProfile).filter(isRemoteProfile) : [];
		activeProfile = resolveProfile(store.active);
	}
	// Keep the selector and the active profile in sync: a stored active remote must
	// appear in the list or the dropdown would show "Local" while requests still
	// route remote.
	if (isRemoteProfile(activeProfile) && !remoteProfiles.some((profile) => profile.target === activeProfile.target)) {
		remoteProfiles = [...remoteProfiles, activeProfile];
	}
	profileDropdown = createCustomDropdown({
		trigger: profileTrigger,
		menu: profileMenu,
		staticLabel: "Profile",
		onSelect: (value) => selectProfileByTarget(value),
	});
	// The trailing actions are contextual, so renderProfileSelector sets them on
	// every render: "+ Add remote…" is always present; "Set up remote" appears only
	// while a remote profile is active (it provisions that devbox).
	renderProfileSelector();
}

// A small terminal/host glyph for each list row (matches the app's line-icon look).
const REMOTE_HOST_ICON =
	'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M7 9l3 2.5L7 14"/><path d="M13 14.5h4"/></svg>';

// ---- Add-remote modal (list-first; manual entry is a second step) ----

// Open the modal on its default list step and (lazily) load ~/.ssh/config hosts.
// Focus lands on the close button immediately (so it is contained during the
// async scan), then renderRemoteHosts moves it onto the first host row.
function openRemoteModal() {
	if (!remoteModal) return;
	showListStep();
	remoteModal.hidden = false;
	remoteClose?.focus();
	void loadRemoteHosts();
}

// Keep Tab focus inside the dialog (role=dialog/aria-modal announces modality but
// does not enforce containment). Cycles among the visible, enabled controls.
function remoteFocusables() {
	return [...remoteModal.querySelectorAll("button:not([disabled]), input:not([disabled]), [data-remote-host-row]")].filter(
		(el) => el.offsetParent !== null,
	);
}

function closeRemoteModal() {
	if (!remoteModal) return;
	remoteModal.hidden = true;
	selectedRemoteHost = "";
	remoteManualView.reset();
}

// The list is the default; "Add manually" reveals the manual form and its Cancel
// returns here.
function showListStep() {
	remoteManualView.hidden = true;
	remoteListView.hidden = false;
}

function showManualStep() {
	remoteListView.hidden = true;
	remoteManualView.hidden = false;
	remoteManualName.focus();
}

// The host list always comes from the LOCAL machine: "Add remote" is configured
// from the operator's own ~/.ssh/config, so this read is intentionally NOT
// transport-routed (the ssh_hosts backend reads $HOME/.ssh/config). Successful
// results are cached for the renderer's lifetime; the rescan button passes
// { force: true } to refetch after the user edits their config. A failed scan is
// surfaced (not masked as "no hosts") and leaves the cache untouched so the next
// open/rescan retries; the spinner always clears via finally.
async function loadRemoteHosts({ force = false } = {}) {
	if (!remoteHostList) return;
	if (!force && Array.isArray(remoteHostsCache)) {
		renderRemoteHosts(remoteHostsCache);
		return;
	}
	selectedRemoteHost = "";
	updateAddSelectedState();
	renderRemoteHostsMessage("Scanning ~/.ssh/config…");
	// Spin the rescan glyph while loading (was `.remote-icon-btn.is-spinning`).
	remoteRescan?.classList.add("animate-[spin_0.8s_linear_infinite]");
	try {
		const response = await invokeTend("tend_ssh_hosts", {});
		if (response?.ok && Array.isArray(response.data?.hosts)) {
			remoteHostsCache = response.data.hosts;
			renderRemoteHosts(remoteHostsCache);
		} else {
			console.error("tend_ssh_hosts failed:", response?.code, response?.message);
			renderRemoteHostsMessage("Couldn’t read ~/.ssh/config — try rescan or “Add manually”.");
		}
	} catch (error) {
		console.error("tend_ssh_hosts threw:", error);
		renderRemoteHostsMessage("Couldn’t read ~/.ssh/config — try rescan or “Add manually”.");
	} finally {
		remoteRescan?.classList.remove("animate-[spin_0.8s_linear_infinite]");
	}
}

// Render the list step. Each host is { host, hostname? }; the row's value is the
// alias, so picking it inherits that host's config (user/port/identity).
function renderRemoteHosts(hosts) {
	selectedRemoteHost = "";
	updateAddSelectedState();
	if (!hosts.length) {
		renderRemoteHostsMessage("No hosts in ~/.ssh/config — use “Add manually”.");
		if (!remoteModal.hidden) remoteAddManual?.focus();
		return;
	}
	remoteHostList.replaceChildren(...hosts.map((entry) => remoteHostRow(entry)));
	// Land keyboard focus on the first host so the list is operable without a blind Tab.
	if (!remoteModal.hidden && !remoteListView.hidden) {
		remoteHostList.querySelector("[data-remote-host-row]")?.focus();
	}
}

function renderRemoteHostsMessage(text) {
	const li = document.createElement("li");
	li.className = REMOTE_HOST_EMPTY;
	li.textContent = text;
	remoteHostList.replaceChildren(li);
}

function remoteHostRow(entry) {
	const host = typeof entry === "string" ? entry : entry?.host ?? "";
	const hostname = entry && typeof entry === "object" ? entry.hostname : undefined;
	const li = document.createElement("li");
	li.className = REMOTE_HOST_ROW;
	li.dataset.remoteHostRow = ""; // logic hook (was the `.remote-host-row` selector)
	li.setAttribute("role", "option");
	li.setAttribute("aria-selected", "false");
	li.tabIndex = 0;
	li.dataset.host = host;

	const icon = document.createElement("span");
	icon.className = REMOTE_HOST_ICON_CLASS;
	icon.innerHTML = REMOTE_HOST_ICON;

	const meta = document.createElement("span");
	meta.className = REMOTE_HOST_META;
	const name = document.createElement("span");
	name.className = REMOTE_HOST_NAME;
	name.textContent = host;
	meta.append(name);
	// Show the resolved address as a subtitle, like Codex — but only when it adds
	// information (skip when HostName just repeats the alias).
	if (hostname && hostname !== host) {
		const sub = document.createElement("span");
		sub.className = REMOTE_HOST_SUB;
		sub.textContent = hostname;
		meta.append(sub);
	}

	const radio = document.createElement("span");
	radio.className = REMOTE_HOST_RADIO;
	radio.setAttribute("aria-hidden", "true");

	li.append(icon, meta, radio);
	const choose = () => selectRemoteHost(host);
	li.addEventListener("click", choose);
	li.addEventListener("keydown", (event) => {
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			choose();
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const rows = [...remoteHostList.querySelectorAll("[data-remote-host-row]")];
			const index = rows.indexOf(li);
			const next = event.key === "ArrowDown" ? index + 1 : index - 1;
			rows[(next + rows.length) % rows.length]?.focus();
		}
	});
	return li;
}

// Single-select: highlight the chosen row and enable "Add".
function selectRemoteHost(host) {
	if (!host) return;
	selectedRemoteHost = host;
	for (const row of remoteHostList.querySelectorAll("[data-remote-host-row]")) {
		row.setAttribute("aria-selected", row.dataset.host === host ? "true" : "false");
	}
	updateAddSelectedState();
}

function updateAddSelectedState() {
	if (remoteAddSelected) remoteAddSelected.disabled = !selectedRemoteHost;
}

// Add the highlighted config host. The alias IS the ssh target, so the host's
// own config (user/port/identity) applies automatically — no manual fields needed.
function commitSelectedHost() {
	if (!selectedRemoteHost) return;
	if (addRemoteProfile({ target: selectedRemoteHost })) closeRemoteModal();
}

// Manual second step: a free-form target (plus optional display name + remote
// state dir) for a host that is not in ~/.ssh/config.
function submitManualRemote(event) {
	event.preventDefault();
	const added = addRemoteProfile({
		name: remoteManualName.value.trim(),
		target: remoteManualTarget.value.trim(),
		remoteStateDir: remoteManualState.value.trim(),
		mux: remoteManualZellij?.checked ? "zellij" : "tmux",
	});
	if (added) closeRemoteModal();
}

// ---- New-context flow (scaffold a recipe, then open a primed authoring session) ----

// Derive a storage-safe context id from the user's name. The CLI requires the id
// to already be storage-safe (lowercase, digits, single hyphens, no edges).
function slugifyContextId(name) {
	return name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 40)
		.replace(/-+$/g, "");
}

function openContextModal() {
	if (!contextModal) return;
	contextFlowToken += 1;
	contextForm.reset();
	contextIdHint.textContent = "";
	setContextState("");
	selectedContextModel = "";
	contextModelDropdown?.setSelected("");
	void loadContextModels();
	contextCreateButton.disabled = false;
	contextModal.hidden = false;
	contextNameInput.focus();
}

// Lazily fetch pi's model list (once per renderer lifetime) and populate the
// picker, keeping the "Default" option on top and the current selection intact.
// Degrades silently to just "Default" if pi can't be listed.
async function loadContextModels() {
	if (!contextModelDropdown || contextModelsLoaded) return;
	contextModelsLoaded = true;
	const response = await invokeTend("tend_models", {});
	const models = response?.ok && Array.isArray(response.data?.models) ? response.data.models : [];
	if (!models.length) {
		// Allow a retry on the next open; keep just the Default option.
		contextModelsLoaded = false;
		if (!response?.ok) console.error("tend_models failed:", response?.code, response?.message);
		return;
	}
	const options = [
		CONTEXT_MODEL_DEFAULT_OPTION,
		...models.map((model) => ({ value: model.id, label: formatModelLabel(model.id) })),
	];
	contextModelDropdown.setOptions(options, selectedContextModel);
}

function closeContextModal() {
	if (!contextModal) return;
	contextFlowToken += 1;
	contextModal.hidden = true;
}

function setContextState(text) {
	if (contextStateLabel) contextStateLabel.textContent = text;
}

// Visible, enabled controls in the context modal, for the Tab focus-trap.
function contextFocusables() {
	return [...contextModal.querySelectorAll("button:not([disabled]), input:not([disabled]), textarea:not([disabled])")].filter(
		(el) => el.offsetParent !== null,
	);
}

// The authoring instruction prepended to the user's description. MUST be a single
// line — the --prompt CLI arg rejects newlines — so the description's whitespace
// is collapsed too. Tweak this wording to change how the context greets the user.
function contextAuthoringPrompt(name, id, description) {
	const intent = description.replace(/\s+/g, " ").trim();
	return (
		`You are authoring a new Context named "${name}" (id "${id}"): a starter recipe was just scaffolded and synced to the board. ` +
		`A context is a durable agent context defined by a recipe file that calls defineContext({...}) and controls the context's behavior, board sections, inboxes (connections to outside systems), and monitors (automation). ` +
		`Find and read this context's recipe file, then implement it. ` +
		`FIRST, briefly interview me to make the scope and spec clear — the context's purpose, whether it runs manually or automatically, what it should do each run, and any inboxes/monitors it needs; ask focused questions and don't assume. ` +
		`THEN edit the recipe to match what we agree, run \`/tend plan ${id}\` to validate and \`/tend sync ${id}\` to materialize it, and explain what you changed. ` +
		`My initial description of what I want from this context: "${intent}"`
	);
}

// Scaffold the recipe (+sync), then open a primed session on the new context. If
// the session fails to start the context still exists, so we refresh the board and
// tell the user they can enter it there.
async function submitNewContext(event) {
	event.preventDefault();
	const name = contextNameInput.value.trim();
	const id = slugifyContextId(name);
	const intent = contextIntentInput.value.trim();
	if (!id) {
		setContextState("Pick a name with at least one letter or number.");
		return;
	}
	if (!intent) {
		setContextState("Describe what this context should do.");
		contextIntentInput.focus();
		return;
	}
	// Claim this run. If the modal is later dismissed (or re-submitted), the token
	// changes and the checks below abandon this run's remaining side effects.
	const token = (contextFlowToken += 1);
	contextCreateButton.disabled = true;
	setContextState("Creating context…");

	try {
		const scaffoldRequest = { id, name };
		if (selectedContextModel) scaffoldRequest.model = selectedContextModel;
		const scaffolded = await invokeTend("tend_scaffold", scaffoldRequest);
		if (token !== contextFlowToken) return;
		if (!scaffolded.ok) {
			setContextState(`Couldn't create context: ${scaffolded.message ?? scaffolded.code ?? "unknown error"}`);
			contextCreateButton.disabled = false;
			console.error("tend_scaffold failed:", scaffolded.code, scaffolded.message);
			return;
		}

		// Hot-reload the board so the new context appears immediately — no manual
		// Refresh — whether or not the follow-up authoring session opens.
		await loadBoard();
		if (token !== contextFlowToken) return;

		setContextState("Opening session…");
		const startRequest = {
			contextId: id,
			forceNew: true,
			branch: "main",
			name,
			prompt: contextAuthoringPrompt(name, id, intent),
		};
		if (selectedContextModel) startRequest.model = selectedContextModel;
		const started = await invokeTend("tend_working_session_start", startRequest);
		if (token !== contextFlowToken) return;
		if (!started.ok || !started.data?.session?.id) {
			// The context exists and the board already shows it (loadBoard above), so
			// close out instead of offering a Create retry that would only hit
			// "already exists". The session can be started from the board.
			console.error("new-context session start failed:", started.code, started.message);
			closeContextModal();
			return;
		}
		closeContextModal();
		await enterSession(started.data.session.id);
	} catch (error) {
		if (token !== contextFlowToken) return;
		setContextState(`Couldn't create context: ${String(error?.message ?? error)}`);
		contextCreateButton.disabled = false;
		console.error("new-context flow threw:", error);
	}
}

function selectProfileByTarget(target) {
	activeProfile = target
		? (remoteProfiles.find((profile) => profile.target === target) ?? { kind: "local" })
		: { kind: "local" };
	persistProfileStore();
	renderProfileSelector();
	void activateProfile();
}

function addRemoteProfile(raw) {
	const profile = resolveProfile(raw);
	if (!isRemoteProfile(profile)) return false;
	remoteProfiles = [...remoteProfiles.filter((existing) => existing.target !== profile.target), profile];
	activeProfile = profile;
	persistProfileStore();
	renderProfileSelector();
	void activateProfile();
	return true;
}

// On selecting a remote profile, probe the connection FIRST so a bad host key /
// auth / unreachable host surfaces as a clear reason in the status pill before
// the board even loads — and the probe warms the SSH master the board reuses.
// Local needs no probe. On probe failure we stop short of loadBoard so the
// classified reason stays visible instead of a generic "Offline".
async function activateProfile() {
	const token = ++boardLoadToken;
	// A profile switch invalidates the running feed (its cursor + tail belong to the
	// old profile's journal). Tear it down before the new board loads; loadBoard
	// restarts it against the new profile.
	stopJournalFeed();
	// 024 slice 5 → 025: each profile keeps its own tile arrangement + homes — the old
	// one is already persisted (every mutation saves), adopt the new one. No-op when the
	// profile key is unchanged (boot re-activation, reconnects).
	adoptWorkspaceForProfile();
	const remote = isRemoteProfile(activeProfile);
	// A profile switch resets the poll backoff and the transport reducer: local
	// clears it entirely; remote enters the probing (connecting) state.
	boardPollFailures = 0;
	setTransportState(reduceTransport(transportState, { type: "profileSelected", isRemote: remote }));
	if (remote) {
		setConnection("Connecting");
		showBoardOverlay("loading", `Connecting to ${profileLabel(activeProfile)}…`);
		const request = {};
		const result = await invokeTend("tend_ssh_connect", request);
		// A newer profile selection superseded this connect — drop it.
		if (token !== boardLoadToken) return;
		if (!result.ok) {
			// Feed the probe failure through the reducer so the pill/overlay agree: a
			// reconnectable code becomes Reconnecting (with a scheduled re-probe); a
			// terminal one (auth/host-key/unknown) becomes Offline with the reason.
			setTransportState(reduceTransport(transportState, { type: "probeFailed", code: result.code, now: Date.now() }));
			showBoardError(
				`Couldn’t connect to ${profileLabel(activeProfile)}.`,
				result.code,
				result.message,
				() => void activateProfile(),
			);
			return;
		}
		setTransportState(reduceTransport(transportState, { type: "probeOk" }));
	} else {
		showBoardOverlay("loading", "Loading contexts…");
	}
	await loadBoard(token);
}

// Explicit "Set up remote": provision the tend CLI onto the active remote devbox
// (and migrate any legacy pre-rename contexts state) via the tend_provision_remote native
// command. It runs over the SAME transport the board uses — invokeTend stamps the
// active profile's ssh target onto the request, so provisioning reuses the
// profile's auth (no parallel ssh). Provisioning is never automatic; it only runs
// from this menu action. On success the board reloads (the freshly-installed CLI
// now answers `tend board`); on failure the classified reason stays on the overlay.
async function setupRemote() {
	if (!isRemoteProfile(activeProfile)) return;
	const profileText = profileLabel(activeProfile);
	const token = ++boardLoadToken;
	setConnection("Connecting");
	showBoardOverlay("loading", formatProvisionProgress(profileText));
	let result;
	try {
		result = await invokeTend(PROVISION_COMMAND, {});
	} catch (error) {
		result = { ok: false, code: "TRANSPORT_ERROR", message: String(error?.message ?? error) };
	}
	// A newer profile selection / load superseded this provision — drop its result.
	if (token !== boardLoadToken) return;
	if (!result?.ok) {
		setConnection("Offline");
		const failure = formatProvisionFailure(result, profileText);
		showBoardError(failure.headline, failure.code, failure.detail, () => void setupRemote());
		return;
	}
	// Surface the summary briefly, then reload the board off the now-provisioned
	// remote (loadBoard reconciles the overlay with the real board state).
	const summary = formatProvisionSummary(result.data, profileText);
	showBoardOverlay("loading", [summary.headline, ...summary.lines].join("\n"));
	await loadBoard(token);
}

// Drive the shared custom dropdown. "+ Add remote…" is always the trailing action;
// "Set up remote" is added contextually while a remote profile is active (see the
// setActions call below). selectProfileByTarget/addRemoteProfile/activeProfile
// logic is unchanged.
function renderProfileSelector() {
	if (!profileDropdown) return;
	const activeTarget = isRemoteProfile(activeProfile) ? activeProfile.target : "";
	const options = [
		{ value: "", label: "Local" },
		...remoteProfiles.map((profile) => ({ value: profile.target, label: profileLabel(profile) })),
	];
	profileDropdown.setOptions(options, activeTarget);
	// "Set up remote" is only meaningful for a remote (ssh) profile — it provisions
	// the CURRENTLY active devbox — so it is present only when one is selected.
	const actions = [{ label: "+ Add remote…", onSelect: () => openRemoteModal() }];
	if (isRemoteProfile(activeProfile)) {
		actions.push({ label: "Set up remote", onSelect: () => void setupRemote() });
	}
	profileDropdown.setActions(actions);
}

function currentStateDir() {
	return currentBoardState?.stateDir ?? activeProfile.stateDir;
}

function boardRequest() {
	const request = {};
	return request;
}

async function writeTerminalData(key, data) {
	const record = terminals.get(key)?.terminal;
	if (!record?.sessionId) {
		return { ok: false, code: "TERMINAL_DETACHED", message: "No attached Pi session" };
	}
	return invokeTend("tend_session_terminal_write", buildTerminalWriteRequest(record, data));
}

async function resizeTerminalSession(key, dimensions) {
	const record = terminals.get(key)?.terminal;
	if (!record?.sessionId) return;
	await invokeTend(
		"tend_session_terminal_resize",
		buildTerminalResizeRequest(record, dimensions),
	);
}

// Desktop terminal output arrives on one global Tauri event; browser output
// arrives per-terminal over SSE (opened lazily in ensureTerminalEventStream when
// a terminal is attached). Both paths end in the same handleTerminalEvent call,
// so interpretTerminalEvent / xterm write are untouched.
async function startTerminalEventListener() {
	const listen = window.__TAURI__?.event?.listen;
	if (typeof listen !== "function") return; // serve transport uses EventSource
	try {
		await listen(TERMINAL_OUTPUT_EVENT, (event) => {
			handleTerminalEvent(event.payload);
		});
	} catch {
		/* one global listener; a per-tile status is set on attach */
	}
}

// Open (or re-open) the SSE stream for one terminal under the serve transport. Keyed by
// the terminal KEY (agent:<paneId> / shell:<paneId>) so every live tile owns its own
// stream. EventSource auto-reconnects; on a reconnect gap, re-attach replays history.
function ensureTerminalEventStream(terminal, key) {
	const serve = window.__TEND_SERVE__;
	if (!serve || !terminal?.sessionId || !key) return;
	closeTerminalEventStream(key);
	const source = new EventSource(serveEventStreamUrl(serve, terminal));
	source.addEventListener(TERMINAL_OUTPUT_EVENT, (event) => {
		handleTerminalEvent(parseServeEventData(event.data));
	});
	const entry = terminals.get(key);
	if (entry?.role === AGENT_ROLE) {
		source.onerror = () => setTerminalState(entry.paneId, "Events reconnecting");
	}
	eventSources.set(key, source);
}

function closeTerminalEventStream(key) {
	if (key === undefined) {
		for (const [id] of eventSources) closeTerminalEventStream(id);
		return;
	}
	const source = eventSources.get(key);
	if (source) {
		source.close();
		eventSources.delete(key);
	}
}

function handleTerminalEvent(payload) {
	// Route by the payload's terminalId to the owning terminal so every tile's agent +
	// side shell streams stay isolated.
	const { terminalId: key, action } = routeTerminalEvent(payload, terminals);
	const entry = terminals.get(key);
	if (!entry) return;
	if (action.kind === "output") {
		entry.term?.write(action.data);
		return;
	}
	if (action.kind === "status") {
		// A shell exit closes its side pane silently; an agent exit updates the tile pill.
		if (entry.role === SHELL_ROLE) {
			void closeShellTerminal(entry.paneId);
			return;
		}
		setTerminalState(entry.paneId, action.status);
		return;
	}
	if (action.kind === "error") {
		if (entry.role !== SHELL_ROLE) setTerminalState(entry.paneId, "error");
		noteSession(entry.paneId, `${action.message}\n`);
	}
}

// Build the xterm for one terminal KEY, mounting it into `mountEl` and wiring its
// input/resize to the backend terminalId. Returns the registry entry (creating a bare
// one so attach can fill in `.terminal`). paneId + role ride on the entry so output
// routing and status updates address the right tile.
function ensurePane(key, { paneId, role, mount }) {
	const existing = terminals.get(key);
	if (existing?.term) return existing;
	if (!mount) return existing;
	const TerminalCtor = window.Terminal;
	if (typeof TerminalCtor !== "function") {
		setTerminalState(paneId, "Blocked");
		noteSession(paneId, "terminal unavailable: xterm assets failed to load\n");
		return undefined;
	}
	// The terminal CHROME (background/foreground/cursor/selection) is derived from the
	// app's --term-* CSS tokens at construction (terminalChromeTheme), so xterm stays
	// welded to the active theme's always-dark terminal well with zero hardcoded chrome
	// hex. The 16-color ANSI palette below is terminal CONTENT (not app chrome).
	const rootStyle = getComputedStyle(document.documentElement);
	const token = (value, fallback) => (value.trim() || fallback);
	const term = new TerminalCtor({
		convertEol: false,
		cursorBlink: true,
		fontFamily: token(rootStyle.getPropertyValue("--mono"), 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'),
		fontSize: 13,
		scrollback: 5000,
		theme: {
			...terminalChromeTheme(),
			black: "#1c1c1e",
			red: "#e88a8a",
			green: "#7fcf97",
			yellow: "#e7c372",
			blue: "#7f9fdc",
			magenta: "#b69ae0",
			cyan: "#6cc2bb",
			white: "#c9c9cd",
			brightBlack: "#6a6a70",
			brightRed: "#f3a8a8",
			brightGreen: "#9fe0b1",
			brightYellow: "#f2d68f",
			brightBlue: "#9fb8ea",
			brightMagenta: "#cdb8ee",
			brightCyan: "#8fd6cf",
			brightWhite: "#f2f2f4",
		},
	});
	let fitAddon;
	const FitCtor = window.FitAddon?.FitAddon;
	if (typeof FitCtor === "function") {
		fitAddon = new FitCtor();
		term.loadAddon(fitAddon);
	}
	term.open(mount);
	term.onData((data) => {
		writeTerminalData(key, data).then((sent) => {
			if (sent && !sent.ok && role === AGENT_ROLE) {
				setTerminalState(paneId, "Blocked");
				noteSession(paneId, `${sent.code}: ${sent.message}\n`);
			}
		});
		// Typing into a transient tile's terminal promotes it (real interaction).
		if (role === AGENT_ROLE && homes.transientPaneId === paneId) {
			homes = promotePane(homes, workspace, paneId);
			renderWorkspaceChrome();
			renderSidebar();
		}
	});
	term.onResize((size) => resizeTerminalSession(key, size));
	const entry = { ...(existing ?? {}), term, fitAddon, terminal: existing?.terminal, paneId, role, mount };
	terminals.set(key, entry);
	if (typeof ResizeObserver === "function") {
		entry.resizeObserver = new ResizeObserver(() => fitPane(key));
		entry.resizeObserver.observe(mount);
	}
	return entry;
}

// Record the attach response for a terminal KEY, creating its xterm on demand. The
// record's real terminalId (which may be the mock's "term-1") is what routing matches on.
function registerTerminal(key, opts, attachData) {
	const entry = ensurePane(key, opts) ?? terminals.get(key);
	if (entry) {
		entry.terminal = attachData;
		terminals.set(key, entry);
	}
	return entry;
}

function disposeTerminal(key) {
	const entry = terminals.get(key);
	if (!entry) return;
	entry.resizeObserver?.disconnect();
	try {
		entry.term?.dispose();
	} catch {
		/* already gone */
	}
	terminals.delete(key);
}

function fitPane(key) {
	const fitAddon = terminals.get(key)?.fitAddon;
	if (!fitAddon) return;
	try {
		fitAddon.fit();
	} catch {
		/* container not measurable yet */
	}
}

function terminalDimensions(key) {
	const term = key ? terminals.get(key)?.term : undefined;
	if (term && term.cols && term.rows) return { cols: term.cols, rows: term.rows };
	return {};
}

function noteSession(paneId, text) {
	const notice = paneSession(paneId)?.mount?.querySelector?.('[data-ss="notice"]');
	if (!notice) return;
	notice.textContent = `${notice.textContent}${text}`.slice(-4000);
	notice.scrollTop = notice.scrollHeight;
}

// ===========================================================================
// Bidirectional surfaces — Review panel + Docs panel (reimagine slices 9-11,
// locked plan Specs B + D). Agent content is UNTRUSTED: every render is inert
// (textContent / the view-markup sanitizer); no renderer-supplied command
// strings — feedback/decide requests carry ids + data only; only the focused
// (locally attached) session is addressable (sessionId comes from the attached
// session, never from doc content).
// ===========================================================================

// --- Panel swap: one of terminal / review / docs occupies the session region ---
// Toggling a panel SWAPS the terminals region for it (terminal stays attached
// underneath — display:none — so re-showing is instant and its PTY never dies).
// On return to the terminal we re-fit xterm, the exact shell-toggle discipline.
async function toggleSessionSurface(paneId, surface) {
	const state = paneSession(paneId);
	if (!state) return;
	// Clicking the active panel's toggle a second time returns to the terminal.
	if (state.surface === surface) {
		setSessionSurface(paneId, "terminal");
		return;
	}
	setSessionSurface(paneId, surface);
	if (surface === "review") await renderReviewPanel(paneId);
	else if (surface === "docs") await renderDocsPanel(paneId);
}

function setSessionSurface(paneId, surface) {
	const state = paneSession(paneId);
	if (!state) return;
	state.surface = surface;
	const node = state.mount;
	const showTerminal = surface === "terminal";
	const terminalsEl = node?.querySelector?.('[data-ss="terminals"]');
	const reviewEl = node?.querySelector?.('[data-ss="review"]');
	const docsEl = node?.querySelector?.('[data-ss="docs"]');
	if (terminalsEl) terminalsEl.hidden = !showTerminal;
	if (reviewEl) reviewEl.hidden = surface !== "review";
	if (docsEl) docsEl.hidden = surface !== "docs";
	node?.querySelector?.('[data-ss="toggle-review"]')?.setAttribute("aria-pressed", surface === "review" ? "true" : "false");
	node?.querySelector?.('[data-ss="toggle-docs"]')?.setAttribute("aria-pressed", surface === "docs" ? "true" : "false");
	if (showTerminal) {
		fitPane(agentKey(paneId));
		if (state.shellOpen) fitPane(shellKey(paneId));
		terminals.get(agentKey(paneId))?.term?.focus();
	}
}

// --- Draft ledger (shared by the Review + Docs surfaces) --------------------
// localStorage key `tend-review-drafts:<sessionId>` → { [scope]: DraftItem[] }.
// A "scope" is the diffHash for review drafts and `doc:<docId>` for doc drafts,
// so a changed diff (or a different doc) never mixes drafts, and a stale review
// snapshot never loses the text the user already typed.
function draftStorageKey(sessionId) {
	return `tend-review-drafts:${sessionId}`;
}

function readDraftStore(sessionId) {
	if (!sessionId) return {};
	try {
		const raw = window.localStorage?.getItem(draftStorageKey(sessionId));
		const parsed = raw ? JSON.parse(raw) : null;
		return parsed && typeof parsed === "object" ? parsed : {};
	} catch {
		return {};
	}
}

function writeDraftStore(sessionId, store) {
	if (!sessionId) return;
	try {
		window.localStorage?.setItem(draftStorageKey(sessionId), JSON.stringify(store));
	} catch {
		/* storage full / unavailable — drafts are best-effort, never fatal */
	}
}

function loadDrafts(sessionId, scope) {
	const list = readDraftStore(sessionId)[scope];
	return Array.isArray(list) ? list : [];
}

function saveDrafts(sessionId, scope, drafts) {
	const store = readDraftStore(sessionId);
	if (drafts.length === 0) delete store[scope];
	else store[scope] = drafts;
	writeDraftStore(sessionId, store);
}

function clearDrafts(sessionId, scope) {
	saveDrafts(sessionId, scope, []);
}

// A monotonic-enough local id for a draft item (never leaves the renderer as a
// command — anchors + text are the only meaningful payload).
let draftSeq = 0;
function nextDraftId(prefix) {
	draftSeq += 1;
	return `${prefix}-${Date.now().toString(36)}-${draftSeq}`;
}

// --- Review/Docs surface utilities (ticket 026) -----------------------------
// The bidirectional surfaces (Spec B/D) built their DOM through el()/button() with
// `.review-*`/`.docs-*` class names; those base rules migrated to these utility
// helpers. The panel roots keep their `data-ss` hooks (the template owns their scroll
// geometry); everything below is inner content. RV_BTN is the shared surface button
// (was the big `.review-refresh, .docs-refresh, …` group); tone variants layer on top.
const RV_BTN =
	"border border-border-strong bg-transparent text-muted-foreground py-1 px-[10px] rounded-sm cursor-pointer text-sm hover:text-text hover:border-border";
const RV_BTN_APPROVE = `${RV_BTN} text-ok border-green-7`;
const RV_BTN_REJECT = `${RV_BTN} text-bad border-red-7`;
// The tab pressed-state (was `.review-tab[aria-pressed="true"]`) via the aria variant.
const RV_TAB = `${RV_BTN} aria-pressed:bg-blue-3 aria-pressed:text-text aria-pressed:border-transparent`;
// Send buttons additionally dim when disabled (was `.review-send:disabled`).
const RV_BTN_SEND = `${RV_BTN} disabled:opacity-40 disabled:cursor-default`;
// The sticky surface header (was `.review-header, .docs-header`).
const RV_HEADER =
	"flex items-center justify-between gap-[10px] pb-[10px] sticky top-0 bg-term-bg z-[2]";
// The header title (was `.review-title`).
const RV_TITLE = "text-base font-semibold";
// The sticky bottom footer (was `.review-footer`).
const RV_FOOTER =
	"flex items-center justify-between gap-[10px] pt-[10px] px-0 pb-1 sticky bottom-0 bg-term-bg mt-[6px]";
// A diff file container (was `.review-file`).
const RV_FILE = "border border-border rounded-md overflow-hidden";
// A diff file header (was `.review-file-header`): sticky mono strip.
const RV_FILE_HEADER =
	"flex items-center justify-between gap-[10px] py-[6px] px-[10px] bg-input-bg sticky top-[44px] z-[1] font-mono text-sm";
// A diff file path (was `.review-file-path`).
const RV_FILE_PATH = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap font-mono";
// The diff pane wrapper (was `.review-diff-pane`).
const RV_DIFF_PANE = "grid gap-[14px] min-w-0";
// A review message line (was `.review-message`; the tone is applied per data-variant
// in reviewMessage() now — the base is muted).
const RV_MESSAGE = "text-muted-foreground py-2 whitespace-pre-wrap";
// A diff line (was `.review-line`): a 3-col mono grid (old gutter, new gutter, content).
const RV_LINE = "grid grid-cols-[48px_48px_minmax(0,1fr)] font-mono text-sm leading-[1.5] whitespace-pre-wrap break-words";
// The per-kind line background (was `.review-line[data-kind=…]`): add=green, remove=red,
// hunk=blue wash + accent text; a context line is untinted.
const RV_LINE_TONE = (kind) =>
	kind === "add" ? "bg-green-3" : kind === "remove" ? "bg-red-3" : kind === "hunk" ? "bg-blue-3 text-accent" : "";
// A line-number gutter (was `.review-gutter`): faint, right-aligned, unselectable.
const RV_GUTTER = "text-faint text-right px-2 select-none";
// The draft-chips holder under a line (was `.review-line-drafts`). data-rv="line-drafts"
// is the removal hook (renderDocBlockDrafts / editDraft anchor off it).
const RV_LINE_DRAFTS = "grid gap-1 mt-1 mb-1 ml-[96px]";
// A draft chip (was `.review-draft-chip`): a bordered pill with an accent left edge;
// a sent chip switches the edge to green + dims (was `.review-draft-chip.is-sent`).
const RV_DRAFT_CHIP =
	"flex items-center gap-2 border border-border border-l-2 border-l-accent bg-input-bg rounded py-[6px] px-2";
const RV_DRAFT_CHIP_SENT = "border-l-ok opacity-70";
// A local comment composer (was `.review-composer`). data-rv="composer" is the "one per
// row" removal hook (openLineComposer / openDocComposer query it).
const RV_COMPOSER =
	"border border-border-strong rounded-md bg-input-bg p-2 my-1 ml-[96px] grid gap-[6px]";
const RV_COMPOSER_INPUT =
	"border border-border bg-term-bg text-text rounded py-[6px] px-2 font-mono text-sm resize-y";
// A doc card (was `.docs-card`): a padded bordered stack, one per .pi/docs/*.json.
const DOCS_CARD = "border border-border rounded-lg p-3 mb-[14px] grid gap-2";
// A doc question form (was `.docs-question-form`; the shared `.vs-question-form` class is
// KEPT — renderDocSurface queries it — alongside these utilities). is-answered dims it.
const DOCS_QFORM = "border border-border-strong rounded-md p-[10px] grid gap-[10px]";
// A single question (was `.docs-question`) + its label (was `.docs-question-label`).
const DOCS_QUESTION = "grid gap-[6px]";
// An option row (was `.docs-option`): baseline-aligned input + label.
const DOCS_OPTION = "flex items-baseline gap-2 cursor-pointer";
// The doc-block comment affordance (was `.docs-block-comment`): hover-revealed on the
// commentable block. The reveal keys off `group-hover`/`group-focus-within` now (the
// block becomes `group/docblk` via DOCS_COMMENTABLE).
const DOCS_BLOCK_COMMENT = `${RV_BTN} opacity-0 mt-[6px] transition-opacity group-hover/docblk:opacity-100 group-focus-within/docblk:opacity-100`;
// The commentable wrapper (was `.docs-commentable`): relative anchor + hover group.
const DOCS_COMMENTABLE = "group/docblk relative";

// Per-TILE live state lives on paneSession(paneId).reviewState: the last snapshot's
// sources + the diffHash the current drafts were made against, so a Refresh that moves
// the diff can flag stale drafts instead of silently rebasing them. The panel node is
// the tile's own [data-ss="review"].
function reviewPanelNode(paneId) {
	return paneSession(paneId)?.mount?.querySelector?.('[data-ss="review"]') ?? null;
}

async function renderReviewPanel(paneId) {
	const state = paneSession(paneId);
	const panel = reviewPanelNode(paneId);
	const session = state?.session;
	const sessionId = session?.id;
	if (!panel || !sessionId || !session) return;
	panel.replaceChildren(reviewMessage("Loading review…", "loading"));
	const baseRef = state.reviewState?.baseRef;
	const request = { sessionId };
	if (baseRef) request.baseRef = baseRef;
	const response = await invokeTend("tend_session_review_snapshot", request);
	if (!response.ok) {
		panel.replaceChildren(
			reviewMessage(`${response.code ?? "ERROR"}: ${response.message ?? "review snapshot failed"}`, "error"),
		);
		return;
	}
	const sources = Array.isArray(response.data?.preview?.sources) ? response.data.preview.sources : [];
	state.reviewState = {
		sessionId,
		baseRef,
		sources,
		activeSourceId: sources.some((s) => s.id === state.reviewState?.activeSourceId)
			? state.reviewState.activeSourceId
			: sources[0]?.id,
	};
	paintReviewPanel(paneId);
}

function paintReviewPanel(paneId) {
	const state = paneSession(paneId);
	const panel = reviewPanelNode(paneId);
	if (!panel || !state?.reviewState) return;
	const reviewState = state.reviewState;
	const { sessionId, sources } = reviewState;
	panel.replaceChildren();

	// Header: title + Refresh + Approve/Reject.
	const header = el("div", RV_HEADER);
	header.appendChild(el("span", RV_TITLE, "Review"));
	const controls = el("div", "inline-flex gap-2");
	const refresh = button("Refresh", RV_BTN);
	refresh.addEventListener("click", () => void renderReviewPanel(paneId));
	controls.appendChild(refresh);
	const activeSource = sources.find((s) => s.id === reviewState.activeSourceId) ?? sources[0];
	if (activeSource) {
		const approve = button("Approve", RV_BTN_APPROVE);
		approve.addEventListener("click", () => void decideReview("approve", activeSource, paneId));
		const reject = button("Reject", RV_BTN_REJECT);
		reject.addEventListener("click", () => void decideReview("reject", activeSource, paneId));
		controls.append(approve, reject);
	}
	header.appendChild(controls);
	panel.appendChild(header);

	if (sources.length === 0 || sources.every((s) => (s.files ?? []).length === 0)) {
		panel.appendChild(reviewMessage("Clean tree — nothing to review.", "empty"));
		return;
	}

	// Source tabs (working-tree / branch-range) when both are present.
	if (sources.length > 1) {
		const tabs = el("div", "flex gap-[6px] py-[6px]");
		for (const source of sources) {
			const tab = button(source.title ?? source.id, RV_TAB);
			tab.setAttribute("aria-pressed", source.id === reviewState.activeSourceId ? "true" : "false");
			tab.addEventListener("click", () => {
				reviewState.activeSourceId = source.id;
				paintReviewPanel(paneId);
			});
			tabs.appendChild(tab);
		}
		panel.appendChild(tabs);
	}

	if (!activeSource) return;
	const scope = activeSource.diffHash;
	const drafts = loadDrafts(sessionId, scope);
	const staleScopes = Object.keys(readDraftStore(sessionId)).filter(
		(key) => key !== scope && !key.startsWith("doc:") && loadDrafts(sessionId, key).length > 0,
	);
	if (staleScopes.length > 0) {
		panel.appendChild(
			reviewMessage("Diff changed since some drafts were written — those drafts are held against the older diff.", "stale"),
		);
	}
	if (activeSource.truncated) {
		panel.appendChild(reviewMessage("Diff truncated — showing the first portion only.", "truncated"));
	}

	// Was `.review-body`: file rail beside the diff pane.
	const body = el("div", "grid grid-cols-[minmax(160px,220px)_minmax(0,1fr)] gap-3 items-start");
	// Was `.review-file-rail`: sticky file list.
	const rail = el("div", "grid gap-1 sticky top-[44px]");
	const parsed = parseUnifiedDiff(activeSource.diff ?? "");
	const fileNodes = new Map();
	for (const file of parsed.files) {
		// Was `.review-file-link`: a 2-row grid link (path+badge / counts).
		const row = button("", "grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto] gap-x-[6px] gap-y-[2px] border border-border bg-input-bg text-text py-[6px] px-2 rounded-md cursor-pointer text-left text-sm hover:border-accent");
		row.appendChild(el("span", RV_FILE_PATH, file.path));
		// Was `.review-file-badge` (+ data-status added/removed tones).
		const status = fileStatus(file);
		const badge = el("span", `text-2xs uppercase font-semibold justify-self-end ${status === "added" ? "text-ok" : status === "removed" ? "text-bad" : "text-muted-foreground"}`, status);
		badge.dataset.status = status;
		row.appendChild(badge);
		// Was `.review-file-counts`: full-width muted counts.
		row.appendChild(el("span", "text-muted-foreground text-xs col-[1/-1]", `+${file.additions} −${file.deletions}`));
		row.addEventListener("click", () => fileNodes.get(file.path)?.scrollIntoView({ block: "start" }));
		rail.appendChild(row);
	}
	body.appendChild(rail);

	const diffPane = el("div", RV_DIFF_PANE);
	for (const file of parsed.files) {
		const fileEl = el("div", RV_FILE);
		fileNodes.set(file.path, fileEl);
		const fileHeader = el("div", RV_FILE_HEADER);
		fileHeader.appendChild(el("span", RV_FILE_PATH, file.path));
		fileHeader.appendChild(el("span", "text-muted-foreground text-xs col-[1/-1]", `+${file.additions} −${file.deletions}`));
		fileEl.appendChild(fileHeader);
		for (const line of file.lines) {
			fileEl.appendChild(reviewLineRow(file, line, { paneId, panel, sessionId, scope, drafts, source: activeSource }));
		}
		diffPane.appendChild(fileEl);
	}
	body.appendChild(diffPane);
	panel.appendChild(body);

	panel.appendChild(reviewFooter(sessionId, scope, paneId));
}

// One diff line + its draft chips, as a fragment (the row, then a chips holder
// when drafts anchor here). The NEW-side gutter of a non-removed line is the
// comment affordance (Codex interaction): a click opens an inline composer
// anchored to that line; its drafts render as chips below.
function reviewLineRow(file, line, ctx) {
	const fragment = document.createDocumentFragment();
	// Was `.review-line` (+ data-kind add/remove/hunk background tones): a 3-col mono grid.
	const row = el("div", `${RV_LINE} ${RV_LINE_TONE(line.kind)}`);
	row.dataset.kind = line.kind;
	row.appendChild(el("span", RV_GUTTER, numText(line.oldLineNumber)));
	const newGutter = el("span", RV_GUTTER, numText(line.newLineNumber));
	row.appendChild(newGutter);
	const sign = line.kind === "add" ? "+" : line.kind === "remove" ? "−" : line.kind === "hunk" ? "" : " ";
	row.appendChild(el("span", "min-w-0 pr-[10px]", `${sign}${line.content ?? ""}`));

	// Only real new-side lines are commentable (add/context carry a new line no.). Was
	// `.review-gutter.is-commentable`: the gutter turns into a clickable comment affordance.
	if (line.kind === "add" || line.kind === "context") {
		newGutter.classList.add("cursor-pointer", "hover:bg-blue-3", "hover:text-accent");
		newGutter.setAttribute("role", "button");
		newGutter.title = "Comment on this line";
		newGutter.addEventListener("click", () => openLineComposer(row, file, line, ctx));
	}
	fragment.appendChild(row);

	// Existing drafts anchored to this new line render as chips beneath it. `data-draft-for`
	// is the editDraft anchor hook (was `.review-line-drafts` + data-draft-for).
	const mine = ctx.drafts.filter(
		(draft) => draft.anchor?.file === file.path && draft.anchor?.lineStart === line.newLineNumber,
	);
	if (mine.length > 0) {
		const holder = el("div", RV_LINE_DRAFTS);
		holder.dataset.rv = "line-drafts";
		holder.dataset.draftFor = `${line.newLineNumber}:${file.path}`;
		for (const draft of mine) holder.appendChild(draftChip(draft, ctx));
		fragment.appendChild(holder);
	}
	return fragment;
}

function draftChip(draft, ctx) {
	const chip = el("div", RV_DRAFT_CHIP);
	if (draft.sent) chip.classList.add(...RV_DRAFT_CHIP_SENT.split(" "));
	// Was `.review-draft-text`: fills the chip.
	chip.appendChild(el("span", "flex-1 min-w-0", draft.text));
	if (!draft.sent) {
		const edit = button("Edit", RV_BTN);
		edit.addEventListener("click", () => editDraft(draft, ctx));
		const del = button("Delete", RV_BTN);
		del.addEventListener("click", () => deleteDraft(draft, ctx));
		chip.append(edit, del);
	} else {
		// Was `.review-draft-tag`: a green "sent" micro-label.
		chip.appendChild(el("span", "text-2xs uppercase text-ok font-semibold", "sent"));
	}
	return chip;
}

function openLineComposer(row, file, line, ctx, existing) {
	// One composer at a time per row.
	row.parentElement?.querySelector('[data-rv="composer"]')?.remove();
	const composer = el("div", RV_COMPOSER);
	composer.dataset.rv = "composer";
	// Was `.review-composer-label`: uppercase micro-label.
	const label = el("div", "text-xs uppercase text-muted-foreground font-semibold", "Local comment");
	const textarea = document.createElement("textarea");
	textarea.className = RV_COMPOSER_INPUT;
	textarea.rows = 3;
	if (existing) textarea.value = existing.text;
	// Was `.review-composer-actions`: right-aligned cancel/submit.
	const actions = el("div", "flex justify-end gap-2");
	const cancel = button("Cancel", RV_BTN);
	cancel.addEventListener("click", () => composer.remove());
	const submit = button("Comment", RV_BTN);
	submit.addEventListener("click", () => {
		const text = textarea.value.trim();
		if (!text) return;
		const drafts = loadDrafts(ctx.sessionId, ctx.scope);
		if (existing) {
			const found = drafts.find((d) => d.id === existing.id);
			if (found) found.text = text;
		} else {
			drafts.push({
				id: nextDraftId("fb"),
				kind: "comment",
				anchor: {
					file: file.path,
					side: "new",
					lineStart: line.newLineNumber,
					lineEnd: line.newLineNumber,
					quote: String(line.content ?? "").slice(0, 200),
				},
				text,
			});
		}
		saveDrafts(ctx.sessionId, ctx.scope, drafts);
		composer.remove();
		paintReviewPanel(ctx.paneId);
	});
	actions.append(cancel, submit);
	composer.append(label, textarea, actions);
	row.after(composer);
	textarea.focus();
}

function editDraft(draft, ctx) {
	const row = ctx.panel?.querySelector(`[data-draft-for="${draft.anchor.lineStart}:${draft.anchor.file}"]`)?.previousElementSibling;
	if (row) openLineComposer(row, { path: draft.anchor.file }, { newLineNumber: draft.anchor.lineStart, content: draft.anchor.quote }, ctx, draft);
}

function deleteDraft(draft, ctx) {
	const drafts = loadDrafts(ctx.sessionId, ctx.scope).filter((d) => d.id !== draft.id);
	saveDrafts(ctx.sessionId, ctx.scope, drafts);
	paintReviewPanel(ctx.paneId);
}

function reviewFooter(sessionId, scope, paneId) {
	const footer = el("div", RV_FOOTER);
	const drafts = loadDrafts(sessionId, scope);
	const pending = drafts.filter((d) => !d.sent);
	// Was `.review-footer-count`: muted running count.
	footer.appendChild(el("span", "text-muted-foreground", `${pending.length} local comment${pending.length === 1 ? "" : "s"}`));
	const send = button("Send to agent", RV_BTN_SEND);
	send.disabled = pending.length === 0;
	send.addEventListener("click", () => void sendReviewFeedback(sessionId, scope, paneId));
	footer.appendChild(send);
	return footer;
}

async function sendReviewFeedback(sessionId, scope, paneId) {
	const panel = reviewPanelNode(paneId);
	const drafts = loadDrafts(sessionId, scope);
	const pending = drafts.filter((d) => !d.sent);
	if (pending.length === 0) return;
	// Feedback carries ids + data ONLY. sessionId is the locally-attached session,
	// never anything from agent content.
	const feedback = {
		source: "code-review",
		diffHash: scope,
		items: pending.map((d) => ({ id: d.id, kind: "comment", anchor: d.anchor, text: d.text })),
	};
	const baseRef = paneSession(paneId)?.reviewState?.baseRef;
	if (baseRef) feedback.baseRef = baseRef;
	const response = await invokeTend("tend_session_feedback", { sessionId, feedback });
	if (!response.ok) {
		panel?.appendChild(reviewMessage(`${response.code ?? "ERROR"}: ${response.message ?? "send failed"}`, "error"));
		return;
	}
	// On success: sent drafts convert to sent chips and clear from storage.
	clearDrafts(sessionId, scope);
	paintReviewPanel(paneId);
	const notice = reviewMessage(
		response.data?.delivered
			? `Sent ${pending.length} comment${pending.length === 1 ? "" : "s"} to the agent.`
			: "Saved — the agent will see it on next start.",
		"success",
	);
	reviewPanelNode(paneId)?.appendChild(notice);
}

async function decideReview(decision, source, paneId) {
	const sessionId = paneSession(paneId)?.session?.id;
	const panel = reviewPanelNode(paneId);
	if (!sessionId || !source) return;
	// Reject restores the worktree — DOUBLE-CONFIRM before a destructive action.
	if (decision === "reject") {
		if (!window.confirm("Reject this review? This restores the worktree to HEAD.")) return;
		if (!window.confirm("Really reject? The working-tree changes will be discarded.")) return;
	}
	const request = { sessionId, decision, sourceId: source.id, expectedDiffHash: source.diffHash };
	const baseRef = paneSession(paneId)?.reviewState?.baseRef;
	if (baseRef) request.baseRef = baseRef;
	const response = await invokeTend("tend_session_review_decide", request);
	if (!response.ok) {
		// A moved diff surfaces plainly and NEVER auto-retries.
		const message =
			response.code === "STALE_REVIEW_DIFF"
				? "diff moved — refresh and re-review"
				: `${response.code ?? "ERROR"}: ${response.message ?? "decision failed"}`;
		panel?.appendChild(reviewMessage(message, "error"));
		return;
	}
	panel?.appendChild(reviewMessage(`Review ${decision}d.`, "success"));
	await renderReviewPanel(paneId);
}

function fileStatus(file) {
	if (file.isNew) return "added";
	if (file.isDeleted) return "removed";
	if (file.renameFrom || file.renameTo) return "renamed";
	if (file.isBinary) return "binary";
	return "modified";
}

function numText(n) {
	return n === null || n === undefined ? "" : String(n);
}

// A surface status line (was `.review-message` + data-variant tones). The tone that the
// `[data-variant=…]` CSS used to apply is layered in as a utility here now: error=bad,
// success=ok, stale/truncated=warn; loading/empty stay muted.
function reviewMessage(text, variant) {
	const tone =
		variant === "error"
			? "text-bad"
			: variant === "success"
				? "text-ok"
				: variant === "stale" || variant === "truncated"
					? "text-warn"
					: "";
	const node = el("div", `${RV_MESSAGE} ${tone}`.trim(), text);
	node.dataset.variant = variant;
	return node;
}

// --- Docs panel (Spec D) ----------------------------------------------------
// Lists .pi/docs/*.json in the focused session's workspace, previews each
// (≤ 1 MB), JSON.parse fail-soft, and renders each doc's blocks through the
// EXISTING renderSurface path (display + input categories) — extended so
// htmlMarkup nodes mount through the view-markup sanitizer and diffPatch nodes
// render as the same diff line-rows as the review panel.
function docsPanelNode(paneId) {
	return paneSession(paneId)?.mount?.querySelector?.('[data-ss="docs"]') ?? null;
}

async function renderDocsPanel(paneId) {
	const sessionId = paneSession(paneId)?.session?.id;
	const panel = docsPanelNode(paneId);
	if (!panel || !sessionId) return;
	panel.replaceChildren(reviewMessage("Loading docs…", "loading"));
	const listing = await invokeTend("tend_session_files_list", {
		sessionId,
		path: ".pi/docs",
		limit: 200,
	});
	if (!listing.ok) {
		// A missing .pi/docs directory is an empty state, not an error.
		if (listing.code === "FILE_NOT_FOUND") {
			panel.replaceChildren(reviewMessage("No review docs yet.", "empty"));
			return;
		}
		panel.replaceChildren(reviewMessage(`${listing.code ?? "ERROR"}: ${listing.message ?? "list failed"}`, "error"));
		return;
	}
	const files = (listing.data?.entries ?? []).filter(
		(entry) => entry.kind === "file" && /\.json$/i.test(entry.relativePath ?? ""),
	);
	if (files.length === 0) {
		panel.replaceChildren(reviewMessage("No review docs yet.", "empty"));
		return;
	}
	panel.replaceChildren();
	const header = el("div", RV_HEADER);
	header.appendChild(el("span", RV_TITLE, "Docs"));
	const refresh = button("Refresh", RV_BTN);
	refresh.addEventListener("click", () => void renderDocsPanel(paneId));
	header.appendChild(refresh);
	panel.appendChild(header);

	for (const file of files) {
		const preview = await invokeTend("tend_session_file_preview", {
			sessionId,
			path: file.relativePath,
			maxBytes: 1024 * 1024,
		});
		panel.appendChild(renderDocCard(sessionId, file, preview, paneId));
	}
}

function renderDocCard(sessionId, file, preview, paneId) {
	const card = el("div", DOCS_CARD);
	if (!preview.ok) {
		card.appendChild(reviewMessage(`${preview.code ?? "ERROR"}: ${preview.message ?? "preview failed"}`, "error"));
		return card;
	}
	let doc;
	try {
		doc = JSON.parse(preview.data?.content ?? "");
	} catch {
		// Fail-soft: an unparseable doc renders an inert placeholder, not markup.
		card.appendChild(reviewMessage("Doc unavailable (could not be read).", "error"));
		return card;
	}
	const docId = typeof doc?.id === "string" && doc.id.trim() ? doc.id : file.relativePath;
	// Was `.docs-card-title`.
	const title = el("div", "text-base font-semibold", String(doc?.title ?? docId));
	card.appendChild(title);
	const blocks = Array.isArray(doc?.blocks) ? doc.blocks : [];
	const surface = renderDocSurface(blocks, { sessionId, docId, paneId });
	if (surface) card.appendChild(surface);
	else card.appendChild(reviewMessage("Empty document.", "empty"));
	// A shared draft footer for this doc's block comments + question answers.
	card.appendChild(docFooter(sessionId, docId, paneId));
	return card;
}

// Render a doc's blocks INERTLY. Validation failure fails the whole surface soft
// to the existing placeholder (renderSurface). We build each block through
// buildView/mountView, then post-process the two data-carrying node kinds
// (htmlMarkup → view-markup sanitizer; diffPatch → diff line-rows) and wire the
// interactive question-forms + per-block comment affordances.
function renderDocSurface(blocks, ctx) {
	// display + input categories for doc rendering (board keeps display + action).
	const fragment = renderSurface(blocks, {}, ["display", "input"]);
	if (!fragment) return null;
	// Mount htmlMarkup nodes through the sanitizer (NEVER innerHTML).
	for (const node of fragment.querySelectorAll(".vs-html")) {
		const markup = node.getAttribute("data-html-markup");
		if (markup) {
			const safe = mountMarkup(markup, {}, {});
			if (safe) node.replaceChildren(safe);
		}
	}
	// Render diffPatch nodes as the same diff line-rows as the review panel.
	for (const node of fragment.querySelectorAll(".vs-diff")) {
		const patch = node.getAttribute("data-diff-patch");
		if (patch) node.appendChild(renderInlineDiff(patch));
	}
	// Replace inert question-form placeholders with interactive forms.
	for (const node of fragment.querySelectorAll(".vs-question-form")) {
		const blockId = node.getAttribute("data-block-id");
		const block = blocks.find((b) => b?.type === "question-form" && String(b.id) === blockId);
		if (block) node.replaceWith(renderQuestionForm(block, { docId: ctx.docId, sessionId: ctx.sessionId }));
	}
	// Per-block comment affordance for any block carrying data-block-id.
	for (const node of fragment.querySelectorAll("[data-block-id]")) {
		if (node.classList.contains("vs-question-form")) continue;
		wireDocBlockComment(node, ctx);
	}
	return fragment;
}

function renderInlineDiff(patch) {
	// Was `.review-diff-pane.review-diff-inline` (the inline variant added no extra CSS).
	const holder = el("div", RV_DIFF_PANE);
	const parsed = parseUnifiedDiff(patch);
	for (const file of parsed.files) {
		const fileEl = el("div", RV_FILE);
		const fileHeader = el("div", RV_FILE_HEADER);
		fileHeader.appendChild(el("span", RV_FILE_PATH, file.path));
		fileEl.appendChild(fileHeader);
		for (const line of file.lines) {
			const row = el("div", `${RV_LINE} ${RV_LINE_TONE(line.kind)}`.trim());
			row.dataset.kind = line.kind;
			row.appendChild(el("span", RV_GUTTER, numText(line.oldLineNumber)));
			row.appendChild(el("span", RV_GUTTER, numText(line.newLineNumber)));
			const sign = line.kind === "add" ? "+" : line.kind === "remove" ? "−" : line.kind === "hunk" ? "" : " ";
			row.appendChild(el("span", "min-w-0 pr-[10px]", `${sign}${line.content ?? ""}`));
			fileEl.appendChild(row);
		}
		holder.appendChild(fileEl);
	}
	return holder;
}

// Doc-block comment affordance: hovering a block reveals a "Comment" button that
// opens a composer; drafts share the review draft machinery under scope
// `doc:<docId>` and send via the same footer path with source "doc".
function wireDocBlockComment(node, ctx) {
	const blockId = node.getAttribute("data-block-id");
	if (!blockId) return;
	const affordance = button("Comment", DOCS_BLOCK_COMMENT);
	affordance.addEventListener("click", () => openDocComposer(node, blockId, ctx));
	node.classList.add(...DOCS_COMMENTABLE.split(" "));
	node.appendChild(affordance);
	renderDocBlockDrafts(node, blockId, ctx);
}

function renderDocBlockDrafts(node, blockId, ctx) {
	node.querySelector('[data-rv="line-drafts"]')?.remove();
	const scope = `doc:${ctx.docId}`;
	const mine = loadDrafts(ctx.sessionId, scope).filter((d) => d.anchor?.blockId === blockId);
	if (mine.length === 0) return;
	const holder = el("div", RV_LINE_DRAFTS);
	holder.dataset.rv = "line-drafts";
	for (const draft of mine) {
		const chip = el("div", RV_DRAFT_CHIP);
		if (draft.sent) chip.classList.add(...RV_DRAFT_CHIP_SENT.split(" "));
		chip.appendChild(el("span", "flex-1 min-w-0", draft.text));
		if (!draft.sent) {
			const del = button("Delete", RV_BTN);
			del.addEventListener("click", () => {
				saveDrafts(ctx.sessionId, scope, loadDrafts(ctx.sessionId, scope).filter((d) => d.id !== draft.id));
				renderDocsPanel(ctx.paneId);
			});
			chip.appendChild(del);
		}
		holder.appendChild(chip);
	}
	node.appendChild(holder);
}

function openDocComposer(node, blockId, ctx) {
	node.querySelector('[data-rv="composer"]')?.remove();
	const scope = `doc:${ctx.docId}`;
	const composer = el("div", RV_COMPOSER);
	composer.dataset.rv = "composer";
	composer.appendChild(el("div", "text-xs uppercase text-muted-foreground font-semibold", "Comment"));
	const textarea = document.createElement("textarea");
	textarea.className = RV_COMPOSER_INPUT;
	textarea.rows = 3;
	const actions = el("div", "flex justify-end gap-2");
	const cancel = button("Cancel", RV_BTN);
	cancel.addEventListener("click", () => composer.remove());
	const submit = button("Comment", RV_BTN);
	submit.addEventListener("click", () => {
		const text = textarea.value.trim();
		if (!text) return;
		const drafts = loadDrafts(ctx.sessionId, scope);
		drafts.push({ id: nextDraftId("fb"), kind: "comment", anchor: { docId: ctx.docId, blockId }, text });
		saveDrafts(ctx.sessionId, scope, drafts);
		composer.remove();
		renderDocsPanel(ctx.paneId);
	});
	actions.append(cancel, submit);
	composer.append(textarea, actions);
	node.appendChild(composer);
	textarea.focus();
}

function docFooter(sessionId, docId, paneId) {
	const scope = `doc:${docId}`;
	const footer = el("div", RV_FOOTER);
	const pending = loadDrafts(sessionId, scope).filter((d) => !d.sent);
	footer.appendChild(el("span", "text-muted-foreground", `${pending.length} local comment${pending.length === 1 ? "" : "s"}`));
	const send = button("Send to agent", RV_BTN_SEND);
	send.disabled = pending.length === 0;
	send.addEventListener("click", () => void sendDocFeedback(sessionId, docId, paneId));
	footer.appendChild(send);
	return footer;
}

async function sendDocFeedback(sessionId, docId, paneId) {
	const scope = `doc:${docId}`;
	const pending = loadDrafts(sessionId, scope).filter((d) => !d.sent);
	if (pending.length === 0) return;
	const feedback = {
		source: "doc",
		docId,
		items: pending.map((d) => ({ id: d.id, kind: "comment", anchor: d.anchor, text: d.text })),
	};
	const response = await invokeTend("tend_session_feedback", { sessionId, feedback });
	if (!response.ok) {
		docsPanelNode(paneId)?.appendChild(reviewMessage(`${response.code ?? "ERROR"}: ${response.message ?? "send failed"}`, "error"));
		return;
	}
	clearDrafts(sessionId, scope);
	await renderDocsPanel(paneId);
}

// --- Question forms (Spec D) ------------------------------------------------
// An INTERACTIVE form (real inputs — renderer chrome, NOT agent-authored
// actions): radio for single, checkboxes for multi, textarea for freeform.
// Send folds the values through buildAskSubmission (validation lives there) into
// ONE tend_session_feedback request. Validation errors surface inline; after a
// successful send the form is marked answered (inert).
function renderQuestionForm(block, { docId, sessionId }) {
	// Keeps the shared `.vs-question-form` class (renderDocSurface queries it) alongside the
	// migrated `.docs-question-form` utilities.
	const form = el("div", `vs-question-form ${DOCS_QFORM}`);
	if (typeof block.id === "string") form.dataset.blockId = block.id;
	// Was `.docs-question-title`.
	if (block.title) form.appendChild(el("div", "font-semibold", String(block.title)));
	const questions = Array.isArray(block.questions) ? block.questions : [];
	const inputs = new Map(); // questionId -> reader() → value

	for (const question of questions) {
		const qEl = el("div", DOCS_QUESTION);
		// Was `.docs-question-label`.
		qEl.appendChild(el("div", "text-text", String(question.title ?? question.id)));
		const options = Array.isArray(question.options) ? question.options : [];
		if (question.mode === "freeform") {
			const textarea = document.createElement("textarea");
			// Was `.docs-question-textarea` (shared the `.review-composer-input` rule).
			textarea.className = RV_COMPOSER_INPUT;
			textarea.rows = 3;
			qEl.appendChild(textarea);
			inputs.set(question.id, () => ({ freeform: textarea.value }));
		} else {
			const groupName = `${block.id}:${question.id}`;
			const type = question.mode === "multi" ? "checkbox" : "radio";
			const checks = [];
			for (const option of options) {
				const label = el("label", DOCS_OPTION);
				const input = document.createElement("input");
				input.type = type;
				input.name = groupName;
				input.value = String(option.id);
				checks.push(input);
				label.appendChild(input);
				label.appendChild(el("span", "", String(option.label ?? option.id)));
				// Was `.docs-option-detail`: muted secondary line.
				if (option.detail) label.appendChild(el("span", "text-muted-foreground text-xs", String(option.detail)));
				qEl.appendChild(label);
			}
			inputs.set(question.id, () => ({ optionIds: checks.filter((c) => c.checked).map((c) => c.value) }));
		}
		form.appendChild(qEl);
	}

	// Was `.docs-question-error`: inline validation line.
	const errorLine = el("div", "text-bad min-h-0");
	errorLine.dataset.variant = "error";
	// Was `.docs-question-send` (shared the RV button rule + `justify-self:end`).
	const send = button("Send", `${RV_BTN_SEND} justify-self-end`);
	send.addEventListener("click", async () => {
		errorLine.textContent = "";
		const values = {};
		for (const [id, read] of inputs) values[id] = read();
		let submission;
		try {
			submission = buildAskSubmission({ sessionId, form: block, values, docId });
		} catch (error) {
			// Validation failure surfaces inline, textContent-only.
			errorLine.textContent = error?.message ?? "Could not send answer.";
			return;
		}
		const response = await invokeTend("tend_session_feedback", submission);
		if (!response.ok) {
			errorLine.textContent = `${response.code ?? "ERROR"}: ${response.message ?? "send failed"}`;
			return;
		}
		// Mark answered (inert): disable inputs + the send button, show a note.
		for (const input of form.querySelectorAll("input, textarea")) input.disabled = true;
		send.disabled = true;
		form.classList.add("opacity-65"); // was `.docs-question-form.is-answered`
		form.appendChild(reviewMessage("Answer sent.", "success"));
	});
	form.append(errorLine, send);
	return form;
}

// --- small DOM helpers (textContent-only, inert) ----------------------------
function el(tag, className, text) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

function button(text, className) {
	const node = document.createElement("button");
	node.type = "button";
	if (className) node.className = className;
	node.textContent = text;
	return node;
}

// Set a session TILE's state chip (Attaching / Attached / Blocked / error / …).
function setTerminalState(paneId, label) {
	const chip = paneSession(paneId)?.mount?.querySelector?.('[data-ss="state"]');
	if (!chip) return;
	chip.textContent = label;
	chip.dataset.state = String(label).toLowerCase();
}

function boardStateFromSessionResult(previousState, result) {
	const contexts = Array.isArray(result.contexts)
		? result.contexts
		: Array.isArray(previousState.contexts)
			? previousState.contexts
			: [];
	const focusedSession = findFocusedSession(contexts, result.focus?.sessionId);
	return {
		...previousState,
		focus: result.focus,
		contexts,
		focusedSession,
	};
}

function findFocusedSession(contexts, sessionId) {
	if (!sessionId) return undefined;
	return contexts
		.flatMap((context) => Array.isArray(context.sessions) ? context.sessions : [])
		.find((session) => session.id === sessionId);
}

function setConnection(label) {
	connectionState.textContent = label;
	connectionState.dataset.state = label.toLowerCase();
	connectionReady = label !== "Blocked" && label !== "Reconnecting";
	reflectConnectionInComposers();
}

// Keep every open new-session composer honest about the transport: while the
// connection is down/reconnecting, its Start (and the branch-context direct CTA)
// is disabled with a reason, so the operator can't click into a guaranteed failure.
function reflectConnectionInComposers() {
	const reason = "Connection isn't ready — reconnect from the status bar before starting a session.";
	for (const wrap of queryAll(document, '[data-ns="cta-wrap"]')) {
		for (const control of queryAll(wrap, '[data-ns="start"], [data-ns="cta"]')) {
			control.disabled = !connectionReady;
			control.title = connectionReady ? "" : reason;
		}
	}
}

function sampleBoard() {
	const now = new Date().toISOString();
	return {
		focus: {},
		focusedSession: undefined,
		summary: { contexts: 2, sessions: 3, monitors: 1, runningSchedulers: 1, backgroundSessions: 1 },
		contexts: [
			{
				id: "working",
				name: "Working Context",
				newSession: { input: "branch", defaultBranch: "main", promptField: true, freshToggle: true },
				sessions: [
					// A live turn (fresh lastActivityAt) so the pulse + "active" meta show.
					{
						id: "manual-main",
						contextId: "working",
						status: "running",
						title: "Manual main",
						branch: "main",
						activity: "turn",
						lastActivityAt: now,
					},
				],
				boardSections: [],
			},
			{
				id: "reviewers",
				name: "Reviewers Context",
				newSession: { input: "pr", promptField: false, freshToggle: false, label: "Review a PR" },
				sessions: [
					{ id: "review-128", contextId: "reviewers", status: "waiting", title: "PR 128" },
					{ id: "review-131", contextId: "reviewers", status: "blocked", title: "PR 131" },
				],
				boardSections: [
					{
						config: { id: "needs-review", label: "Needs Review" },
						events: [
							{ id: "event-1", status: "pending", payload: { title: "#128 Add retry backoff" }, updatedAt: now },
							{ id: "event-2", status: "failed", payload: { title: "#131 Flaky CI on windows" }, updatedAt: now },
						],
					},
				],
			},
		],
	};
}
