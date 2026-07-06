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
import { classifyAttention, groupWaitingByCause, smartTruncate } from "./vendor/core/rail-groups.js";
import { nextFire, prevFire } from "./vendor/core/attention-route.js";
import { boardHeadline, contextCard } from "./vendor/core/board-screen.js";
import { contextScreen } from "./vendor/core/context-screen.js";
import { crumbs, descend, formatScreenHash, jumpTo, parseScreenHash, reconcile, rise } from "./vendor/core/screen-model.js";
import { addPane, closePane, createWorkspace, findPaneBySubject, focusedPane, focusPane, layoutFor, restoreWorkspace, serializeWorkspace, setPaneScreen, swapPanes } from "./vendor/core/pane-layout.js";
import { createCanvas, fitView, moveContext, packMeasured, panTo, placeContexts, pruneContexts, readingOrder, restoreCanvas, serializeCanvas, zoomTo, PLACE_SIZE } from "./vendor/core/canvas-layout.js";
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

// The Board screen (fractal slice 3 → ticket 001): a headline strip (#board-head)
// folding the fleet into one need-you line + vitals, and the SPATIAL SURFACE of
// context cards — `.cv-viewport` (legacy name, kept for the visibility wiring) is the
// clipping VIEWPORT, `.cv-world` inside it carries the pan/zoom transform, and
// each card is absolutely positioned at its canvas-layout place. Both are painted
// from the pure models on every floor repaint + feed batch.
const boardHead = document.querySelector("#board-head");
const board = document.querySelector(".cv-viewport");
const boardWorld = board?.querySelector?.(".cv-world") ?? null;
// The Context screen (fractal slice 4): a sibling of the board containers, shown by
// renderScreen() when the pure screen-model is at context level. The board head + grid
// hide behind it (and vice-versa). The Session view stays the existing full-bleed
// terminal panel, orthogonal to this level (owned by session-active).
const contextScreenEl = document.querySelector("#context-screen");

// The navigation level for THIS window: { level: "board" } | { level: "context",
// contextId } | { level: "session", ... }. Descend on an ctx-head click, rise on the
// back button / Esc; instant swaps (024 slice 7: the morph flights are retired). The
// journal feed reconciles it against each fresh board so a dismissed session falls to
// its context and a razed context falls to the board. Seeded from the deep-link hash on
// boot (parseScreenHash → board on anything malformed) so a reload lands back on the
// open context/session; the first board load reconciles + renders it.
let screenState = parseScreenHash(window.location?.hash);
// True until the first live board has been reconciled against the deep-link seed. The
// first applyBoardData consumes it: it re-enters a session deep-link (via the normal
// enterSession path) or renders the context/board the hash pointed at.
let deepLinkPending = true;

// ---------------------------------------------------------------- pane multiplexer
// Fractal slice 7 (design rule 5). The workspace is 1–4 panes; the PRIMARY pane
// (panes[0], id "p1") keeps the app's singleton screen containers and owns all live
// navigation and the terminal — its screenState IS the `screenState` var
// above. Additional panes (2-4) are read-only projections rendered from the same
// board models on every feed fan-out. Focus moves the blue underline (n≥2 only) and
// tracks the hash; any interactive gesture refocuses the primary first, so the live
// flow always runs on p1.
//
// Invariant: screenState === focusedPane(workspace).screenState. Every existing site
// that assigns `screenState = X` is followed by commitFocusedScreen(), which mirrors
// the new state back into the focused pane so the workspace and the var never diverge.
const PRIMARY_PANE_ID = "p1";
let workspace = createWorkspace();
// Expand-to-focus view state (024 slice 6) — declared here because bootstrap's
// first renderWorkspaceChrome runs at module eval, before the slice-6 section.
let expandedPaneId = null;
let expandedPaneCount = 0;
// Seed the primary pane with the hash-parsed boot state so a deep-link reload lands
// on the right screen in pane 1.
workspace = setPaneScreen(workspace, PRIMARY_PANE_ID, screenState);
const wsEl = document.querySelector("#workspace");
const primaryPaneEl = wsEl?.querySelector?.('.pane[data-pane-role="primary"]') ?? null;

function isPrimaryFocused() {
	return workspace.focusedId === PRIMARY_PANE_ID;
}

// Mirror the (just-reassigned) `screenState` var back into the PRIMARY pane. The global
// `screenState` is, by invariant, always the primary pane's state (every primary render
// path reads it), so a live navigation commits into p1 — never a read-only secondary.
// Called after every `screenState = …` in the live flow.
function commitFocusedScreen() {
	workspace = setPaneScreen(workspace, PRIMARY_PANE_ID, screenState);
	ensureBoardTile();
}

// Ticket 001 slice 5: the board never vanishes from the canvas. Whenever the
// primary pane leaves board level and no other pane shows the board, open a
// read-only Board tile beside it; when the primary RETURNS to the board, the
// companion tile is a live duplicate and closes again. Cap pressure (4 tiles)
// skips the add silently; focus never moves (the operator keeps whatever they
// were headed to).
function ensureBoardTile() {
	const companion = findPaneBySubject(workspace, { level: "board" }, [PRIMARY_PANE_ID]);
	if (focusedPaneById(PRIMARY_PANE_ID).screenState?.level === "board") {
		if (!companion) return;
		workspace = closePane(workspace, companion.id);
		renderWorkspaceChrome();
		return;
	}
	if (companion) return;
	const focusedId = workspace.focusedId;
	const next = addPane(workspace, { level: "board" });
	if (next === workspace) return; // cap 4
	workspace = focusPane(next, focusedId);
	renderWorkspaceChrome();
}

// Ensure the primary pane is focused before a live navigation gesture. Returns true
// when focus actually moved (so the caller can re-sync the screenState mirror from the
// primary pane's state first). Secondary panes are read-only, so a gesture that starts
// on one still drives the primary flow.
function ensurePrimaryFocus() {
	if (isPrimaryFocused()) return;
	workspace = focusPane(workspace, PRIMARY_PANE_ID);
	screenState = focusedPane(workspace).screenState;
	renderWorkspaceChrome();
}

// ------------------------------------------------- layout persistence (024 slice 5)
// Arrangements persist across restarts, per transport profile. Core owns the shape
// (serializeWorkspace/restoreWorkspace — structural validation, cap, p1 rule); this
// section owns the medium: localStorage under tend-workspace:<profile>, the same
// per-profile convention as the board order. `workspaceStoreKey` names the profile
// the CURRENT layout belongs to, so a profile switch saves under the old key (it
// already has, on every mutation) and restores under the new one.
let workspaceStoreKey = "";

function workspaceStorageKey() {
	const target = activeProfile?.target;
	return `tend-workspace:${target ? `ssh:${target}` : "local"}`;
}

function persistWorkspace() {
	if (!workspaceStoreKey) return; // boot renders before the first restore don't save
	try {
		window.localStorage?.setItem(workspaceStoreKey, JSON.stringify(serializeWorkspace(workspace)));
	} catch {
		// storage unavailable — layouts live for the session only
	}
}

// Adopt the active profile's persisted layout. The primary can't cold-boot into a
// session (terminal attachment is a live flow), so a restored p1 session subject
// demotes to its context; secondaries restore as-is (read-only projections). A
// non-empty location hash is an explicit deep link and wins over p1's restored
// subject. Vanished subjects walk back up per pane on the first board reconcile.
function adoptWorkspaceForProfile() {
	const key = workspaceStorageKey();
	if (key === workspaceStoreKey) return;
	workspaceStoreKey = key;
	let restored = null;
	try {
		const raw = window.localStorage?.getItem(key);
		restored = raw ? restoreWorkspace(JSON.parse(raw)) : null;
	} catch {
		restored = null;
	}
	if (!restored) {
		renderWorkspaceChrome();
		return;
	}
	const primary = restored.panes.find((pane) => pane.id === PRIMARY_PANE_ID);
	if (primary.screenState.level === "session") {
		restored = setPaneScreen(restored, PRIMARY_PANE_ID, {
			level: "context",
			contextId: primary.screenState.contextId,
		});
	}
	const hashState = parseScreenHash(window.location?.hash ?? "");
	if (hashState.level !== "board") {
		restored = setPaneScreen(restored, PRIMARY_PANE_ID, hashState);
	}
	workspace = restored;
	screenState = focusedPaneById(PRIMARY_PANE_ID).screenState;
	commitFocusedScreen();
	renderWorkspaceChrome();
	syncScreenHash();
}
// ------------------------------------------------- spatial canvas (ticket 001)
// Contexts are PLACES with persisted coordinates on a pannable, mildly zoomable
// world. Core owns the model (canvas-layout.js: packing, clamps, fit, reading
// order, sanitized restore); this section owns the medium (localStorage per
// transport profile, the workspace-persistence convention) and the input math.
// Positions are view comfort — never in the runtime store, never on the wire.
let canvasState = createCanvas();
let canvasStoreKey = "";
// A profile with no saved canvas gets one fit-to-content on its first populated
// render, so the first impression is every place framed, not a corner.
let canvasNeedsFit = false;
let canvasPersistTimer;

function canvasStorageKey() {
	const target = activeProfile?.target;
	return `tend-canvas:${target ? `ssh:${target}` : "local"}`;
}

function persistCanvas() {
	if (!canvasStoreKey) return; // boot renders before the first adopt don't save
	try {
		window.localStorage?.setItem(canvasStoreKey, JSON.stringify(serializeCanvas(canvasState)));
	} catch {
		// storage unavailable — the arrangement lives for the session only
	}
}

// Debounced persist for high-frequency input (wheel pan/zoom): the view settles,
// then writes once. unref-guarded like every renderer timer (headless import).
function schedulePersistCanvas() {
	if (canvasPersistTimer) clearTimeout(canvasPersistTimer);
	canvasPersistTimer = setTimeout(() => {
		canvasPersistTimer = undefined;
		persistCanvas();
	}, 400);
	canvasPersistTimer?.unref?.();
}

// Adopt the active profile's persisted canvas (positions + view). Keyed like
// adoptWorkspaceForProfile so a profile switch restores the right arrangement.
function adoptCanvasForProfile() {
	const key = canvasStorageKey();
	if (key === canvasStoreKey) return;
	canvasStoreKey = key;
	let restored = null;
	try {
		const raw = window.localStorage?.getItem(key);
		restored = raw ? restoreCanvas(JSON.parse(raw)) : null;
	} catch {
		restored = null;
	}
	canvasState = restored ?? createCanvas();
	canvasNeedsFit = !restored;
	applyCanvasView();
}

// Paint the view transform onto the world. The viewport itself stays flat (the
// design ratchet tombstones ambient texture) — moving places ARE the feedback.
function applyCanvasView() {
	const { x, y, z } = canvasState.view;
	if (boardWorld?.style) boardWorld.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
}

function setCanvasState(next, { persist = true } = {}) {
	if (next === canvasState) return;
	canvasState = next;
	applyCanvasView();
	if (persist) persistCanvas();
}

// Stamp a card at its place in the world. Agent contexts already carry
// data-context-id (configureSessionDropTarget); UI Contexts get theirs here so
// heartbeat repaints and position lookups address every card the same way.
function positionPlace(node, contextId) {
	if (!node) return;
	if (node.dataset && !node.dataset.contextId) node.dataset.contextId = contextId;
	const place = canvasState.positions[contextId];
	if (!place || !node.style) return;
	node.style.left = `${place.x}px`;
	node.style.top = `${place.y}px`;
}

// Move a place by dragging its ctx-head (ticket 001 slice 3). A POINTER drag,
// not HTML5 DnD — the place follows the cursor smoothly at the current zoom.
// The head stays a click target: the drag claims the gesture only past a 4px
// threshold, and a completed drag swallows the click that follows it
// (consumePlaceDragClick in the head's click handler). Session-row drags keep
// HTML5 DnD; the two never collide (rows aren't inside the head).
const PLACE_DRAG_THRESHOLD = 4;
let placeDragEndedAt = 0;

function consumePlaceDragClick() {
	if (!placeDragEndedAt) return false;
	const recent = Date.now() - placeDragEndedAt < 500;
	placeDragEndedAt = 0;
	return recent;
}

function configurePlaceDrag(node) {
	const head = node?.querySelector?.(".ctx-head");
	if (!head?.addEventListener || head.dataset?.placeDragWired) return;
	if (head.dataset) head.dataset.placeDragWired = "1";
	head.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) return;
		// The head's buttons (⧉ split) keep their own gestures.
		if (event.target?.closest?.("button")) return;
		const contextId = node.dataset?.contextId;
		const place = contextId ? canvasState.positions[contextId] : undefined;
		if (!place) return;
		const startX = event.clientX;
		const startY = event.clientY;
		const originX = place.x;
		const originY = place.y;
		let claimed = false;
		const onMove = (ev) => {
			const dx = ev.clientX - startX;
			const dy = ev.clientY - startY;
			if (!claimed) {
				if (Math.hypot(dx, dy) < PLACE_DRAG_THRESHOLD) return;
				claimed = true;
				head.setPointerCapture?.(event.pointerId);
				node.classList?.add("is-place-drag");
			}
			const z = canvasState.view.z || 1;
			setCanvasState(moveContext(canvasState, contextId, originX + dx / z, originY + dy / z), { persist: false });
			positionPlace(node, contextId);
		};
		const onUp = () => {
			head.removeEventListener("pointermove", onMove);
			head.removeEventListener("pointerup", onUp);
			head.removeEventListener("pointercancel", onUp);
			if (!claimed) return;
			node.classList?.remove("is-place-drag");
			placeDragEndedAt = Date.now();
			persistCanvas();
			// The arrangement IS the order — the sidebar re-lists in reading order.
			renderSidebar();
		};
		head.addEventListener("pointermove", onMove);
		head.addEventListener("pointerup", onUp);
		head.addEventListener("pointercancel", onUp);
	});
}

// Park a context's place under a client-space point (a sidebar context dropped
// onto the surface). Returns false when the point isn't over the visible
// viewport (or rects aren't measurable), so the caller can fall back to the
// focused-flow navigation.
function movePlaceToClientPoint(contextId, event) {
	if (board?.hidden) return false;
	const rect = board?.getBoundingClientRect?.();
	if (!Number.isFinite(rect?.left) || !Number.isFinite(rect?.top)) return false;
	const inX = event.clientX >= rect.left && event.clientX <= rect.left + rect.width;
	const inY = event.clientY >= rect.top && event.clientY <= rect.top + rect.height;
	if (!inX || !inY) return false;
	const { x, y, z } = canvasState.view;
	const worldX = (event.clientX - rect.left - x) / (z || 1) - PLACE_SIZE.w / 2;
	const worldY = (event.clientY - rect.top - y) / (z || 1) - 16;
	const next = moveContext(canvasState, contextId, worldX, worldY);
	if (next === canvasState) return true; // over the surface, nothing to move
	setCanvasState(next);
	const safeId = String(contextId).replace(/["\\]/g, "\\$&");
	positionPlace(board.querySelector?.(`[data-context-id="${safeId}"]`), String(contextId));
	// The arrangement IS the order — the sidebar re-lists in reading order.
	renderSidebar();
	return true;
}

// Ticket 001 slice 4: a moved session row animates from where it was dropped
// to where it landed (FLIP — measure old vs new screen rects, play the
// inverted delta). Set by the card drop handler, consumed after the post-move
// repaint. Skipped under reduced motion; the delta divides by the view zoom
// because the row's own transform is scaled by the world.
let pendingSessionFlip;

function runPendingSessionFlip() {
	const flip = pendingSessionFlip;
	pendingSessionFlip = undefined;
	if (!flip) return;
	if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
	const safeId = String(flip.sessionId).replace(/["\\]/g, "\\$&");
	const row = board?.querySelector?.(`.row[data-session-id="${safeId}"]`);
	if (typeof row?.animate !== "function") return;
	const rect = row.getBoundingClientRect?.();
	if (!Number.isFinite(rect?.left) || !Number.isFinite(rect?.top)) return;
	const z = canvasState.view.z || 1;
	const dx = (flip.fromRect.left - rect.left) / z;
	const dy = (flip.fromRect.top - rect.top) / z;
	if (dx === 0 && dy === 0) return;
	row.animate(
		[{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
		{ duration: 280, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
	);
}

// Frame every place (dbl-click the surface / `f`). Guarded for the headless
// bootstrap stub, whose rects aren't numbers (no coercion — proxies throw).
function fitCanvas() {
	const rect = board?.getBoundingClientRect?.();
	const width = rect?.width;
	const height = rect?.height;
	if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
	setCanvasState(fitView(canvasState, currentBoardState?.contexts ?? [], { width, height }));
}

// The surface's input: pointer-drag on empty surface pans; plain wheel pans
// (over a card it scrolls the card natively); ⌘/Ctrl-wheel zooms about the
// cursor; double-click on empty surface fits. Card-level gestures (row clicks,
// session drags, header drags) never reach these paths — they start on
// .ctx-card and are filtered out.
function configureCanvasSurface() {
	if (!board?.addEventListener || !boardWorld) return;
	board.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) return;
		if (event.target?.closest?.(".ctx-card, .newctx")) return;
		board.setPointerCapture?.(event.pointerId);
		board.classList.add("is-panning");
		const startX = event.clientX;
		const startY = event.clientY;
		const { x: originX, y: originY } = canvasState.view;
		const onMove = (ev) => {
			setCanvasState(panTo(canvasState, originX + (ev.clientX - startX), originY + (ev.clientY - startY)), { persist: false });
		};
		const onUp = () => {
			board.classList.remove("is-panning");
			board.removeEventListener("pointermove", onMove);
			board.removeEventListener("pointerup", onUp);
			board.removeEventListener("pointercancel", onUp);
			persistCanvas();
		};
		board.addEventListener("pointermove", onMove);
		board.addEventListener("pointerup", onUp);
		board.addEventListener("pointercancel", onUp);
	});
	board.addEventListener(
		"wheel",
		(event) => {
			if (event.metaKey || event.ctrlKey) {
				event.preventDefault();
				const rect = board.getBoundingClientRect?.();
				const anchorX = Number.isFinite(rect?.left) ? event.clientX - rect.left : 0;
				const anchorY = Number.isFinite(rect?.top) ? event.clientY - rect.top : 0;
				setCanvasState(zoomTo(canvasState, canvasState.view.z * (1 - event.deltaY * 0.01), anchorX, anchorY), { persist: false });
				schedulePersistCanvas();
				return;
			}
			// Over a card, the wheel scrolls the card's own rows — native behavior.
			if (event.target?.closest?.(".ctx-card")) return;
			event.preventDefault();
			setCanvasState(panTo(canvasState, canvasState.view.x - event.deltaX, canvasState.view.y - event.deltaY), { persist: false });
			schedulePersistCanvas();
		},
		{ passive: false },
	);
	board.addEventListener("dblclick", (event) => {
		if (event.target?.closest?.(".ctx-card, .newctx")) return;
		fitCanvas();
	});
}
configureCanvasSurface();

const boardOverlay = document.querySelector("#board-overlay");
const boardOverlayMessage = document.querySelector("#board-overlay-message");
const connectionState = document.querySelector("#connection-state");
const boardSummary = document.querySelector("#board-summary");
// The Wire tail: docked in the statusbar (one line, mono, truncating) now that the
// rail is gone. Fed from the same journal tail as the floor.
const boardWire = document.querySelector("#board-wire");
const closeSessionButton = document.querySelector("#close-session");
const exitSessionButton = document.querySelector("#exit-session");
const sessionPanel = document.querySelector("#session-panel");
// The Session screen chrome (fractal slice 5): a slim always-visible header above
// the terminal. renderSessionScreen() paints the breadcrumb (from crumbs()), the
// title, the meta line (workspace/branch · age), and unhides the error banner on a
// failed session. The state badge reuses #terminal-state (restyled as a chip).
const sessionBackButton = document.querySelector("#session-back");
const sessionCrumb = document.querySelector("#session-crumb");
const sessionTitle = document.querySelector("#session-title");
const sessionMeta = document.querySelector("#session-meta");
const sessionError = document.querySelector("#session-error");
const terminalState = document.querySelector("#terminal-state");
const terminalOutput = document.querySelector("#terminal-output");
const shellTerminalOutput = document.querySelector("#shell-terminal-output");
const toggleShellButton = document.querySelector("#toggle-shell");
// Bidirectional surfaces (reimagine slices 9-11). The Review + Docs panels SWAP
// the terminals region inside the focused-session view (the terminal stays
// attached underneath; xterm re-fits on return — the exact shell-toggle
// discipline). Only ONE of terminal / review / docs is visible at a time.
const sessionTerminals = document.querySelector(".session-terminals");
const reviewPanel = document.querySelector("#review-panel");
const docsPanel = document.querySelector("#docs-panel");
const toggleReviewButton = document.querySelector("#toggle-review");
const toggleDocsButton = document.querySelector("#toggle-docs");
// The pane currently occupying the session region: "terminal" | "review" | "docs".
let sessionSurface = "terminal";
const sessionNotice = document.querySelector("#session-notice");
const contextTemplate = document.querySelector("#context-template");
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
// New-context modal: name + intent. Submit scaffolds the recipe, then opens a
// primed session whose agent interviews the user and authors the context.
const newContextButton = document.querySelector("#new-context");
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
// The session this window is attached to, or undefined for the canvas. Attachment
// is a LOCAL, per-window, transient concern: the user attaches by clicking into a
// session and detaches with Exit. It is NOT driven by the backend/devbox focus, so
// the model is identical for local and remote (ssh) profiles — only WHERE the mux
// runs and what attaching means differ. The window always boots attached to nothing.
let attachedSessionId;
// A session can host more than one PTY (keyed by (session_id, terminal_id) in
// the backend). The renderer mirrors that with a small registry keyed by a
// LOGICAL pane id: "pi" is the durable agent terminal, "shell" is the optional
// side login shell opened via the HUD toggle. Each entry owns its own xterm,
// fit addon, ResizeObserver, and the attach record (whose real terminalId may
// differ from the pane id — e.g. the QC mock returns "term-1" for the agent).
const AGENT_PANE = "pi";
const SHELL_PANE = "shell";
const PANES = {
	[AGENT_PANE]: { element: terminalOutput, role: "pi", terminalId: undefined },
	[SHELL_PANE]: { element: shellTerminalOutput, role: "shell", terminalId: "shell" },
};
// paneId -> { term, fitAddon, resizeObserver, terminal } for attached panes.
const terminals = new Map();
// The session object this window is attached to (id, workspacePath, profile
// context, …). Retained so the shell-toggle can attach a second terminal against
// the SAME session + active profile — a remote session's shell then runs on the
// remote in the workspace, exactly like the agent.
let activeSession;
let shellOpen = false;
// Serialize shell open/close so a rapid re-toggle during the async attach can't
// leak a backend PTY (a close mid-attach finds no registered terminal yet).
let shellBusy = false;
// The agent terminal's attach record — the historical `currentTerminal`. Kept as
// a thin accessor so the many single-terminal call sites (close/detach guards,
// state) stay readable while output routing goes through the registry.
function agentTerminal() {
	return terminals.get(AGENT_PANE)?.terminal;
}
function agentXterm() {
	return terminals.get(AGENT_PANE)?.term;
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
// (draggedContextId is a tombstone — the context-reorder drag retired with the
// spatial surface; places move by pointer drag, configurePlaceDrag.)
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
closeSessionButton.addEventListener("click", () => closeFocusedSession());
exitSessionButton.addEventListener("click", () => detachFocusedSession());
// Slice 7: ⧉ in the session header opens the CURRENT session in a read-only split pane
// (the live terminal stays in the primary; the new pane shows the header + narration).
document.querySelector("#session-split")?.addEventListener("click", (event) => {
	event.stopPropagation();
	if (screenState.level === "session") openInSplitPane({ ...screenState }, { mirrorPrimary: true });
});
// Back ‹ in the session header rises to the context (same path as Exit): drop the
// terminal attachment and land on the context screen. Esc keeps its own handler below
// (it must exit terminal focus / fullscreen first).
sessionBackButton?.addEventListener("click", () => detachFocusedSession());
toggleShellButton?.addEventListener("click", () => void toggleShellTerminal());
toggleReviewButton?.addEventListener("click", () => void toggleSessionSurface("review"));
toggleDocsButton?.addEventListener("click", () => void toggleSessionSurface("docs"));
// True full-bleed fullscreen: a HUD button + ⌘⇧F / Ctrl⇧F. Only acts while a
// session is focused; the shortcut works even when the terminal owns keyboard
// focus (unlike Esc-detach), so one key always reclaims the whole viewport.
document.querySelector("#toggle-fullscreen")?.addEventListener("click", () => toggleTerminalFullscreen());
document.addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey) || !event.shiftKey) return;
	if (event.key !== "F" && event.key !== "f") return;
	if (!document.body.classList.contains("session-active")) return;
	event.preventDefault();
	toggleTerminalFullscreen();
});
// Slice 7: ⌘W closes the FOCUSED pane when the workspace has ≥2 panes. Uses metaKey +
// preventDefault so it doesn't fight the browser's close-tab default INSIDE Tauri (the
// desktop webview has no tabs); a lone pane never closes (never zero panes).
document.addEventListener("keydown", (event) => {
	if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
	if (event.key !== "w" && event.key !== "W") return;
	if (workspace.panes.length <= 1) return;
	event.preventDefault();
	closeWorkspacePane(workspace.focusedId);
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
		const stops = queryAll(sidebarContextsEl, ".sb-context-h, .sb-fold, .sb-row");
		if (stops.length === 0) return;
		const ix = stops.indexOf(active);
		const next = stops[ix < 0 ? 0 : Math.min(stops.length - 1, Math.max(0, ix + (key === "ArrowDown" ? 1 : -1)))];
		event.preventDefault();
		next?.focus();
		return;
	}
	if ((key === "ArrowRight" || key === "ArrowLeft") && active?.classList?.contains("sb-context-h")) {
		const collapsed = active.getAttribute("aria-expanded") === "false";
		if ((key === "ArrowRight") === collapsed) {
			event.preventDefault();
			active.querySelector(".sb-chev")?.click();
			// The repaint replaced the header node — restore keyboard focus to it.
			const contextId = active.closest(".sb-context")?.dataset.contextId;
			if (contextId) {
				const safeId = String(contextId).replace(/["\\]/g, "\\$&");
				sidebarContextsEl.querySelector(`.sb-context[data-context-id="${safeId}"] .sb-context-h`)?.focus();
			}
		}
	}
});
// Esc exits the full-screen session — but only when the terminal is not focused,
// so Pi still owns Esc while you are typing in it.
document.addEventListener("keydown", (event) => {
	if (event.key !== "Escape") return;
	if (!document.body.classList.contains("session-active")) return;
	const terminal = document.querySelector("#terminal-output");
	if (terminal && terminal.contains(document.activeElement)) return;
	event.preventDefault();
	detachFocusedSession();
});
// Esc at the Context level rises to the Board (fractal slice 4). The session-exit
// handler above runs first and returns early unless a session is focused, so it keeps
// precedence — this only fires on the context canvas. A modal open takes its own Esc.
document.addEventListener("keydown", (event) => {
	if (event.key !== "Escape") return;
	if (document.body.classList.contains("session-active")) return;
	if (!remoteModal.hidden || !contextModal.hidden || (watchModal && !watchModal.hidden)) return;
	if (screenState.level !== "context") return;
	event.preventDefault();
	riseFromContext();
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
	if (document.body.classList.contains("session-active")) {
		const terminal = document.querySelector("#terminal-output");
		if (terminal && terminal.contains(document.activeElement)) return true;
	}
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
		return;
	}
	// Ticket 001: surface keys, live only while the primary shows the board.
	// `f` frames every place; arrows pan (the sidebar's roving ↑/↓ starts on
	// its own focused elements, which isTypingContext/closest guards leave —
	// these only fire when the keystroke lands outside the sidebar).
	if (screenState.level !== "board" || board?.hidden) return;
	if (event.target?.closest?.("#sidebar")) return;
	if (key === "f" || key === "F") {
		event.preventDefault();
		fitCanvas();
		return;
	}
	const CANVAS_PAN_STEP = 80;
	const pan = { ArrowLeft: [CANVAS_PAN_STEP, 0], ArrowRight: [-CANVAS_PAN_STEP, 0], ArrowUp: [0, CANVAS_PAN_STEP], ArrowDown: [0, -CANVAS_PAN_STEP] }[key];
	if (pan) {
		event.preventDefault();
		setCanvasState(panTo(canvasState, canvasState.view.x + pan[0], canvasState.view.y + pan[1]), { persist: false });
		schedulePersistCanvas();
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
	const query = { attention: currentAttention(), panes: workspace.panes, current: screenState };
	const fire = direction === "prev" ? prevFire(query) : nextFire(query);
	if (!fire || !fire.sessionId) return;
	ensurePrimaryFocus();
	void enterSession(fire.sessionId);
}

// (024 slice 6: the digit context-jump retired — digits focus tiles now. Contexts are
// one sidebar click or drag away; jumpPrimaryToContext below survives for drops.)

// Jump the primary flow to a context (used by canvas drops landing on the primary; formerly the
// board level). Detaches a live session first, then lands on the context screen.
function jumpPrimaryToContext(contextId) {
	if (document.body.classList.contains("session-active")) {
		void detachFocusedSession();
	}
	screenState = jumpTo(screenState, { level: "context", contextId });
	commitFocusedScreen();
	renderContextScreen(contextId);
	renderScreen();
	syncScreenHash();
	renderWorkspaceChrome();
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

// New-context modal wiring: open from the board CTA; Escape / × / backdrop close;
// the name field previews the derived storage-safe id; submit runs the flow.
newContextButton.addEventListener("click", () => openContextModal());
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
	watchPrList?.replaceChildren?.(el("p", "watch-quiet", "Loading open PRs…"));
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
	if (!rows.length) rows.push(el("p", "watch-quiet", "No open PRs."));
	watchPrList?.replaceChildren?.(...rows);
}

function watchPrRow(number, title, sub, checked) {
	const row = document.createElement("label");
	row.className = "watch-row";
	const box = document.createElement("input");
	box.type = "checkbox";
	box.checked = checked;
	box.dataset.pr = String(number);
	row.append(box, el("span", "watch-title", title), el("span", "watch-sub", sub));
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
	renderBoardHead();
	renderWire();
	// Deep-link boot (fractal slice 5): the first live board reconciles the hash-seeded
	// screenState. renderBoard already ran reconcile (a gone context/session fell to the
	// nearest surviving ancestor), so consume the seed once here.
	if (deepLinkPending) {
		deepLinkPending = false;
		consumeDeepLink();
	}
	const contexts = Array.isArray(data.contexts) ? data.contexts : [];
	// A board load NEVER auto-attaches a session — the backend/devbox `focusedSession`
	// is ignored here. Attaching is explicit (enterSession); the window owns it. So the
	// load only reconciles the canvas overlay, and only when nothing is attached.
	if (attachedSessionId) return;
	if (contexts.length === 0) {
		showBoardEmpty();
	} else {
		hideBoardOverlay();
	}
}

// Land the boot deep-link on the screen the hash pointed at, now that a live board
// has reconciled screenState (a gone context/session already fell to an ancestor). A
// session re-enters through the normal enterSession path (revive + attach terminal);
// a context renders its screen; a board (or a fallback to it) needs nothing. The hash
// is re-synced so a stale-target fallback rewrites the URL honestly.
function consumeDeepLink() {
	if (screenState.level === "session") {
		void enterSession(screenState.sessionId);
		return;
	}
	if (screenState.level === "context") {
		renderContextScreen(screenState.contextId);
		renderScreen();
	}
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

// --- The Board headline strip -------------------------------------------------
// Fractal slice 3: the fleet folded into one line. boardHeadline() (pure) folds the
// classifier's waiting list into a need-you count + cause breakdown, and reads the
// fleet vitals (sessions, monitors, automation). This paints #board-head from that
// model on every floor repaint + feed batch. When automation is paused it offers a
// one-click Resume all (start every stopped monitor). textContent only.
function renderBoardHead() {
	if (!boardHead) return;
	const groups = classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
	const head = boardHeadline({ attention: groups, board: currentBoardState });

	const children = [];

	if (head.clear) {
		boardHead.classList.add("clear");
		const chip = document.createElement("span");
		chip.className = "bh-count";
		chip.textContent = "✓ all clear";
		children.push(chip);
		const sub = document.createElement("span");
		sub.className = "bh-sub";
		sub.textContent =
			head.sessionCount > 0
				? `${head.sessionCount} session${head.sessionCount === 1 ? "" : "s"} being handled`
				: "no sessions running";
		children.push(sub);
	} else {
		boardHead.classList.remove("clear");
		// The solid red-9 need-you chip — the loudest element on the board. Its hover
		// title spells out the cause fold (biggest first) for a full read without
		// scanning the cards.
		const chip = document.createElement("button");
		chip.type = "button";
		chip.className = "bh-count";
		chip.textContent = `${head.total} need you`;
		const folds = groupWaitingByCause(Array.isArray(groups.waiting) ? groups.waiting : []);
		chip.title = `${folds.map((fold) => `${fold.count} ${fold.label}`).join(" · ")} — press n to jump to the next`;
		// Clicking the loudest chip on the board fires the same router as `n`.
		chip.addEventListener("click", () => fireAttention("next"));
		children.push(chip);
		if (head.causeText) {
			const sub = document.createElement("span");
			sub.className = "bh-sub";
			sub.textContent = head.causeText;
			children.push(sub);
		}
		// The explicit "Next fire" action (data-act="next-fire", kbd n) — same router
		// as the chip and the key. Sits after the cause breakdown in the headline strip.
		const fire = document.createElement("button");
		fire.type = "button";
		fire.className = "btn bh-fire";
		fire.dataset.act = "next-fire";
		fire.title = "Jump to the next fire (n)";
		const fireLabel = document.createElement("span");
		fireLabel.textContent = "Next fire";
		const kbd = document.createElement("kbd");
		kbd.className = "kbd";
		kbd.textContent = "n";
		fire.append(fireLabel, kbd);
		fire.addEventListener("click", () => fireAttention("next"));
		children.push(fire);
	}

	// The right cluster: monitor state dot + count, and Resume all when paused.
	const right = document.createElement("span");
	right.className = "bh-right";
	right.replaceChildren(...monitorsBitNodes(head));
	children.push(right);

	boardHead.replaceChildren(...children);
}

// The monitor vitals nodes for the headline: a state dot (green when every monitor
// is up, amber when any is stopped) + "M/N monitors", plus a Resume all button when
// automation is paused. Returned as an array (no fragment — the headless bootstrap
// stub has no createDocumentFragment).
function monitorsBitNodes(head) {
	const nodes = [];
	const mach = document.createElement("span");
	mach.className = "mach";
	const dot = document.createElement("span");
	dot.className = head.automationPaused ? "dot warn" : "dot ok";
	mach.appendChild(dot);
	const label = document.createElement("span");
	label.textContent = head.automationPaused
		? `automation paused · ${head.monitorsUp}/${head.monitorsAll} monitors`
		: `${head.monitorsUp}/${head.monitorsAll} monitors`;
	mach.appendChild(label);
	nodes.push(mach);

	if (head.automationPaused) {
		const resume = document.createElement("button");
		resume.type = "button";
		resume.className = "btn bh-resume";
		resume.textContent = "Resume all";
		resume.addEventListener("click", () => resumeAllMonitors());
		nodes.push(resume);
	}
	return nodes;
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
function toggleTerminalFullscreen() {
	if (!document.body.classList.contains("session-active")) return;
	const full = document.body.classList.toggle("session-fullscreen");
	const toggle = document.querySelector("#toggle-fullscreen");
	if (toggle) toggle.setAttribute("aria-pressed", full ? "true" : "false");
	// The rail appears/disappears from the row — re-fit so the last terminal row
	// lands inside the padding instead of clipping.
	fitPane(AGENT_PANE);
	if (shellOpen) fitPane(SHELL_PANE);
}

// Paint the canvas state overlay. `variant` is loading | error | empty; the loading
// variant runs the breathing gradient, the others hold a faint static glow behind
// the message. Clearing the WORLD first (the .cv-world node itself must survive —
// it carries the view transform) guarantees a stale profile's contexts never
// linger behind the overlay.
function showBoardOverlay(variant, message) {
	if (!boardOverlay) return;
	(boardWorld ?? board).replaceChildren();
	board.hidden = false;
	boardOverlay.classList.remove("is-loading", "is-error", "is-empty");
	boardOverlay.classList.add(`is-${variant}`);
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
		retry.className = "board-overlay-retry";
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
	cta.className = "board-overlay-cta";
	cta.textContent = "+ New context";
	cta.addEventListener("click", () => openContextModal());
	boardOverlayMessage.append(document.createElement("br"), cta);
}

function hideBoardOverlay() {
	if (!boardOverlay) return;
	boardOverlay.hidden = true;
	boardOverlay.classList.remove("is-loading", "is-error", "is-empty");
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
	if (boardOverlay && !boardOverlay.hidden && !boardOverlay.classList.contains("is-empty")) return;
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
	renderBoardHead();
	renderWire();
	// Fan-out (slice 7): the ONE feed subscription refreshes every SECONDARY pane on
	// every batch — reconcile each against the fresh state and repaint its read-only
	// projection. The primary pane's live screen is handled by the branches below (its
	// card/context/session paths); the secondaries never repaint through those, so drive
	// them here unconditionally. Cheap: it's a no-op when there are no secondary panes.
	if (workspace.panes.length > 1) {
		reconcileSecondaryPanes(currentBoardState);
		renderWorkspaceChrome();
	}
	if (result.needsReload) {
		// Coalesce a burst of event-class records into a single quiet board_get.
		if (feedReloadTimer) clearTimeout(feedReloadTimer);
		feedReloadTimer = feedSetTimer(() => {
			feedReloadTimer = undefined;
			void quietReload();
		}, 300);
		return;
	}
	// A heartbeat-only batch: patch just the touched context cards, and only when the
	// board is actually on screen. While a session is focused the state is already
	// updated above; the detach path repaints from currentBoardState.
	if (result.changedContextIds.length === 0) return;
	// The sidebar is visible in every mode the board isn't (context screen, multi-pane
	// session) — patch its touched context groups BEFORE the board's visibility
	// early-returns below (024 slice 2).
	for (const contextId of result.changedContextIds) repaintSidebarContext(contextId);
	if (document.body.classList.contains("session-active")) return;
	// When the Context screen is open, the board cards are hidden — reconcile the focus
	// (a razed context falls to the board) and repaint the open context from the fresh
	// state instead of the invisible cards behind it.
	if (screenState.level === "context") {
		const next = reconcile(screenState, currentBoardState);
		if (next !== screenState) {
			screenState = next;
			renderScreen();
		}
		if (screenState.level === "context" && result.changedContextIds.includes(screenState.contextId)) {
			renderContextScreen(screenState.contextId);
		}
		return;
	}
	if (boardOverlay && !boardOverlay.hidden) return;
	for (const contextId of result.changedContextIds) {
		repaintContextCard(contextId);
	}
}

// Replace a single context card in place from currentBoardState — never a full
// board.replaceChildren for a heartbeat. The card root carries data-context-id
// (stamped in configureSessionDropTarget), so we find it by that and swap in a fresh
// renderContext for the matching context.
function repaintContextCard(contextId) {
	const contexts = Array.isArray(currentBoardState?.contexts) ? currentBoardState.contexts : [];
	const context = contexts.find((entry) => entry?.id === contextId);
	if (!context) return;
	// Escape the id for the attribute selector without depending on CSS.escape
	// (absent in the headless bootstrap test); a context id is a slug but guard the
	// quote/backslash cases anyway.
	const safeId = String(contextId).replace(/["\\]/g, "\\$&");
	const existing = board.querySelector(`[data-context-id="${safeId}"]`);
	if (!existing || typeof existing.replaceWith !== "function") return;
	// Re-classify so the patched card's chips + cause rows + row states track the live
	// state, exactly as a full renderBoard would. The replacement re-takes the
	// outgoing card's place on the surface (positionPlace).
	const attention = classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
	const next = renderContext(context, attention);
	positionPlace(next, String(contextId));
	existing.replaceWith(next);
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

function renderSidebar(attention) {
	if (!sidebarContextsEl) return;
	const state = currentBoardState;
	// Ticket 001 slice 6: ONE arrangement — the sidebar lists contexts in the
	// canvas's reading order (row-major over places), so moving a place on the
	// surface reorders the sidebar. Unpositioned contexts trail in payload order.
	const contexts = readingOrder(canvasState, Array.isArray(state?.contexts) ? state.contexts : []);
	const groups =
		attention ?? classifyAttention({ board: state, records: recentJournalRecords, now: Date.now() });

	// Rollup: the sidebar's copy of the board headline. Click = `n` (next fire).
	if (sidebarNeedYouEl) {
		const head = boardHeadline({ attention: groups, board: state });
		sidebarNeedYouEl.hidden = head.clear;
		if (!head.clear) {
			sidebarNeedYouEl.replaceChildren(
				el("span", "", `${head.total} need you`),
				el("span", "sb-why", head.causeText),
			);
			// The .sb-why detail truncates with ellipsis — keep the full cause text
			// reachable via the tooltip alongside the action hint.
			sidebarNeedYouEl.title = head.causeText
				? `${head.total} need you — ${head.causeText}. Go to the next session that needs you (n)`
				: "Go to the next session that needs you (n)";
		}
		if (sidebarFootEl) {
			const parts = [`${head.sessionCount} session${head.sessionCount === 1 ? "" : "s"}`];
			if (head.monitorsAll > 0) parts.push(`${head.monitorsUp}/${head.monitorsAll} monitors`);
			sidebarFootEl.replaceChildren(
				el("span", "", parts.join(" · ")),
				...(head.automationPaused ? [el("span", "sb-foot-warn", "· automation paused")] : []),
			);
		}
	}

	if (contexts.length === 0) {
		sidebarContextsEl.replaceChildren(el("p", "sb-empty", "No contexts yet — + New context to start."));
		return;
	}
	sidebarContextsEl.replaceChildren(...contexts.map((context) => renderSidebarContext(context, groups)));
}

function renderSidebarContext(context, attention) {
	const card = contextCard({ context, attention });
	const section = document.createElement("section");
	section.className = "sb-context";
	section.dataset.contextId = card.id;
	const collapsed = sidebarCollapsed.has(card.id);

	// Header: chevron (collapse toggle) + name (descend to the context; ⌘click splits)
	// + the same count chips as the board card. One button, two hit targets — the
	// chevron stops propagation so collapsing never navigates.
	const header = document.createElement("button");
	header.type = "button";
	header.className = "sb-context-h";
	header.setAttribute("aria-expanded", String(!collapsed));
	const chev = el("span", "sb-chev", collapsed ? "▸" : "▾");
	chev.title = collapsed ? "Expand" : "Collapse";
	chev.addEventListener("click", (event) => {
		event.stopPropagation();
		if (sidebarCollapsed.has(card.id)) sidebarCollapsed.delete(card.id);
		else sidebarCollapsed.add(card.id);
		persistSidebarCollapsed();
		repaintSidebarContext(card.id);
	});
	const chips = el("span", "sb-chips");
	chips.replaceChildren(...contextChips(card.chips));
	header.replaceChildren(chev, el("span", "sb-name", card.name), chips);
	header.title = `Open ${card.name} — drag onto the board to move its place, or onto a tile to open it there`;
	configureNavDragSource(header, `context:${card.id}`);
	header.addEventListener("click", (event) => {
		if (event.metaKey || event.ctrlKey) {
			event.preventDefault();
			openInSplitPane(screenStateFromNav(`context:${card.id}`));
			return;
		}
		ensurePrimaryFocus();
		descendToContext(card.id);
	});
	section.appendChild(header);
	if (collapsed) return section;

	// Cause folds lead (the anomaly stays loud), then state rows attention-first.
	for (const fold of card.causeRows) section.appendChild(renderSidebarFold(fold, context));
	const rows = [...card.rows].sort(
		(a, b) => (SIDEBAR_STATE_WEIGHT[a.state] ?? 9) - (SIDEBAR_STATE_WEIGHT[b.state] ?? 9),
	);
	const foldedOrEmpty = card.causeRows.length === 0 && rows.length === 0;
	if (foldedOrEmpty) section.appendChild(el("p", "sb-empty", "no sessions"));
	for (const row of rows) section.appendChild(renderSidebarRow(row, context));
	return section;
}

function renderSidebarFold(fold, context) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "sb-fold";
	button.dataset.nav = `context:${context.id}`;
	button.title = fold.reason ? `“${fold.reason}” — open ${context.name ?? context.id}` : `Open ${context.name ?? context.id}`;
	button.replaceChildren(
		el("span", "", `✕ ${fold.label} ×${fold.count}`),
		el("span", "sb-fold-act", "Retry all"),
	);
	// The row navigates to the context (where the slab lives); the Retry all label is
	// part of the row's promise, so the whole row retries when clicked with Alt? No —
	// keep ONE behavior: click opens the context slab; the retry action stays on the
	// board/context surfaces. (Drag + row actions land in later slices.)
	button.addEventListener("click", (event) => {
		if (event.metaKey || event.ctrlKey) {
			event.preventDefault();
			openInSplitPane(screenStateFromNav(`context:${context.id}`));
			return;
		}
		ensurePrimaryFocus();
		descendToContext(context.id);
	});
	return button;
}

function renderSidebarRow(rowModel, context) {
	const session = (Array.isArray(context.sessions) ? context.sessions : []).find(
		(entry) => String(entry?.id ?? "") === rowModel.id,
	);
	const button = document.createElement("button");
	button.type = "button";
	button.className = "sb-row";
	button.dataset.sessionId = rowModel.id;
	button.dataset.nav = `session:${rowModel.id}`;

	const glyph = el("span", `gl ${ROW_GLYPH_TONE[rowModel.state] ?? "idle"}`, ROW_GLYPH[rowModel.state] ?? "○");

	// Sub-line: live narration wins (the journal feed patches it), branch/status
	// falls back — same precedence as the board row.
	const narration =
		typeof session?.narrationLine === "string" && session.narrationLine.trim() ? session.narrationLine.trim() : "";
	const subText = narration || (session?.branch ? session.branch : (session?.status ?? ""));
	const body = el("span", "sb-body");
	body.replaceChildren(el("span", "sb-title", rowModel.title), el("span", "sb-sub", subText));

	button.replaceChildren(glyph, body, el("span", "age", rowModel.age));
	button.title = subText ? `${rowModel.title} — ${subText}` : rowModel.title;
	configureNavDragSource(button, `session:${rowModel.id}`);
	// Current-subject marker: the primary flow's focused session gets the accent edge.
	if (screenState.level === "session" && screenState.sessionId === rowModel.id) {
		button.setAttribute("aria-current", "true");
	}
	button.addEventListener("click", (event) => {
		if (event.metaKey || event.ctrlKey) {
			event.preventDefault();
			openInSplitPane(screenStateFromNav(`session:${rowModel.id}`));
			return;
		}
		ensurePrimaryFocus();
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
	const existing = sidebarContextsEl.querySelector(`.sb-context[data-context-id="${safeId}"]`);
	if (!existing || typeof existing.replaceWith !== "function") return;
	const attention = classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
	existing.replaceWith(renderSidebarContext(context, attention));
}

// ------------------------------------------------------- canvas drag (024 slice 4)
// Drag a sidebar row / context header onto the canvas: drop ON a tile replaces that
// tile's subject; drop on the canvas GUTTER opens a new tile (same as ⧉/⌘click, cap
// 4). Drag a tile by its head onto a sibling to SWAP grid positions (swapPanes —
// order is the layout). HTML5 DnD, same machinery the board rows already use;
// payloads coexist by dnd type: x-tend-nav (subject) / x-tend-pane (tile swap).
const NAV_DND = "application/x-tend-nav";
const PANE_DND = "application/x-tend-pane";

function configureNavDragSource(el, nav) {
	el.draggable = true;
	el.addEventListener("dragstart", (event) => {
		if (!event.dataTransfer) return;
		event.dataTransfer.setData(NAV_DND, nav);
		event.dataTransfer.setData("text/plain", nav);
		event.dataTransfer.effectAllowed = "copy";
		el.classList.add("dragging");
	});
	el.addEventListener("dragend", () => {
		el.classList.remove("dragging");
		clearCanvasDropHints();
	});
}

function clearCanvasDropHints() {
	if (!wsEl) return;
	wsEl.classList.remove("drop-split");
	for (const pane of queryAll(wsEl, ".pane.drop-target")) pane.classList.remove("drop-target");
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
		const pane = event.target?.closest?.(".pane");
		if (kind === "pane" && !pane) return; // tiles only swap onto tiles
		event.preventDefault();
		event.dataTransfer.dropEffect = kind === "pane" ? "move" : "copy";
		clearCanvasDropHints();
		if (pane) pane.classList.add("drop-target");
		else if (workspace.panes.length < 4) wsEl.classList.add("drop-split");
	});
	wsEl.addEventListener("dragleave", (event) => {
		// Only clear when truly leaving the canvas (not crossing into a child).
		if (event.target === wsEl && !wsEl.contains(event.relatedTarget)) clearCanvasDropHints();
	});
	wsEl.addEventListener("drop", (event) => {
		const kind = canvasDndKind(event);
		if (!kind) return;
		event.preventDefault();
		clearCanvasDropHints();
		const pane = event.target?.closest?.(".pane");
		if (kind === "pane") {
			const draggedId = event.dataTransfer.getData(PANE_DND);
			const targetId = pane?.dataset.paneId;
			if (!draggedId || !targetId) return;
			const next = swapPanes(workspace, draggedId, targetId);
			if (next === workspace) return;
			workspace = next;
			renderWorkspaceChrome();
			return;
		}
		const nav = event.dataTransfer.getData(NAV_DND);
		if (!nav) return;
		if (!pane) {
			// Gutter drop: a new tile, same path as ⧉/⌘click (identity at cap 4).
			openInSplitPane(screenStateFromNav(nav));
			return;
		}
		if (pane.dataset.paneRole === "primary") {
			ensurePrimaryFocus();
			const target = screenStateFromNav(nav);
			// Ticket 001: dropping an ISLAND onto the visible surface MOVES its place
			// to the drop point — the sidebar and the canvas manipulate the same
			// arrangement. Any other case keeps the focused-flow navigation.
			if (target.level === "context" && screenState.level === "board" && movePlaceToClientPoint(target.contextId, event)) {
				return;
			}
			// The primary hosts the live flow — navigate it like a sidebar click.
			if (target.level === "session") void enterSession(target.sessionId);
			else if (target.level === "context") jumpPrimaryToContext(target.contextId);
			return;
		}
		// Secondary tile: replace its subject in place and focus it. One tile per
		// subject — if the dropped subject is already on the canvas (this tile or
		// another, primary included), focus where it lives instead of duplicating.
		const target = screenStateFromNav(nav);
		const existing = findPaneBySubject(workspace, target);
		const targetPaneId = existing ? existing.id : pane.dataset.paneId;
		if (!existing) workspace = setPaneScreen(workspace, targetPaneId, target);
		workspace = focusPane(workspace, targetPaneId);
		renderWorkspaceChrome();
		syncScreenHash();
	});
}
configureCanvasDropTargets();

// Tile heads are the swap handles: dragging one carries its pane id.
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

// Cheap current-subject refresh: toggle the accent edge on the focused session's row
// without rebuilding the list. Called from renderWorkspaceChrome so every navigation
// (enter/detach/jump/split-focus) keeps the sidebar marker honest.
function updateSidebarCurrent() {
	if (!sidebarContextsEl) return;
	const currentId = screenState.level === "session" ? String(screenState.sessionId ?? "") : "";
	for (const row of queryAll(sidebarContextsEl, ".sb-row")) {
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
	if (boardOverlay && !boardOverlay.hidden && !boardOverlay.classList.contains("is-empty")) return;
	const token = boardLoadToken;
	try {
		const response = await invokeTend("tend_board_get", boardRequest());
		if (token !== boardLoadToken) return;
		if (!response?.ok) return; // the safety net + transport reducer own failures
		if (document.body.classList.contains("session-active")) {
			currentBoardState = response.data;
			renderBoardHead();
			renderWire();
			return;
		}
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
	const focusedId = attachedSessionId;
	const contexts = Array.isArray(state?.contexts) ? state.contexts : [];
	const candidates = contexts
		.flatMap((context) => (Array.isArray(context.sessions) ? context.sessions : []))
		.filter((session) => {
			if (!session?.id || session.id === focusedId) return false;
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

function renderBoard(state) {
	currentBoardState = state;
	// Ticket 001 slice 6: the canvas's reading order (row-major over places) is
	// the ONE arrangement — it drives the cards' DOM order (tab order; visual
	// position comes from the coordinates) and the sidebar's list order. The
	// payload order stays untouched; brand-new contexts order by payload until
	// placeContexts packs them below.
	const contexts = readingOrder(canvasState, Array.isArray(state.contexts) ? state.contexts : []);
	// One classifier pass drives the whole board: the headline strip AND each context
	// card's cause-fold rows + row states (failed/waiting/working/…). Pass it down so
	// every card reads the same attention snapshot.
	const attention = classifyAttention({ board: state, records: recentJournalRecords, now: Date.now() });
	const cards = contexts.map((context) => renderContext(context, attention));
	// Ticket 001: contexts are PLACES — prune positions for razed contexts, pack
	// any new ones into free space, and absolutely position each card in the
	// world. The "+ New context" action is a fixed overlay on the viewport now
	// (styles.css .newctx), so nothing is docked into the flow anymore.
	setCanvasState(placeContexts(pruneContexts(canvasState, contexts), contexts));
	contexts.forEach((context, index) => positionPlace(cards[index], String(context?.id ?? "")));
	(boardWorld ?? board).replaceChildren(...cards);
	// A profile with no saved canvas: re-pack once with MEASURED card heights
	// (nominal packing overlaps tall cards), frame everything, then it's theirs.
	if (canvasNeedsFit && contexts.length > 0) {
		canvasNeedsFit = false;
		const measured = contexts.map((context, index) => ({
			id: String(context?.id ?? ""),
			h: cards[index]?.offsetHeight,
		}));
		const packed = packMeasured(canvasState, measured);
		if (packed !== canvasState) {
			setCanvasState(packed);
			contexts.forEach((context, index) => positionPlace(cards[index], String(context?.id ?? "")));
		}
		fitCanvas();
	}
	// Follow the operator's focus across this fresh board: a dismissed session's context
	// survives, a razed context falls to the board. reconcile returns the SAME object when
	// the focus is intact, so a settled board never churns the screen. Then repaint the
	// open Context screen (if any) from the fresh state, and toggle which screen shows.
	screenState = reconcile(screenState, state);
	if (screenState.level === "context") renderContextScreen(screenState.contextId);
	renderScreen();
	// Fan-out (slice 7): the ONE feed subscription drives every pane. Reconcile each
	// pane's screenState against the fresh board (a pane whose subject vanished falls
	// back per reconcile), mirror the focused pane back into the var, and repaint the
	// pane chrome + read-only secondary projections from the same models.
	reconcileAllPanes(state);
	renderWorkspaceChrome();
	// The sidebar re-projects the same snapshot + the same classifier pass (024 slice 2).
	renderSidebar(attention);
	// Whether the window is in the session view (board hidden, full-bleed terminal,
	// `session-active`) is owned by show/hideTerminalPanel — i.e. by local attachment
	// — not by the board payload's focusedSession.
}

// Fan-out reconcile: run the pure screen-model reconcile over EVERY pane against the
// fresh board so a dismissed/moved subject falls back per pane, independently. The
// PRIMARY pane is pinned to the live `screenState` (renderBoard already reconciled it);
// the secondaries reconcile independently. `screenState` is never reassigned here — it
// stays the primary's state, which every primary render path reads.
function reconcileAllPanes(state) {
	workspace = setPaneScreen(workspace, PRIMARY_PANE_ID, screenState);
	// By id, not slice(1): swaps (024 slice 4) can move the primary off slot 0.
	for (const pane of workspace.panes.filter((p) => p.id !== PRIMARY_PANE_ID)) {
		const next = reconcile(pane.screenState, state);
		if (next !== pane.screenState) workspace = setPaneScreen(workspace, pane.id, next);
	}
	// A secondary fell back → its hash may have changed; re-sync when it's focused.
	if (!isPrimaryFocused()) syncScreenHash();
}

// Reconcile ONLY the secondary panes (panes[1..]) against a fresh board — used on the
// heartbeat path, which owns the primary pane's live screen separately. `screenState`
// stays pinned to the primary; a focused secondary that fell back re-syncs the hash.
function reconcileSecondaryPanes(state) {
	for (const pane of workspace.panes.filter((p) => p.id !== PRIMARY_PANE_ID)) {
		const next = reconcile(pane.screenState, state);
		if (next !== pane.screenState) workspace = setPaneScreen(workspace, pane.id, next);
	}
	if (!isPrimaryFocused()) syncScreenHash();
}

// Show the Board screen (head + grid + New-context) or the Context screen per the
// screen-model level; instant swaps. The Session LEVEL is not
// toggled here — the existing session-active terminal panel owns that flow and hides
// every board container via CSS regardless of this level. board.hidden is still driven
// by show/hideTerminalPanel for the terminal takeover, so only touch it for the context
// swap (never un-hide it while a session is focused).
function renderScreen() {
	const onContext = screenState.level === "context";
	if (contextScreenEl) contextScreenEl.hidden = !onContext;
	if (boardHead) boardHead.hidden = onContext;
	if (newContextButton) newContextButton.hidden = onContext;
	// Only the context swap owns .cv-viewport visibility here; the session takeover's
	// board.hidden = true (showTerminalPanel) must not be clobbered.
	if (onContext) board.hidden = true;
	else if (!document.body.classList.contains("session-active")) board.hidden = false;
}

// ---------------------------------------------------------------- pane rendering
// Paint the whole #workspace chrome from the pane model: the data-n layout key, the
// focused-pane underline (n≥2), the primary pane's crumb bar + close button, and the
// read-only secondary panes. Called on every workspace mutation (add/close/focus) and
// on every feed fan-out. The primary pane's SCREEN body is owned by the existing
// render paths (renderScreen/renderBoard/renderContextScreen/renderSessionScreen) — this
// only owns the pane chrome and the secondary projections.
// querySelectorAll that degrades to [] when the result isn't a real, iterable NodeList
// (the headless bootstrap stub returns a non-iterable proxy). Keeps the pane renderer
// safe under both the real DOM and the test stub.
function queryAll(root, selector) {
	const found = root?.querySelectorAll?.(selector);
	if (!found || typeof found[Symbol.iterator] !== "function") return [];
	return Array.from(found);
}

function renderWorkspaceChrome() {
	if (!wsEl) return;
	// Keep the sidebar's current-subject edge in sync with the focused flow — this
	// runs on every navigation and workspace mutation (024 slice 2).
	updateSidebarCurrent();
	const n = workspace.panes.length;
	wsEl.dataset.n = String(n);
	wsEl.dataset.layout = layoutFor(n);
	// A body flag so the session-active takeover (position:fixed) is suppressed while
	// multiple panes are tiled — the primary session pane then stays inside its tile.
	document.body.classList.toggle("multi-pane", n > 1);

	// Primary pane chrome: focus class + crumb + close (close only when n≥2).
	if (primaryPaneEl) {
		primaryPaneEl.classList.toggle("focused", workspace.focusedId === PRIMARY_PANE_ID);
		// 024 slice 4: the primary carries its pane id like the secondaries so drops
		// and swaps can address it; its head is a swap handle too.
		primaryPaneEl.dataset.paneId = PRIMARY_PANE_ID;
		configurePaneDragSource(primaryPaneEl.querySelector(":scope > .pane-head"), PRIMARY_PANE_ID);
		// 024 slice 6: the primary's static ⤢ expands it (wire once).
		const expandEl = primaryPaneEl.querySelector(":scope > .pane-head > .ph-expand");
		if (expandEl && !expandEl.dataset.wired) {
			expandEl.dataset.wired = "1";
			expandEl.addEventListener("click", (event) => {
				event.stopPropagation();
				focusWorkspacePane(PRIMARY_PANE_ID);
				toggleExpandFocusedPane();
			});
		}
		const crumbEl = primaryPaneEl.querySelector(":scope > .pane-head > .pc");
		if (crumbEl) renderPaneCrumb(crumbEl, focusedPaneById(PRIMARY_PANE_ID).screenState);
		// The primary pane can never close (it hosts the singleton containers + the
		// terminal), so its ✕ was always a no-op — hide it unconditionally (slice-8: kill
		// the slice-7 cosmetic wart). Secondary panes keep their real close button.
		const closeEl = primaryPaneEl.querySelector(":scope > .pane-head > .ph-close");
		if (closeEl) closeEl.style.display = "none";
	}

	// Secondary panes: reconcile the DOM sections against the model's non-primary
	// panes (read-only projections; by id, not slice(1) — swaps can move the primary
	// off slot 0). Reuse a section per pane id so a fan-out repaint patches in place.
	const secondary = workspace.panes.filter((p) => p.id !== PRIMARY_PANE_ID);
	const existing = new Map(
		queryAll(wsEl, ':scope > .pane[data-pane-role="secondary"]').map((el) => [el.dataset.paneId, el]),
	);
	const keep = new Set();
	for (const pane of secondary) {
		keep.add(pane.id);
		let el = existing.get(pane.id);
		if (!el) {
			el = buildSecondaryPane(pane.id);
			wsEl.appendChild(el);
		}
		configurePaneDragSource(el.querySelector(":scope > .pane-head"), pane.id);
		el.classList.toggle("focused", workspace.focusedId === pane.id);
		const crumbEl = el.querySelector(":scope > .pane-head > .pc");
		if (crumbEl) renderPaneCrumb(crumbEl, pane.screenState);
		const body = el.querySelector(":scope > .pane-body");
		if (body) body.replaceChildren(projectPane(pane.screenState));
	}
	// Remove sections whose pane closed.
	for (const [id, el] of existing) if (!keep.has(id)) el.remove();

	// 024 slice 4: project the model's pane ORDER onto the DOM — grid cells follow
	// DOM order, so a swap re-slots the sections. Guarded by an order check because
	// appendChild MOVES nodes (detach/reattach) and the primary hosts a live xterm;
	// steady-state renders must not churn it. The per-pane ResizeObserver refits
	// after any resulting size change.
	const want = workspace.panes.map((p) => p.id);
	const have = queryAll(wsEl, ":scope > .pane").map((paneEl) => paneEl.dataset.paneId);
	// "|" delimiter: pane ids are p<digits>, so joins are unambiguous (a raw
	// NUL here used to make every grep treat this file as binary).
	if (want.join("|") !== have.join("|")) {
		const byId = new Map(queryAll(wsEl, ":scope > .pane").map((paneEl) => [paneEl.dataset.paneId, paneEl]));
		for (const id of want) {
			const paneEl = byId.get(id);
			if (paneEl) wsEl.appendChild(paneEl);
		}
	}

	// 024 slice 6: expand-to-focus is view state applied over whatever the model
	// just rendered (self-clears when the expanded pane vanished or n changed).
	applyExpandState();

	// 024 slice 5: every workspace mutation flows through here — persist it.
	persistWorkspace();
}

function focusedPaneById(id) {
	return workspace.panes.find((p) => p.id === id) ?? focusedPane(workspace);
}

// A secondary pane shell: a .pane with a head (crumb + close) and an empty body the
// projection fills. Focus on pointerdown; ✕ closes.
function buildSecondaryPane(id) {
	const section = document.createElement("section");
	section.className = "pane";
	section.dataset.paneRole = "secondary";
	section.dataset.paneId = id;
	const head = document.createElement("header");
	head.className = "pane-head";
	const crumb = document.createElement("span");
	crumb.className = "pc";
	crumb.setAttribute("aria-label", "Pane breadcrumb");
	const expand = document.createElement("button");
	expand.type = "button";
	expand.className = "ph-expand";
	expand.title = "Expand tile (⌘↵)";
	expand.setAttribute("aria-label", "Expand tile");
	expand.textContent = "⤢";
	expand.addEventListener("click", (event) => {
		event.stopPropagation();
		focusWorkspacePane(id);
		toggleExpandFocusedPane();
	});
	const close = document.createElement("button");
	close.type = "button";
	close.className = "ph-close";
	close.title = "Close pane";
	close.setAttribute("aria-label", "Close pane");
	close.textContent = "✕";
	close.addEventListener("click", (event) => {
		event.stopPropagation();
		closeWorkspacePane(id);
	});
	head.append(crumb, expand, close);
	const body = document.createElement("div");
	body.className = "pane-body";
	section.append(head, body);
	section.addEventListener("pointerdown", () => focusWorkspacePane(id));
	return section;
}

// The per-pane breadcrumb (design rule 5). crumbs(state, board) yields the Board /
// Context / Session segments; the last is the current level (inert), earlier ones are
// clickable — but only in the PRIMARY pane (secondary panes are read-only, so their
// segments are inert too). textContent only.
function renderPaneCrumb(el, state) {
	const segments = crumbs(state, currentBoardState);
	const isPrimary = el.closest?.('.pane[data-pane-role="primary"]') != null;
	const nodes = [];
	segments.forEach((segment, index) => {
		if (index > 0) {
			const sep = document.createElement("span");
			sep.className = "sep";
			sep.textContent = "▸";
			nodes.push(sep);
		}
		const seg = document.createElement("span");
		seg.className = "seg";
		const here = index === segments.length - 1;
		if (here) seg.classList.add("here");
		seg.textContent = segment.label;
		seg.title = segment.label;
		// Only the primary pane's earlier segments navigate (jump the live flow).
		if (isPrimary && !here) {
			seg.addEventListener("click", (event) => {
				event.stopPropagation();
				jumpPrimaryTo(segment);
			});
		}
		nodes.push(seg);
	});
	el.replaceChildren(...nodes);
}

// Jump the PRIMARY pane to a crumb segment (Board or Context). Refocuses the primary,
// then re-uses the existing navigation paths so the hash behaves normally.
function jumpPrimaryTo(segment) {
	ensurePrimaryFocus();
	if (document.body.classList.contains("session-active")) {
		// Leaving a focused session: detach first (returns to context/board), then land.
		void detachFocusedSession();
	}
	if (segment.level === "board") {
		screenState = jumpTo(screenState, { level: "board" });
		commitFocusedScreen();
		renderScreen();
		syncScreenHash();
		renderWorkspaceChrome();
	} else if (segment.level === "context" && segment.id) {
		screenState = jumpTo(screenState, { level: "context", contextId: segment.id });
		commitFocusedScreen();
		renderContextScreen(segment.id);
		renderScreen();
		syncScreenHash();
		renderWorkspaceChrome();
	}
}

// A read-only projection of a pane's screen state, built from the live board models —
// a compact board / context / session clone. Non-interactive; the primary pane owns the
// live flow. Rebuilt on every fan-out so it tracks the feed.
function projectPane(state) {
	const wrap = document.createElement("div");
	wrap.className = "pane-proj";
	if (state.level === "session") return projectSession(wrap, state);
	if (state.level === "context") return projectContext(wrap, state);
	return projectBoard(wrap);
}

// A board tile projects the SAME spatial surface, read-only: the same cards at
// the same places, auto-fitted to the tile (own transform — the primary's view
// is the operator's, a projection always frames everything). pointer-events
// are off (CSS .proj-canvas), so the wired card handlers are inert; rebuilt on
// every fan-out like the other projections.
function projectBoard(wrap) {
	const contexts = Array.isArray(currentBoardState?.contexts) ? currentBoardState.contexts : [];
	if (!contexts.length) {
		const quiet = document.createElement("div");
		quiet.className = "proj-quiet";
		quiet.textContent = "No contexts yet.";
		wrap.appendChild(quiet);
		return wrap;
	}
	const attention = classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
	const canvas = document.createElement("div");
	canvas.className = "proj-canvas";
	const world = document.createElement("div");
	world.className = "cv-world";
	for (const context of contexts) {
		const card = renderContext(context, attention);
		positionPlace(card, String(context?.id ?? ""));
		world.appendChild(card);
	}
	canvas.appendChild(world);
	wrap.appendChild(canvas);
	fitProjectedCanvas(canvas, world, contexts);
	return wrap;
}

// Fit a projected surface to its tile. The projection is built detached
// (projectPane returns it, renderWorkspaceChrome inserts it), so the first
// measure can be zero — retry once on the next frame after insertion.
function fitProjectedCanvas(canvas, world, contexts) {
	const apply = () => {
		const rect = canvas.getBoundingClientRect?.();
		const width = rect?.width;
		const height = rect?.height;
		if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return false;
		const fitted = fitView(canvasState, contexts, { width, height }, 0.1);
		const { x, y, z } = fitted.view;
		if (world?.style) world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
		return true;
	};
	if (apply()) return;
	const raf = typeof window.requestAnimationFrame === "function" ? window.requestAnimationFrame : (fn) => setTimeout(fn, 16);
	raf(() => apply());
}

function projectContext(wrap, state) {
	const context = contextById(state.contextId);
	if (!context) {
		const quiet = document.createElement("div");
		quiet.className = "proj-quiet";
		quiet.textContent = "This context is gone.";
		wrap.appendChild(quiet);
		return wrap;
	}
	const attention = classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
	const model = contextScreen({ context, attention });
	const head = document.createElement("div");
	head.className = "proj-sess-head";
	const title = document.createElement("span");
	title.className = "sh-title";
	title.textContent = model.name;
	const meta = document.createElement("span");
	meta.className = "sh-meta";
	meta.textContent = `${model.sessionCount} session${model.sessionCount === 1 ? "" : "s"}`;
	head.append(title, meta);
	wrap.appendChild(head);
	const sessions = Array.isArray(context.sessions) ? context.sessions : [];
	for (const session of sessions) {
		const row = document.createElement("div");
		row.className = "proj-sess-head";
		const rt = document.createElement("span");
		rt.className = "r-title";
		rt.textContent = sessionTitleOf(session) || String(session?.id ?? "");
		const st = document.createElement("span");
		st.className = "age";
		st.textContent = String(session?.status ?? "");
		row.append(rt, st);
		wrap.appendChild(row);
	}
	return wrap;
}

// A session pane beyond the primary shows the session HEADER + a narration TAIL, not a
// live xterm (the pragmatic path — one xterm per session lives in the primary). It
// reads the live session record so the fan-out keeps the tail fresh.
function projectSession(wrap, state) {
	const context = contextById(state.contextId);
	const sessions = Array.isArray(context?.sessions) ? context.sessions : [];
	const session = sessions.find((entry) => String(entry?.id ?? "") === String(state.sessionId));
	const head = document.createElement("div");
	head.className = "proj-sess-head";
	const title = document.createElement("span");
	title.className = "sh-title";
	title.textContent = sessionTitleOf(session) || String(state.sessionId);
	const chip = document.createElement("span");
	chip.className = "chip";
	chip.textContent = String(session?.status ?? "detached");
	head.append(title, chip);
	wrap.appendChild(head);
	const tail = document.createElement("div");
	tail.className = "proj-sess-tail";
	const narration =
		typeof session?.narrationLine === "string" && session.narrationLine.trim() ? session.narrationLine.trim() : "";
	tail.textContent = narration || (session ? "Attached in the primary pane." : "This session is gone.");
	wrap.appendChild(tail);
	return wrap;
}

// Focus a pane by id (design rule 5 pane click). Moves the underline + tracks the
// focused pane in the hash. No terminal/navigation side effects — read-only panes just
// take focus. The global `screenState` var stays pinned to the PRIMARY pane (every
// primary render path reads it), so focusing a secondary must NOT reassign it.
function focusWorkspacePane(id) {
	const next = focusPane(workspace, id);
	if (next === workspace) return;
	workspace = next;
	renderWorkspaceChrome();
	syncScreenHash();
}

// 024 slice 6: expand-to-focus. Pure VIEW state over the untouched pane model —
// the arrangement (and its persistence) never changes; CSS hides the siblings and
// the expanded tile takes the canvas. Any pane-count change (add/close) clears it,
// so a new tile is never born invisible. The per-pane ResizeObserver refits the
// terminal on both edges of the toggle. (The state lets live up by the workspace
// state — bootstrap renders before this section's statements run.)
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
	for (const paneEl of queryAll(wsEl, ":scope > .pane")) {
		paneEl.classList.toggle("expanded", paneEl.dataset.paneId === expandedPaneId);
	}
}

// Close a pane by id (✕ / ⌘W). closePane refocuses a neighbor and never reaches zero.
// Closing the pane that holds the currently-attached session detaches the terminal.
function closeWorkspacePane(id) {
	if (workspace.panes.length <= 1) return;
	const pane = workspace.panes.find((p) => p.id === id);
	const holdsAttached =
		pane && pane.screenState.level === "session" && pane.screenState.sessionId === attachedSessionId;
	// The primary pane can't be closed (it hosts the singleton containers); a ✕ on it is
	// a no-op guard. Secondary panes are the closable ones.
	if (id === PRIMARY_PANE_ID) return;
	const next = closePane(workspace, id);
	if (next === workspace) return;
	workspace = next;
	// If the closed pane held the attached session (only possible if it was the primary —
	// guarded above — but keep the rule explicit), detach the terminal.
	if (holdsAttached && document.body.classList.contains("session-active")) {
		void detachFocusedSession();
	}
	// `screenState` stays pinned to the primary pane — closing a secondary never
	// changes what the primary renders. If focus fell back to the primary, screenState
	// already equals its state.
	renderWorkspaceChrome();
	syncScreenHash();
}

// Open a screen target in a NEW focused pane (⧉ / ⌘click). Capped at 4. The target
// carries its screen state; the new pane renders read-only. The primary pane and the
// live flow are untouched — this is purely additive.
// One tile per subject: a subject already on the canvas (any pane, primary included)
// is FOCUSED, not duplicated — sidebar rows, cards, and tiles are projections of the
// same model. `mirrorPrimary` exempts the primary from the match for the session
// screen's own ⧉, whose whole point is a second tile of the live session.
function openInSplitPane(target, { mirrorPrimary = false } = {}) {
	if (!target) return;
	const existing = findPaneBySubject(workspace, target, mirrorPrimary ? [PRIMARY_PANE_ID] : []);
	if (existing) {
		const next = focusPane(workspace, existing.id);
		if (next === workspace) return;
		workspace = next;
		renderWorkspaceChrome();
		syncScreenHash();
		return;
	}
	const next = addPane(workspace, target);
	if (next === workspace) return; // cap 4
	workspace = next;
	// The new pane is read-only and focused; `screenState` stays pinned to the primary
	// pane so the live flow (and the primary's rendered screen) is untouched.
	renderWorkspaceChrome();
	syncScreenHash();
}

// Parse a data-nav id ("board" | "context:<id>" | "session:<id>") into a screen-model
// state, resolving a session's owning context off the live board so the pane crumb is
// complete.
function screenStateFromNav(nav) {
	if (!nav || nav === "board") return { level: "board" };
	const [kind, rest] = String(nav).split(/:(.+)/);
	if (kind === "context" && rest) return { level: "context", contextId: rest };
	if (kind === "session" && rest) {
		const contextId = ownerContextId(currentBoardState, rest);
		return contextId ? { level: "session", contextId, sessionId: rest } : { level: "board" };
	}
	return { level: "board" };
}

// A ⧉ split button for a card/row nav target. Hover-revealed (CSS). Click (or the
// row/card's ⌘click) opens that target in a new pane.
function splitButton(nav) {
	const btn = document.createElement("button");
	btn.type = "button";
	btn.className = "split";
	btn.dataset.split = nav;
	btn.title = "Open in a split pane (⌘click)";
	btn.setAttribute("aria-label", "Open in a split pane");
	btn.textContent = "⧉";
	btn.addEventListener("click", (event) => {
		event.stopPropagation();
		openInSplitPane(screenStateFromNav(nav));
	});
	return btn;
}

// Descend into a context from an ctx-head click. The clicked card grows into the WHOLE
// context screen (design rule 2): measure the source card, paint the context screen but
// hold it invisible, fly the flyer from the card rect to the screen rect, and reveal on
// land. A no-op (identity) if the id is missing or we're not at the board — descend
// guards that. `srcEl` is the clicked .ctx-card; without it (or under reduced motion)
// the swap is instant.
function descendToContext(contextId) {
	// The descent always runs on the primary pane (it owns the context screen).
	// Refocus it first so a click that started while a secondary pane was focused
	// still drives the live flow. 024 slice 7: an instant cut — the morph flights
	// retired with the agent-manager IA (sidebar/drag/digits are the navigation).
	ensurePrimaryFocus();
	const next = descend(screenState, { contextId });
	if (next === screenState) return;
	screenState = next;
	commitFocusedScreen();
	renderContextScreen(contextId);
	renderScreen();
	renderWorkspaceChrome();
	syncScreenHash();
	if (contextScreenEl?.scrollTo) contextScreenEl.scrollTo(0, 0);
}

// Rise one level toward the board (back button / Esc at context level). The context
// screen shrinks back into the card it grew out of (design rule 2, ascent): measure the
// leaving screen, swap back to the board, scroll the origin card into view FIRST (so the
// flyer targets where the card actually is), hold it, fly the shrink, and on land reveal
// it + slate-5 flash. A no-op (identity) if we're already at the board — rise guards it.
function riseFromContext() {
	ensurePrimaryFocus();
	const next = rise(screenState);
	if (next === screenState) return;
	screenState = next;
	commitFocusedScreen();
	renderScreen();
	renderWorkspaceChrome();
	syncScreenHash();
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

// Paint the slim Session screen header (fractal slice 5) from the live screen-model +
// board snapshot. attachedSessionId is the terminal's source of truth; this reads
// screenState (which followed it in enterSession) for the breadcrumb, and the owning
// context/session records for the title, meta (workspace/branch · age), and the
// error banner shown when the session is failed. The state badge is #terminal-state,
// owned by setTerminalState — untouched here.
function renderSessionScreen() {
	if (screenState.level !== "session") return;
	const context = contextById(screenState.contextId);
	const sessions = Array.isArray(context?.sessions) ? context.sessions : [];
	const session = sessions.find((entry) => String(entry?.id ?? "") === String(screenState.sessionId));

	// Breadcrumb: Board / Context / Session. Board + Context segments are clickable
	// (jump the pane to that level); the current session segment is inert.
	renderSessionCrumb(crumbs(screenState, currentBoardState));

	if (sessionTitle) {
		sessionTitle.textContent = sessionTitleOf(session) || screenState.sessionId;
		sessionTitle.title = sessionTitle.textContent;
	}
	if (sessionMeta) sessionMeta.textContent = sessionMetaText(session, context);

	// Error banner: only failed sessions get it, with the backend's lastError sanitized
	// to a single mono line. Every other state hides it.
	if (sessionError) {
		const failed = String(session?.status ?? "").toLowerCase() === "failed";
		const message = failed ? sanitizeErrorLine(session?.lastError ?? session?.error) : "";
		if (message) {
			sessionError.textContent = `✕ ${message}`;
			sessionError.hidden = false;
		} else {
			sessionError.textContent = "";
			sessionError.hidden = true;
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
function renderSessionCrumb(trail) {
	if (!sessionCrumb) return;
	sessionCrumb.replaceChildren();
	trail.forEach((crumb, index) => {
		if (index > 0) {
			const sep = document.createElement("span");
			sep.className = "sep";
			sep.textContent = "▸";
			sessionCrumb.appendChild(sep);
		}
		const isLast = index === trail.length - 1;
		if (isLast) {
			const here = document.createElement("span");
			here.className = "seg here";
			here.textContent = crumb.label;
			sessionCrumb.appendChild(here);
			return;
		}
		const seg = document.createElement("button");
		seg.type = "button";
		seg.className = "seg";
		seg.textContent = crumb.label;
		seg.addEventListener("click", () => jumpToCrumb(crumb));
		sessionCrumb.appendChild(seg);
	});
}

// A breadcrumb-segment click jumps the screen to that level. Board + context are the
// only clickable ancestors of a session; both leave the terminal by detaching first
// (so the takeover releases) then landing on the target screen.
function jumpToCrumb(crumb) {
	if (crumb.level === "board") {
		screenState = jumpTo(screenState, { level: "board" });
	} else if (crumb.level === "context") {
		screenState = jumpTo(screenState, { level: "context", contextId: crumb.id });
	} else {
		return;
	}
	commitFocusedScreen();
	// Leaving the session: drop the terminal attachment, then show the target screen.
	if (document.body.classList.contains("session-active")) {
		void detachToScreen();
		return;
	}
	if (screenState.level === "context") renderContextScreen(screenState.contextId);
	renderScreen();
	renderWorkspaceChrome();
	syncScreenHash();
}

// Detach the terminal but keep the already-set screenState target (a breadcrumb jump
// past the session's own context). detachFocusedSession rises exactly one level; here
// we've already teleported, so tear the panel down and render the current target.
async function detachToScreen() {
	const sessionId = attachedSessionId;
	const target = screenState;
	hideTerminalPanel();
	// hideTerminalPanel can't know about a multi-level jump; restore the target it
	// clobbered nothing on (screenState is module state, untouched) and paint it.
	screenState = target;
	commitFocusedScreen();
	if (screenState.level === "context") renderContextScreen(screenState.contextId);
	renderScreen();
	renderWorkspaceChrome();
	syncScreenHash();
	if (!sessionId) return;
	setConnection("Detaching");
	const detached = await invokeTend("tend_session_detach", { state: currentBoardState, sessionId });
	setConnection(detached.ok ? "Live" : "Blocked");
	void loadBoard();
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
function renderContextScreen(contextId) {
	if (!contextScreenEl) return;
	const context = contextById(contextId);
	if (!context) return;
	const attention = classifyAttention({ board: currentBoardState, records: recentJournalRecords, now: Date.now() });
	const model = contextScreen({ context, attention });

	const children = [renderScreenHead(model)];
	const body = document.createElement("div");
	body.className = "ctx-body";

	const attention_col = document.createElement("div");
	attention_col.className = "col-att";
	for (const slab of model.slabs) attention_col.appendChild(renderSlab(slab, context));
	for (const group of model.groups) attention_col.appendChild(renderStateGroup(group, context));
	if (!model.slabs.length && !model.groups.length) {
		const quiet = document.createElement("div");
		quiet.className = "side-quiet";
		quiet.textContent = "Nothing needs attention on this context.";
		attention_col.appendChild(quiet);
	}
	body.appendChild(attention_col);

	const side = document.createElement("div");
	side.className = "col-side";
	side.appendChild(renderMachinerySection(context));
	body.appendChild(side);

	children.push(body);
	contextScreenEl.replaceChildren(...children);
}

// The screen header: a back ‹ button (rise), the context name, "N sessions" meta, and
// the state chips. Mirrors the ctx-head chips so the descent reads continuous.
function renderScreenHead(model) {
	const head = document.createElement("div");
	head.className = "scr-head";

	const main = document.createElement("div");
	main.className = "sh-main";

	const back = document.createElement("button");
	back.type = "button";
	back.className = "back";
	back.textContent = "‹";
	back.title = "Back to the board (Esc)";
	back.setAttribute("aria-label", "Back to the board");
	back.addEventListener("click", () => riseFromContext());
	main.appendChild(back);

	const title = document.createElement("span");
	title.className = "sh-title";
	title.textContent = model.name;
	main.appendChild(title);

	for (const chip of contextChips(model.chips)) main.appendChild(chip);

	const meta = document.createElement("span");
	meta.className = "sh-meta";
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
	const slabEl = document.createElement("div");
	slabEl.className = "slab";

	const headEl = document.createElement("div");
	headEl.className = "slab-head";
	const glyph = document.createElement("span");
	glyph.className = "gl bad";
	glyph.textContent = "✕";
	headEl.appendChild(glyph);
	const label = document.createElement("b");
	label.textContent = `${slab.label} ×${slab.count}`;
	headEl.appendChild(label);
	const age = document.createElement("span");
	age.className = "age";
	age.textContent = slab.age ? `oldest ${slab.age}` : "";
	headEl.appendChild(age);

	const actions = document.createElement("span");
	actions.className = "actions";
	const retryAll = document.createElement("button");
	retryAll.type = "button";
	retryAll.className = "btn";
	retryAll.textContent = `Retry all ${slab.count}`;
	retryAll.title = `Retry ${slab.count} failed session${slab.count === 1 ? "" : "s"}`;
	retryAll.addEventListener("click", (event) => {
		event.stopPropagation();
		void retryCauseGroup(slab.sessionIds);
	});
	const dismissAll = document.createElement("button");
	dismissAll.type = "button";
	dismissAll.className = "btn danger";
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
		const reason = document.createElement("div");
		reason.className = "slab-reason";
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
	row.className = "sl-row";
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
	glyph.className = "gl bad";
	glyph.textContent = "✕";

	const title = document.createElement("span");
	title.className = "rt";
	title.textContent = member.title;
	title.title = member.title;

	const acts = document.createElement("span");
	acts.className = "acts";
	const retry = document.createElement("button");
	retry.type = "button";
	retry.textContent = "Retry";
	retry.title = "Revive and open this session";
	retry.addEventListener("click", (event) => {
		event.stopPropagation();
		void enterSession(member.id);
	});
	const dismiss = document.createElement("button");
	dismiss.type = "button";
	dismiss.textContent = "Dismiss";
	dismiss.title = "Dismiss this session (archive the record)";
	dismiss.addEventListener("click", (event) => {
		event.stopPropagation();
		void dismissSessionFromContext(session);
	});
	acts.append(retry, dismiss);

	const age = document.createElement("span");
	age.className = "age";
	age.textContent = member.age;

	row.replaceChildren(glyph, title, acts, age, splitButton(`session:${member.id}`));
	return row;
}

// A hairline state group: a micro-label header with the state name + count, then the
// board row builder reused verbatim (kill ✕, drag, row-click enter all carry over) so a
// session reads identically on the board and the context.
function renderStateGroup(group, context) {
	const groupEl = document.createElement("div");
	groupEl.className = "grp";

	const label = document.createElement("div");
	label.className = "grp-label";
	label.appendChild(document.createTextNode(`${group.label} `));
	const cnt = document.createElement("span");
	cnt.className = "cnt";
	cnt.textContent = String(group.rows.length);
	label.appendChild(cnt);
	groupEl.appendChild(label);

	for (const row of group.rows) groupEl.appendChild(renderSession(row, context));
	return groupEl;
}

// The machinery column: the monitors as mon-cards WITH their live action buttons (the
// board card foot only shows compact one-liners now — the actionable rendering lives
// here). Reuses monitorActionButton → operateMonitor / runMonitorOnce, and the health /
// meta helpers, so the pinned monitor-action wiring stays true.
function renderMachinerySection(context) {
	const section = document.createElement("div");
	section.className = "side-sec";
	const heading = document.createElement("h4");
	heading.textContent = "Machinery";
	section.appendChild(heading);

	const monitors = Array.isArray(context.monitors) ? context.monitors : [];
	if (!monitors.length) {
		const quiet = document.createElement("div");
		quiet.className = "side-quiet";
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

	const card = document.createElement("div");
	card.className = "mon-card";
	if (running) card.classList.add("ok");

	const name = document.createElement("div");
	name.className = "mon-name";
	const dot = document.createElement("span");
	dot.className = running ? "dot ok" : "dot warn";
	name.appendChild(dot);
	const nameLabel = document.createElement("span");
	nameLabel.className = "mn-label";
	nameLabel.textContent = monitorTitle(monitor);
	name.appendChild(nameLabel);
	const st = document.createElement("span");
	st.className = "st";
	st.textContent = scheduler.status ?? "stopped";
	name.appendChild(st);
	card.appendChild(name);

	const meta = document.createElement("div");
	meta.className = "mon-meta";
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

	const actions = document.createElement("div");
	actions.className = "monitor-actions";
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
		watch.className = "btn monitor-action monitor-watch";
		watch.textContent = "◉ Watch PRs";
		watch.title = "Choose which PRs this monitor babysits (opt-in)";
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

function renderContext(context, attention) {
	// Two kinds of context share the board: agent contexts hold Pi sessions; UI Contexts
	// hold UI Elements that agent contexts draw into via monitors (ticket 018). The
	// storage `kind` is always "context" (board_get's record filter); `contextKind`
	// distinguishes agent vs ui at the product level.
	if (context.contextKind === "ui") return renderUiContext(context);
	const node = contextTemplate.content.firstElementChild.cloneNode(true);
	// The pure context model: cause-fold rows (failures collapsed by cause), state rows
	// (the remaining sessions classified failed/waiting/working/done/idle), state chips,
	// and the machinery mirror. Everything the card paints comes off this model.
	const card = contextCard({ context, attention });
	configureSessionDropTarget(node, context);
	configurePlaceDrag(node);
	// Eyebrow shows the context's automation mode (manual vs automatic), not the
	// id — the id is just the slugified name and duplicated the title below it.
	node.querySelector(".ctx-kind").textContent = context.sessionStartPolicy ?? "";
	node.querySelector(".ctx-name").textContent = card.name;
	node.querySelector(".ctx-chips").replaceChildren(...contextChips(card.chips));
	// ctx-head descends into the Context screen (instant cut). A pointer DRAG on the
	// head moves the place on the surface (configurePlaceDrag) — a plain click
	// (under the 4px claim threshold) navigates.
	const icHead = node.querySelector(".ctx-head");
	icHead.dataset.nav = `context:${card.id}`;
	// ⌘/Ctrl-click opens the context in a NEW pane instead of descending.
	icHead.addEventListener("click", (event) => {
		// A completed place drag ends in a click on the same head — swallow it.
		if (consumePlaceDragClick()) return;
		if (event.metaKey || event.ctrlKey) {
			event.preventDefault();
			openInSplitPane(screenStateFromNav(`context:${card.id}`));
			return;
		}
		descendToContext(card.id);
	});
	// The ⧉ hover affordance (design rule 5): explicit open-in-split.
	icHead.appendChild(splitButton(`context:${card.id}`));
	node.querySelector(".ctx-n").textContent = `${card.sessionCount} session${card.sessionCount === 1 ? "" : "s"}`;
	renderMonitorList(node, context);
	// ctx-rows: cause-fold rows first (the anomaly, led by a red edge bar), then the
	// per-session state rows. Both are keyed to live session ids so the feed can patch
	// narration in place.
	const causeRows = card.causeRows.map((row) => renderCauseRow(row, context));
	const stateRows = card.rows.map((row) => renderSession(row, context));
	node.querySelector(".ctx-rows").replaceChildren(...causeRows, ...stateRows);
	configureNewSession(node, context);
	const boardSections = node.querySelector(".board-sections");
	boardSections.replaceChildren(...renderSections(context.boardSections));
	// A context may also author a top-level SURFACE — an agent-authored custom card
	// bound to the context's own live record (name, session count, etc.), rendered
	// inert through the same view-schema path as section surfaces (ticket 018).
	const contextSurface = renderSurface(context.surface?.blocks ?? context.board?.surface?.blocks, context);
	if (contextSurface) boardSections.appendChild(contextSurface);
	return node;
}

// The ctx-head state chips, from the context model's chip counts. Count chips carry
// state color where state IS (bad/warn/ok tones); a paused monitor gets a warn chip.
// Zero-count states render nothing — a calm context carries no chrome.
function contextChips(chips) {
	const nodes = [];
	const chip = (cls, text) => {
		const span = document.createElement("span");
		span.className = `chip ${cls}`;
		span.textContent = text;
		return span;
	};
	if (chips.failed > 0) nodes.push(chip("bad", `✕ ${chips.failed}`));
	if (chips.waiting > 0) nodes.push(chip("warn", `◆ ${chips.waiting}`));
	if (chips.working > 0) nodes.push(chip("ok", `● ${chips.working}`));
	if (chips.paused) nodes.push(chip("warn", "paused"));
	return nodes;
}

// One cause-fold row: a red-edged row leading the context's ctx-rows. Glyph ✕, the
// fold label + count, the quoted (truncated) reason, the oldest member's age, and a
// Retry all that re-enters every folded session (the board's recovery gesture).
const CAUSE_REASON_MAX = 48;
function renderCauseRow(model, context) {
	const row = document.createElement("div");
	row.className = "row cause";
	row.dataset.nav = `context:${context.id}`;

	const glyph = document.createElement("span");
	glyph.className = "gl bad";
	glyph.textContent = "✕";

	const title = document.createElement("span");
	title.className = "r-title";
	title.textContent = `${model.label} ×${model.count}`;

	const reason = document.createElement("span");
	reason.className = "r-sub";
	reason.textContent = model.reason ? `“${smartTruncate(model.reason, CAUSE_REASON_MAX)}”` : "";
	reason.title = model.reason || "";

	const age = document.createElement("span");
	age.className = "age";
	age.textContent = model.age;

	const retry = document.createElement("button");
	retry.type = "button";
	retry.className = "btn";
	retry.textContent = "Retry all";
	retry.title = `Retry ${model.count} failed session${model.count === 1 ? "" : "s"}`;
	retry.addEventListener("click", (event) => {
		event.stopPropagation();
		void retryCauseGroup(model.sessionIds);
	});

	row.replaceChildren(glyph, title, reason, age, retry);
	return row;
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

// The BOARD card foot (fractal slice 4): monitors compact to one-line .mach entries —
// a state dot + name + running/note, NO action buttons. The actionable rendering
// (start/stop/run-now) moved to the Context screen's mon-cards. This fixes slice-3 taste
// flag 1 (the old bordered monitor sub-cards on the board).
function renderMonitorList(node, context) {
	const list = node.querySelector(".monitor-list");
	const monitors = Array.isArray(context.monitors) ? context.monitors : [];
	if (!monitors.length) {
		list.hidden = true;
		list.replaceChildren();
		return;
	}
	list.hidden = false;
	list.replaceChildren(...monitors.map(renderMonitorMach));
}

// One compact board-foot monitor line: dot (ok when running, warn otherwise) + name +
// a terse status ("running", or the health warning / note when stopped). One-line,
// truncating — the full detail + controls live on the Context screen.
function renderMonitorMach(monitor) {
	const scheduler = monitorScheduler(monitor);
	const running = scheduler.status === "running";
	const line = document.createElement("span");
	line.className = "mach";

	const dot = document.createElement("span");
	dot.className = running ? "dot ok" : "dot warn";
	line.appendChild(dot);

	const text = running ? "running" : monitorHealthText(monitor) || String(monitor?.note ?? scheduler.status ?? "stopped");
	const label = `${monitorTitle(monitor)} · ${text}`;
	line.appendChild(document.createTextNode(label));
	line.title = label;
	return line;
}

function monitorActionButton({ action, icon, label, monitorId }) {
	const button = document.createElement("button");
	button.type = "button";
	button.className = "monitor-action";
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
function renderUiContext(context) {
	const node = contextTemplate.content.firstElementChild.cloneNode(true);
	node.classList.add("ui-context");
	// UI Context cards are places too — movable on the surface by their head.
	// (Their data-context-id is stamped by positionPlace at paint time.)
	configurePlaceDrag(node);
	const elements = Array.isArray(context.uiElements) ? context.uiElements : [];
	node.querySelector(".ctx-kind").textContent = "UI Context";
	node.querySelector(".ctx-name").textContent = context.name ?? context.id;
	node.querySelector(".ctx-n").textContent =
		`${elements.length} element${elements.length === 1 ? "" : "s"}`;
	// UI Contexts have no sessions and no "+ New session" affordance.
	node.querySelector(".ctx-rows").remove();
	node.querySelector(".context-new-session").remove();

	const surface = node.querySelector(".board-sections");
	surface.classList.add("ui-context-surface");
	if (!elements.length) {
		const empty = document.createElement("p");
		empty.className = "ui-muted ui-context-empty";
		empty.textContent = "No elements yet — connect an agent context here to draw.";
		surface.replaceChildren(empty);
		return node;
	}
	surface.replaceChildren(...elements.map(renderUiElement));
	return node;
}

// One UI Element: a small "from <source>" provenance label plus the inert, bound HTML.
function renderUiElement(element) {
	const card = document.createElement("div");
	card.className = "ui-element";
	if (element?.sourceContext) {
		const source = document.createElement("p");
		source.className = "ui-element-source";
		source.textContent = `from ${element.sourceContext}`;
		card.appendChild(source);
	}
	const mounted = mountMarkup(element?.html, element?.data ?? {}, { onIntent: executeIntent });
	if (mounted) card.appendChild(mounted);
	return card;
}

// A state row's glyph + tone by state (fractal glyph set): ✕ failed / ◆ waiting /
// ● working / ○ idle / ✓ done. The .gl tone classes carry the state color.
const ROW_GLYPH = { failed: "✕", waiting: "◆", working: "●", idle: "○", done: "✓" };
const ROW_GLYPH_TONE = { failed: "bad", waiting: "warn", working: "ok", idle: "idle", done: "done" };

// One per-session state row, painted from the pure context-model row ({id, state,
// title, age}) but carrying the LIVE session record for narration / drag / kill.
// Per the prototype the row is a DIV (not a button) with inner spans, so the kill
// ✕ can be a normal child; a click on the row background enters the session, inner
// buttons stopPropagation.
function renderSession(rowModel, context) {
	// The row model classifies + titles the session; the live record (found by id)
	// supplies narration, activity, status, and drag identity.
	const session =
		(Array.isArray(context.sessions) ? context.sessions : []).find((entry) => String(entry?.id ?? "") === rowModel.id) ??
		{ id: rowModel.id, title: rowModel.title, status: rowModel.state };

	const row = document.createElement("div");
	row.className = "row";
	if (rowModel.state === "done") row.classList.add("done-row");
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
	glyph.className = `gl ${ROW_GLYPH_TONE[rowModel.state] ?? "idle"}`;
	glyph.textContent = ROW_GLYPH[rowModel.state] ?? "○";

	const title = document.createElement("span");
	title.className = "r-title";
	if (activity === "turn") {
		const dot = document.createElement("span");
		dot.className = "session-activity-dot";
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
	const sub = document.createElement("span");
	sub.className = narration ? "r-sub mono" : "r-sub";
	sub.textContent = subText;
	sub.title = subText;

	const age = document.createElement("span");
	age.className = "age";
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
	kill.className = "session-kill";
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
	const line = board.querySelector(`.row[data-session-id="${session.id}"]`);
	line?.classList.add("is-closing");
	const response = await invokeTend("tend_session_close", { sessionId: session.id, archive });
	if (!response.ok) {
		line?.classList.remove("is-closing");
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
	row.classList.add("is-dragging");
	row.setAttribute("aria-grabbed", "true");
	document.body.classList.add("session-drag-active");
	if (!event.dataTransfer) return;
	event.dataTransfer.effectAllowed = "move";
	event.dataTransfer.setData("application/x-tend-session", JSON.stringify(draggedSession));
	event.dataTransfer.setData("text/plain", session.id);
}

function finishSessionDrag(row) {
	row.classList.remove("is-dragging");
	row.setAttribute("aria-grabbed", "false");
	clearSessionDropState();
	draggedSession = undefined;
}

// (Ticket 001: the tend-board-order store + the slice-13 context-REORDER drag
// retired — on the spatial surface, positions ARE the arrangement; the sidebar
// and card DOM order derive from readingOrder(canvasState). The ctx-head is now
// the place-move handle: configurePlaceDrag, a pointer drag, not HTML5 DnD.)

function configureSessionDropTarget(node, context) {
	if (!context?.id) return;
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
		// Ticket 001 slice 4: remember where the row LEFT from, so the repaint
		// after the runtime move can FLIP it into its new place — the move is a
		// visible gesture, not a teleport.
		const fromRect = document.querySelector?.(".is-dragging")?.getBoundingClientRect?.();
		if (Number.isFinite(fromRect?.left) && Number.isFinite(fromRect?.top)) {
			pendingSessionFlip = { sessionId: session.sessionId, fromRect: { left: fromRect.left, top: fromRect.top } };
		}
		void moveSession(session.sessionId, context.id);
	});
}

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
	for (const node of document.querySelectorAll(".ctx-card.is-drop-target")) {
		node.classList.remove("is-drop-target");
	}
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

function configureNewSession(node, context) {
	const ns = context.newSession;
	const wrap = node.querySelector(".context-new-session");
	if (!ns || (ns.input !== "branch" && ns.input !== "pr")) {
		wrap.hidden = true;
		return;
	}
	wrap.hidden = false;
	node.querySelector(".new-session-label").textContent = ns.label ?? "New session";
	const cta = node.querySelector(".new-session-cta");
	setNewSessionState(node, "Ready");

	// Branch contexts (e.g. Working) need no input: "+ New session" just creates a
	// fresh session on the default branch — no form, no choices to make.
	if (ns.input === "branch") {
		node.querySelector(".new-session-form").hidden = true;
		cta.addEventListener("click", () => createSessionDirect(node, context));
		return;
	}

	// PR contexts (e.g. Reviewers) require picking a PR, so show the picker form.
	const form = node.querySelector(".new-session-form");
	const picker = node.querySelector(".new-session-pr-picker");
	node.querySelector(".new-session-branch").hidden = true;
	picker.hidden = false;
	node.querySelector(".new-session-prompt").hidden = ns.promptField === false;
	node.querySelector(".new-session-fresh-wrap").hidden = ns.freshToggle === false;
	// Same custom glass dropdown as the connection profile. Session names are
	// assigned automatically at creation, so picking a PR no longer toggles any
	// naming control — the PR's title just becomes the auto-name context.
	const dropdown = createCustomDropdown({
		trigger: picker.querySelector(".new-session-pr-trigger"),
		menu: picker.querySelector(".new-session-pr-menu"),
		placeholder: "Select a PR…",
	});
	prDropdowns.set(node, dropdown);

	cta.addEventListener("click", () => toggleNewSessionForm(node, context));
	form.addEventListener("submit", (event) => submitNewSession(event, node, context));
}

function toggleNewSessionForm(node, context) {
	const form = node.querySelector(".new-session-form");
	const opening = form.hidden;
	form.hidden = !opening;
	if (!opening) return;
	if (context.newSession.input === "pr") {
		node.querySelector(".new-session-pr-trigger")?.focus();
		loadPrOptions(node, context);
	} else {
		node.querySelector(".new-session-branch")?.focus();
	}
}

// Lazily fetch the context's open PRs and populate the picker. Each option's
// dataset carries the head ref + title (branch/title), exactly as the old
// <select> options did, so submitNewSession can derive the branch without a
// second round-trip.
async function loadPrOptions(node, context) {
	const dropdown = prDropdowns.get(node);
	const picker = node.querySelector(".new-session-pr-picker");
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
	const promptField = node.querySelector(".new-session-prompt");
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
			node.querySelector(".new-session-branch").value.trim() || (ns.defaultBranch ?? "main");
	}
	if (ns.freshToggle !== false) {
		request.forceNew = node.querySelector(".new-session-fresh").checked;
	}
	const prompt =
		ns.promptField === false ? "" : node.querySelector(".new-session-prompt").value.trim();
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
	const promptField = node.querySelector(".new-session-prompt");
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
	const row = document.createElement("div");
	row.className = "row is-pending";
	const spinner = document.createElement("span");
	spinner.className = "session-spinner gl";
	spinner.setAttribute("aria-hidden", "true");
	const title = document.createElement("span");
	title.className = "r-title";
	title.textContent = pendingRowTitle(node, context);
	const meta = document.createElement("span");
	meta.className = "r-sub";
	meta.textContent = "cloning…";
	row.replaceChildren(spinner, title, meta);
	node.querySelector(".ctx-rows").append(row);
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
	const promptField = node.querySelector(".new-session-prompt");
	const prompt = promptField && !promptField.hidden ? promptField.value.trim() : "";
	if (prompt) return prompt;
	return node.querySelector(".new-session-branch").value.trim() || "New session";
}

function setNewSessionState(node, label) {
	const pill = node.querySelector(".new-session-state");
	if (!pill) return;
	pill.textContent = label;
	pill.dataset.state = String(label).toLowerCase().replaceAll(" ", "-");
}

function setNewSessionFormDisabled(node, disabled) {
	for (const el of node.querySelectorAll(
		".new-session-branch, .new-session-pr-trigger, .new-session-prompt, .new-session-fresh, .new-session-start",
	)) {
		el.disabled = disabled;
	}
	node.querySelector(".new-session-cta").disabled = disabled;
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

// The event/row items of a section, in newest-first order. A section carries EITHER
// full local event records (`section.events`) or the remote board adapter's compact
// rows (`section.rows`); both are handled the same way downstream via the field
// accessors below. Local events already arrive newest-first (sorted desc in
// tend_state.rs); remote rows are taken in the order the devbox produced them.
function sectionItems(section) {
	if (Array.isArray(section?.events)) return section.events;
	if (Array.isArray(section?.rows)) return section.rows;
	return [];
}

// Statuses that mean an event is wedged and needs a human — a section holding any
// of these gets a "stuck" badge so it can't hide behind a count.
const STUCK_EVENT_STATUSES = new Set(["failed", "dead_lettered", "dead-lettered", "errored", "error"]);

// A one-line, textContent-safe preview of an event/row: its status, a short payload
// hint (title / type / preview from either shape), and when it last moved.
function sectionEventLineText(item) {
	const status = eventStatus(item);
	const hint = eventPreview(item);
	const when = compactTime(eventUpdatedAt(item));
	const parts = [];
	if (status) parts.push(status);
	if (hint) parts.push(hint);
	if (when && when !== "never") parts.push(when);
	return parts.join(" · ") || "event";
}

function eventStatus(item) {
	const status = item?.status ?? item?.state;
	return typeof status === "string" && status.trim() ? status.trim() : "";
}

function eventUpdatedAt(item) {
	return item?.updatedAt ?? item?.fields?.updatedAt ?? "";
}

// A short human hint for an event line, tolerant of both shapes: a remote row's
// title, else a payload title/name/summary, else the event type. Kept to one line.
function eventPreview(item) {
	const candidate =
		item?.title ??
		item?.fields?.title ??
		item?.payload?.title ??
		item?.payload?.name ??
		item?.payload?.summary ??
		item?.type ??
		item?.payload?.type ??
		"";
	const text = typeof candidate === "string" ? candidate.trim() : "";
	if (!text) return "";
	return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

function renderSections(sections) {
	if (!Array.isArray(sections) || sections.length === 0) return [];
	return sections.map((section) => {
		const items = sectionItems(section);
		const wrapper = document.createElement("div");
		wrapper.className = "board-section";
		const label = document.createElement("p");
		label.className = "section-label";
		label.textContent = section.config?.label ?? section.title ?? section.config?.id ?? section.id ?? "Queue";
		wrapper.appendChild(label);

		// If the section authored a `blocks` surface, draw an inert card per event,
		// bound to that event's live data. Otherwise show the newest few event lines
		// (status + preview + time) instead of a bare count, so the inbox is legible
		// without opening the session.
		const blocks = section.config?.blocks;
		if (Array.isArray(blocks) && blocks.length) {
			if (items.length === 0) {
				const empty = document.createElement("p");
				empty.className = "section-value";
				empty.textContent = section.config?.empty ?? "Nothing waiting";
				wrapper.appendChild(empty);
			} else {
				for (const item of items) {
					const surface = renderSurface(blocks, item);
					if (surface) wrapper.appendChild(surface);
				}
			}
		} else if (items.length === 0) {
			const empty = document.createElement("p");
			empty.className = "section-value";
			empty.textContent = section.config?.empty ?? "Nothing waiting";
			wrapper.appendChild(empty);
		} else {
			// A stuck badge whenever ANY event in the section is failed/dead-lettered,
			// so a wedged queue can't hide behind "3 waiting".
			if (items.some((item) => STUCK_EVENT_STATUSES.has(eventStatus(item)))) {
				const stuck = document.createElement("span");
				stuck.className = "section-stuck";
				stuck.textContent = "stuck";
				stuck.title = "One or more events failed or were dead-lettered.";
				label.appendChild(stuck);
			}
			for (const item of items.slice(0, 3)) {
				const line = document.createElement("p");
				line.className = "section-event-row";
				if (STUCK_EVENT_STATUSES.has(eventStatus(item))) line.dataset.stuck = "true";
				line.textContent = sectionEventLineText(item);
				wrapper.appendChild(line);
			}
			if (items.length > 3) {
				const more = document.createElement("p");
				more.className = "section-event-more";
				more.textContent = `+${items.length - 3} more`;
				wrapper.appendChild(more);
			}
		}
		return wrapper;
	});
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
		pendingSessionFlip = undefined;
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
		pendingSessionFlip = undefined;
		setConnection("Blocked");
		showBoardError(`Couldn’t move session ${sessionId}.`, response.code, response.message, () => void loadBoard());
		return;
	}
	setConnection("Live");
	await loadBoard();
	// The fresh board is painted — play the drop-to-landing FLIP.
	runPendingSessionFlip();
}

async function enterSession(sessionId) {
	// The terminal always attaches in the primary pane, so refocus it before the
	// descent (a click that began while a secondary pane was focused still lands
	// here). 024 slice 7: an instant cut — the descent flight retired.
	ensurePrimaryFocus();
	setConnection("Opening");
	const state = await invokeTend("tend_board_get", boardRequest());
	if (!state.ok) {
		setConnection("Offline");
		return;
	}
	const enterRequest = { state: state.data, sessionId, alivePids: [] };
	const entered = await invokeTend("tend_session_enter", enterRequest);
	setConnection(entered.ok ? "Focused" : "Blocked");
	if (entered.ok) {
		const board = boardStateFromSessionResult(state.data, entered.data);
		// The window owns attachment; screenState FOLLOWS it. Descend the screen-model
		// to this session's level (works from a board row, a context row, or a slab row)
		// by locating its owning context in the fresh board, so the header breadcrumb and
		// the deep-link hash reflect where the terminal actually is.
		const contextId = ownerContextId(board, sessionId);
		if (contextId) {
			screenState = jumpTo(screenState, { level: "session", contextId, sessionId });
			commitFocusedScreen();
		}
		renderBoard(board);
		await attachFocusedTerminal(entered.data.session);
		renderSessionScreen();
		renderWorkspaceChrome();
		syncScreenHash();
	}
}

// Find the id of the context (context) that currently owns a session, off a board
// snapshot. The session screen-model needs its contextId to descend; deep-link boot
// and enter both resolve it from the live board rather than trusting the caller.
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

async function detachFocusedSession() {
	const sessionId = attachedSessionId;
	// Detach is local first: drop this window's attachment and return to the canvas
	// immediately, regardless of the backend. The session keeps running in its mux;
	// the detach call is best-effort bookkeeping (marks it running, records lastPrompt).
	hideTerminalPanel();
	// Rise the screen-model out of the session back to its context and show that screen
	// (the terminal takeover hid every board container; renderScreen swaps them back).
	// attachedSessionId is already cleared by hideTerminalPanel, so the hash follows.
	if (screenState.level === "session") {
		screenState = rise(screenState);
		commitFocusedScreen();
		if (screenState.level === "context") renderContextScreen(screenState.contextId);
		renderScreen();
		renderWorkspaceChrome();
		syncScreenHash();
	}
	if (!sessionId) return;
	setConnection("Detaching");
	const detachRequest = { state: currentBoardState, sessionId };
	const detached = await invokeTend("tend_session_detach", detachRequest);
	setConnection(detached.ok ? "Live" : "Blocked");
	if (detached.ok) {
		// A session may have added or changed contexts (e.g. an authoring session that
		// scaffolded + synced one), so reflect that instantly, then hot-reload.
		renderBoard(boardStateFromSessionResult(currentBoardState, detached.data));
	}
	void loadBoard();
}

// Close stops the Pi process for the focused session (detach leaves it running);
// it is the only user action that kills the PTY. After the kill we detach to
// clear focus and return to the board.
async function closeFocusedSession() {
	const agent = agentTerminal();
	if (!agent?.sessionId) {
		await detachFocusedSession();
		return;
	}
	// Close the side shell first (best-effort) so its PTY never outlives the
	// session, then stop the agent.
	await closeShellTerminal();
	const request = buildTerminalCloseRequest(agent);
	setTerminalState("Closing");
	const closed = await invokeTend("tend_session_terminal_close", request);
	if (!closed.ok) {
		setTerminalState("Blocked");
		noteSession(`${closed.code}: ${closed.message}\n`);
		return;
	}
	await detachFocusedSession();
}

async function attachFocusedTerminal(session) {
	if (!session?.id) return;
	attachedSessionId = session.id;
	activeSession = session;
	setTerminalState("Attaching");
	showTerminalPanel();
	const attached = await invokeTend(
		"tend_session_terminal_attach",
		buildTerminalAttachRequest(session, { ...terminalDimensions(), role: "pi" }),
	);
	if (!attached.ok) {
		setTerminalState("Blocked");
		noteSession(`${attached.code}: ${attached.message}\n`);
		setConnection("Blocked");
		return;
	}
	const pane = registerTerminal(AGENT_PANE, attached.data);
	ensureTerminalEventStream(attached.data);
	if (pane?.term) {
		pane.term.reset();
		if (attached.data.history) pane.term.write(attached.data.history);
		fitPane(AGENT_PANE);
		pane.term.focus();
	}
	setTerminalState(attached.data.status ?? "Attached");
	setConnection("Attached");
}

// --- Side shell terminal (HUD toggle) ---------------------------------------
// Opens/closes a SECOND terminal in the focused session: a login shell in the
// session workspace, attached with role:"shell" + terminalId:"shell" against the
// same session object + active profile. On a remote session the shell therefore
// runs on the remote host in the workspace, mirroring the agent.
async function toggleShellTerminal() {
	// Ignore a click while an open/close is mid-flight — otherwise a close that
	// races an in-flight attach leaves an orphaned backend shell PTY.
	if (shellBusy) return;
	shellBusy = true;
	try {
		if (shellOpen) {
			await closeShellTerminal();
			return;
		}
		await openShellTerminal();
	} finally {
		shellBusy = false;
	}
}

async function openShellTerminal() {
	if (shellOpen || !activeSession?.id) return;
	shellOpen = true;
	setShellToggle(true);
	if (shellTerminalOutput) shellTerminalOutput.hidden = false;
	// Re-fit the agent now that it shares the row, so both panes size correctly.
	fitPane(AGENT_PANE);
	const attached = await invokeTend(
		"tend_session_terminal_attach",
		buildTerminalAttachRequest(activeSession, {
			...terminalDimensions(SHELL_PANE),
			role: "shell",
			terminalId: "shell",
		}),
	);
	if (!attached.ok) {
		shellOpen = false;
		setShellToggle(false);
		if (shellTerminalOutput) shellTerminalOutput.hidden = true;
		fitPane(AGENT_PANE);
		noteSession(`${attached.code}: ${attached.message}\n`);
		return;
	}
	const pane = registerTerminal(SHELL_PANE, attached.data);
	ensureTerminalEventStream(attached.data, SHELL_PANE);
	if (pane?.term) {
		pane.term.reset();
		if (attached.data.history) pane.term.write(attached.data.history);
		requestAnimationFrame(() => {
			fitPane(SHELL_PANE);
			pane.term.focus();
		});
	}
}

async function closeShellTerminal() {
	if (!shellOpen && !terminals.has(SHELL_PANE)) return;
	shellOpen = false;
	setShellToggle(false);
	const record = terminals.get(SHELL_PANE)?.terminal;
	closeTerminalEventStream(SHELL_PANE);
	disposeTerminal(SHELL_PANE);
	if (shellTerminalOutput) shellTerminalOutput.hidden = true;
	// Return the agent to full width, then re-fit it into the reclaimed space.
	requestAnimationFrame(() => fitPane(AGENT_PANE));
	if (record?.sessionId) {
		await invokeTend("tend_session_terminal_close", buildTerminalCloseRequest(record));
	}
}

function setShellToggle(on) {
	if (!toggleShellButton) return;
	toggleShellButton.setAttribute("aria-pressed", on ? "true" : "false");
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
	return [...remoteModal.querySelectorAll("button:not([disabled]), input:not([disabled]), .remote-host-row")].filter(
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
	remoteRescan?.classList.add("is-spinning");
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
		remoteRescan?.classList.remove("is-spinning");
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
		remoteHostList.querySelector(".remote-host-row")?.focus();
	}
}

function renderRemoteHostsMessage(text) {
	const li = document.createElement("li");
	li.className = "remote-host-empty";
	li.textContent = text;
	remoteHostList.replaceChildren(li);
}

function remoteHostRow(entry) {
	const host = typeof entry === "string" ? entry : entry?.host ?? "";
	const hostname = entry && typeof entry === "object" ? entry.hostname : undefined;
	const li = document.createElement("li");
	li.className = "remote-host-row";
	li.setAttribute("role", "option");
	li.setAttribute("aria-selected", "false");
	li.tabIndex = 0;
	li.dataset.host = host;

	const icon = document.createElement("span");
	icon.className = "remote-host-icon";
	icon.innerHTML = REMOTE_HOST_ICON;

	const meta = document.createElement("span");
	meta.className = "remote-host-meta";
	const name = document.createElement("span");
	name.className = "remote-host-name";
	name.textContent = host;
	meta.append(name);
	// Show the resolved address as a subtitle, like Codex — but only when it adds
	// information (skip when HostName just repeats the alias).
	if (hostname && hostname !== host) {
		const sub = document.createElement("span");
		sub.className = "remote-host-sub";
		sub.textContent = hostname;
		meta.append(sub);
	}

	const radio = document.createElement("span");
	radio.className = "remote-host-radio";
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
			const rows = [...remoteHostList.querySelectorAll(".remote-host-row")];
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
	for (const row of remoteHostList.querySelectorAll(".remote-host-row")) {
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
	// 024 slice 5: each profile keeps its own tile arrangement — the old one is
	// already persisted (every mutation saves), adopt the new one. No-op when the
	// profile key is unchanged (boot re-activation, reconnects). The spatial
	// canvas (positions + view) follows the same per-profile rule.
	adoptWorkspaceForProfile();
	adoptCanvasForProfile();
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

async function writeTerminalData(paneId, data) {
	const record = terminals.get(paneId)?.terminal;
	if (!record?.sessionId) {
		return { ok: false, code: "TERMINAL_DETACHED", message: "No attached Pi session" };
	}
	return invokeTend("tend_session_terminal_write", buildTerminalWriteRequest(record, data));
}

async function resizeTerminalSession(paneId, dimensions) {
	const record = terminals.get(paneId)?.terminal;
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
		setTerminalState("Events unavailable");
	}
}

// Open (or re-open) the SSE stream for the attached terminal under the serve
// transport. The frame is `event: tend:session-terminal-output` with a data
// line whose JSON is the SAME payload shape the Tauri listener receives, so it
// flows straight into handleTerminalEvent. EventSource auto-reconnects; on a
// reconnect gap, re-attach replays full history (TerminalManager keeps it).
function ensureTerminalEventStream(terminal, paneId = AGENT_PANE) {
	const serve = window.__TEND_SERVE__;
	if (!serve || !terminal?.sessionId) return;
	closeTerminalEventStream(paneId);
	const source = new EventSource(serveEventStreamUrl(serve, terminal));
	source.addEventListener(TERMINAL_OUTPUT_EVENT, (event) => {
		handleTerminalEvent(parseServeEventData(event.data));
	});
	if (paneId === AGENT_PANE) source.onerror = () => setTerminalState("Events reconnecting");
	eventSources.set(paneId, source);
}

function closeTerminalEventStream(paneId) {
	if (paneId === undefined) {
		for (const [id] of eventSources) closeTerminalEventStream(id);
		return;
	}
	const source = eventSources.get(paneId);
	if (source) {
		source.close();
		eventSources.delete(paneId);
	}
}

function handleTerminalEvent(payload) {
	// Route by the payload's terminalId to the owning pane so the agent ("pi")
	// and side shell ("shell") streams never bleed into each other.
	const { terminalId: paneId, action } = routeTerminalEvent(payload, terminals);
	if (action.kind === "output") {
		terminals.get(paneId)?.term?.write(action.data);
		return;
	}
	if (action.kind === "status") {
		// Only the agent terminal drives the session status pill; a shell exit
		// closes its pane silently.
		if (paneId === SHELL_PANE) {
			void closeShellTerminal();
			return;
		}
		setTerminalState(action.status);
		return;
	}
	if (action.kind === "error") {
		if (paneId !== SHELL_PANE) setTerminalState("error");
		noteSession(`${action.message}\n`);
	}
}

function showTerminalPanel() {
	// Entering the session view: the terminal takes over the viewport. These were
	// previously derived from the board's focusedSession in renderBoard; they now
	// follow local attachment so the devbox's focus can't flip the window.
	sessionPanel.hidden = false;
	board.hidden = true;
	closeSessionButton.disabled = false;
	document.body.classList.add("session-active");
	hideBoardOverlay();
	ensurePane(AGENT_PANE);
	fitPane(AGENT_PANE);
	agentXterm()?.focus();
}

function hideTerminalPanel() {
	// Leaving the session view → back to the canvas, attached to nothing. Tear the
	// shell pane down first so a stale side terminal can never bleed into the next
	// session, then dispose the agent and reset all per-session terminal state.
	attachedSessionId = undefined;
	activeSession = undefined;
	// Reset the session surface back to the terminal so the next session opens on
	// the terminal, not a stale review/docs panel.
	resetSessionSurface();
	closeTerminalEventStream();
	shellOpen = false;
	setShellToggle(false);
	disposeTerminal(SHELL_PANE);
	if (shellTerminalOutput) shellTerminalOutput.hidden = true;
	disposeTerminal(AGENT_PANE);
	sessionPanel.hidden = true;
	board.hidden = false;
	closeSessionButton.disabled = true;
	document.body.classList.remove("session-active");
	// Leaving the session view drops fullscreen so the next session opens with the
	// rail visible (fullscreen is a per-session, transient preference).
	document.body.classList.remove("session-fullscreen");
	document.querySelector("#toggle-fullscreen")?.setAttribute("aria-pressed", "false");
	setTerminalState("Detached");
}

// Build (once per session view) the xterm for a pane and wire its input/resize
// to that pane's terminalId. Returns the registry entry, creating a bare one
// (no attach record yet) so attach can fill in `.terminal`.
function ensurePane(paneId) {
	const existing = terminals.get(paneId);
	if (existing?.term) return existing;
	const def = PANES[paneId];
	if (!def?.element) return existing;
	const TerminalCtor = window.Terminal;
	if (typeof TerminalCtor !== "function") {
		setTerminalState("Blocked");
		noteSession("terminal unavailable: xterm assets failed to load\n");
		return undefined;
	}
	// The terminal CHROME (background/foreground/cursor/selection) is derived from
	// the app's --term-* CSS tokens at construction (terminalChromeTheme), so xterm
	// stays welded to the active theme's always-dark terminal well with zero
	// hardcoded chrome hex — and re-derives when the theme switches (applyTheme).
	// The 16-color ANSI palette below is terminal CONTENT (not app chrome) and
	// stays a fixed table, tuned toward the Radix hues. (Truecolor output from Pi —
	// via COLORTERM — bypasses this.)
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
	term.open(def.element);
	term.onData((data) => {
		writeTerminalData(paneId, data).then((sent) => {
			if (sent && !sent.ok && paneId === AGENT_PANE) {
				setTerminalState("Blocked");
				noteSession(`${sent.code}: ${sent.message}\n`);
			}
		});
	});
	term.onResize((size) => resizeTerminalSession(paneId, size));
	const entry = { ...(existing ?? {}), term, fitAddon, terminal: existing?.terminal };
	terminals.set(paneId, entry);
	// Per-pane ResizeObserver: fit whenever THIS pane's box changes (split toggle,
	// window resize). This — not just the window resize — is what lands the last
	// row inside the bottom padding instead of clipping it.
	if (typeof ResizeObserver === "function") {
		entry.resizeObserver = new ResizeObserver(() => fitPane(paneId));
		entry.resizeObserver.observe(def.element);
	}
	return entry;
}

// Record the attach response for a pane, creating its xterm on demand. Panes are
// keyed by logical id ("pi"/"shell"); the record's real terminalId (which may be
// the mock's "term-1") is what output routing matches on.
function registerTerminal(paneId, attachData) {
	const entry = ensurePane(paneId) ?? terminals.get(paneId);
	if (entry) {
		entry.terminal = attachData;
		terminals.set(paneId, entry);
	}
	return entry;
}

function disposeTerminal(paneId) {
	const entry = terminals.get(paneId);
	if (!entry) return;
	entry.resizeObserver?.disconnect();
	try {
		entry.term?.dispose();
	} catch {
		/* already gone */
	}
	terminals.delete(paneId);
}

function fitPane(paneId) {
	const fitAddon = terminals.get(paneId)?.fitAddon;
	if (!fitAddon) return;
	try {
		fitAddon.fit();
	} catch {
		/* container not measurable yet */
	}
}

function terminalDimensions(paneId = AGENT_PANE) {
	const term = terminals.get(paneId)?.term;
	if (term && term.cols && term.rows) return { cols: term.cols, rows: term.rows };
	return {};
}

function noteSession(text) {
	if (!sessionNotice) return;
	sessionNotice.textContent = `${sessionNotice.textContent}${text}`.slice(-4000);
	sessionNotice.scrollTop = sessionNotice.scrollHeight;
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
async function toggleSessionSurface(surface) {
	if (!document.body.classList.contains("session-active")) return;
	// Clicking the active panel's toggle a second time returns to the terminal.
	if (sessionSurface === surface) {
		setSessionSurface("terminal");
		return;
	}
	setSessionSurface(surface);
	if (surface === "review") await renderReviewPanel();
	else if (surface === "docs") await renderDocsPanel();
}

function setSessionSurface(surface) {
	sessionSurface = surface;
	const showTerminal = surface === "terminal";
	if (sessionTerminals) sessionTerminals.hidden = !showTerminal;
	if (reviewPanel) reviewPanel.hidden = surface !== "review";
	if (docsPanel) docsPanel.hidden = surface !== "docs";
	toggleReviewButton?.setAttribute("aria-pressed", surface === "review" ? "true" : "false");
	toggleDocsButton?.setAttribute("aria-pressed", surface === "docs" ? "true" : "false");
	if (showTerminal) {
		// The terminal reclaims the region — re-fit so xterm tracks the layout.
		fitPane(AGENT_PANE);
		if (shellOpen) fitPane(SHELL_PANE);
		agentXterm()?.focus();
	}
}

function resetSessionSurface() {
	setSessionSurface("terminal");
	if (reviewPanel) reviewPanel.replaceChildren();
	if (docsPanel) docsPanel.replaceChildren();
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

// --- Review panel (Spec B) --------------------------------------------------
// Per-panel live state: the last snapshot's sources + the diffHash the current
// drafts were made against, so a Refresh that moves the diff can flag stale
// drafts instead of silently rebasing them.
let reviewState = null;

async function renderReviewPanel() {
	const session = activeSession;
	const sessionId = attachedSessionId;
	if (!reviewPanel || !sessionId || !session) return;
	reviewPanel.replaceChildren(reviewMessage("Loading review…", "loading"));
	const baseRef = reviewState?.baseRef;
	const request = { sessionId };
	if (baseRef) request.baseRef = baseRef;
	const response = await invokeTend("tend_session_review_snapshot", request);
	if (!response.ok) {
		reviewPanel.replaceChildren(
			reviewMessage(`${response.code ?? "ERROR"}: ${response.message ?? "review snapshot failed"}`, "error"),
		);
		return;
	}
	const sources = Array.isArray(response.data?.preview?.sources) ? response.data.preview.sources : [];
	reviewState = {
		sessionId,
		baseRef,
		sources,
		// The tab currently shown; keep the prior choice if it still exists.
		activeSourceId: sources.some((s) => s.id === reviewState?.activeSourceId)
			? reviewState.activeSourceId
			: sources[0]?.id,
	};
	paintReviewPanel();
}

function paintReviewPanel() {
	if (!reviewPanel || !reviewState) return;
	const { sessionId, sources } = reviewState;
	reviewPanel.replaceChildren();

	// Header: title + Refresh + Approve/Reject.
	const header = el("div", "review-header");
	header.appendChild(el("span", "review-title", "Review"));
	const controls = el("div", "review-controls");
	const refresh = button("Refresh", "review-refresh");
	refresh.addEventListener("click", () => void renderReviewPanel());
	controls.appendChild(refresh);
	const activeSource = sources.find((s) => s.id === reviewState.activeSourceId) ?? sources[0];
	if (activeSource) {
		const approve = button("Approve", "review-approve");
		approve.addEventListener("click", () => void decideReview("approve", activeSource));
		const reject = button("Reject", "review-reject");
		reject.addEventListener("click", () => void decideReview("reject", activeSource));
		controls.append(approve, reject);
	}
	header.appendChild(controls);
	reviewPanel.appendChild(header);

	if (sources.length === 0 || sources.every((s) => (s.files ?? []).length === 0)) {
		reviewPanel.appendChild(reviewMessage("Clean tree — nothing to review.", "empty"));
		return;
	}

	// Source tabs (working-tree / branch-range) when both are present.
	if (sources.length > 1) {
		const tabs = el("div", "review-tabs");
		for (const source of sources) {
			const tab = button(source.title ?? source.id, "review-tab");
			tab.setAttribute("aria-pressed", source.id === reviewState.activeSourceId ? "true" : "false");
			tab.addEventListener("click", () => {
				reviewState.activeSourceId = source.id;
				paintReviewPanel();
			});
			tabs.appendChild(tab);
		}
		reviewPanel.appendChild(tabs);
	}

	if (!activeSource) return;
	const scope = activeSource.diffHash;
	const drafts = loadDrafts(sessionId, scope);
	// Stale-draft notice: drafts exist under a DIFFERENT diffHash than the current
	// source. Never silently rebase — surface it, keep the old drafts addressable.
	const staleScopes = Object.keys(readDraftStore(sessionId)).filter(
		(key) => key !== scope && !key.startsWith("doc:") && loadDrafts(sessionId, key).length > 0,
	);
	if (staleScopes.length > 0) {
		reviewPanel.appendChild(
			reviewMessage("Diff changed since some drafts were written — those drafts are held against the older diff.", "stale"),
		);
	}
	if (activeSource.truncated) {
		reviewPanel.appendChild(reviewMessage("Diff truncated — showing the first portion only.", "truncated"));
	}

	const body = el("div", "review-body");
	// Left file rail: path + status + counts, click-to-scroll.
	const rail = el("div", "review-file-rail");
	const parsed = parseUnifiedDiff(activeSource.diff ?? "");
	const fileNodes = new Map();
	for (const file of parsed.files) {
		const row = button("", "review-file-link");
		row.appendChild(el("span", "review-file-path", file.path));
		const badge = el("span", "review-file-badge", fileStatus(file));
		badge.dataset.status = fileStatus(file);
		row.appendChild(badge);
		row.appendChild(el("span", "review-file-counts", `+${file.additions} −${file.deletions}`));
		row.addEventListener("click", () => fileNodes.get(file.path)?.scrollIntoView({ block: "start" }));
		rail.appendChild(row);
	}
	body.appendChild(rail);

	// Diff pane: sticky per-file header + line rows with old/new gutters.
	const diffPane = el("div", "review-diff-pane");
	for (const file of parsed.files) {
		const fileEl = el("div", "review-file");
		fileNodes.set(file.path, fileEl);
		const fileHeader = el("div", "review-file-header");
		fileHeader.appendChild(el("span", "review-file-path", file.path));
		fileHeader.appendChild(el("span", "review-file-counts", `+${file.additions} −${file.deletions}`));
		fileEl.appendChild(fileHeader);
		for (const line of file.lines) {
			fileEl.appendChild(reviewLineRow(file, line, { sessionId, scope, drafts, source: activeSource }));
		}
		diffPane.appendChild(fileEl);
	}
	body.appendChild(diffPane);
	reviewPanel.appendChild(body);

	// Footer: N local comments · Send to agent.
	reviewPanel.appendChild(reviewFooter(sessionId, scope));
}

// One diff line + its draft chips, as a fragment (the row, then a chips holder
// when drafts anchor here). The NEW-side gutter of a non-removed line is the
// comment affordance (Codex interaction): a click opens an inline composer
// anchored to that line; its drafts render as chips below.
function reviewLineRow(file, line, ctx) {
	const fragment = document.createDocumentFragment();
	const row = el("div", "review-line");
	row.dataset.kind = line.kind;
	row.appendChild(el("span", "review-gutter review-gutter-old", numText(line.oldLineNumber)));
	const newGutter = el("span", "review-gutter review-gutter-new", numText(line.newLineNumber));
	row.appendChild(newGutter);
	const sign = line.kind === "add" ? "+" : line.kind === "remove" ? "−" : line.kind === "hunk" ? "" : " ";
	row.appendChild(el("span", "review-line-content", `${sign}${line.content ?? ""}`));

	// Only real new-side lines are commentable (add/context carry a new line no.).
	if (line.kind === "add" || line.kind === "context") {
		newGutter.classList.add("is-commentable");
		newGutter.setAttribute("role", "button");
		newGutter.title = "Comment on this line";
		newGutter.addEventListener("click", () => openLineComposer(row, file, line, ctx));
	}
	fragment.appendChild(row);

	// Existing drafts anchored to this new line render as chips beneath it.
	const mine = ctx.drafts.filter(
		(draft) => draft.anchor?.file === file.path && draft.anchor?.lineStart === line.newLineNumber,
	);
	if (mine.length > 0) {
		const holder = el("div", "review-line-drafts");
		holder.dataset.draftFor = `${line.newLineNumber}:${file.path}`;
		for (const draft of mine) holder.appendChild(draftChip(draft, ctx));
		fragment.appendChild(holder);
	}
	return fragment;
}

function draftChip(draft, ctx) {
	const chip = el("div", "review-draft-chip");
	if (draft.sent) chip.classList.add("is-sent");
	chip.appendChild(el("span", "review-draft-text", draft.text));
	if (!draft.sent) {
		const edit = button("Edit", "review-draft-edit");
		edit.addEventListener("click", () => editDraft(draft, ctx));
		const del = button("Delete", "review-draft-delete");
		del.addEventListener("click", () => deleteDraft(draft, ctx));
		chip.append(edit, del);
	} else {
		chip.appendChild(el("span", "review-draft-tag", "sent"));
	}
	return chip;
}

function openLineComposer(row, file, line, ctx, existing) {
	// One composer at a time per row.
	row.parentElement?.querySelector(".review-composer")?.remove();
	const composer = el("div", "review-composer");
	const label = el("div", "review-composer-label", "Local comment");
	const textarea = document.createElement("textarea");
	textarea.className = "review-composer-input";
	textarea.rows = 3;
	if (existing) textarea.value = existing.text;
	const actions = el("div", "review-composer-actions");
	const cancel = button("Cancel", "review-composer-cancel");
	cancel.addEventListener("click", () => composer.remove());
	const submit = button("Comment", "review-composer-submit");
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
		paintReviewPanel();
	});
	actions.append(cancel, submit);
	composer.append(label, textarea, actions);
	row.after(composer);
	textarea.focus();
}

function editDraft(draft, ctx) {
	const row = reviewPanel.querySelector(`[data-draft-for="${draft.anchor.lineStart}:${draft.anchor.file}"]`)?.previousElementSibling;
	if (row) openLineComposer(row, { path: draft.anchor.file }, { newLineNumber: draft.anchor.lineStart, content: draft.anchor.quote }, ctx, draft);
}

function deleteDraft(draft, ctx) {
	const drafts = loadDrafts(ctx.sessionId, ctx.scope).filter((d) => d.id !== draft.id);
	saveDrafts(ctx.sessionId, ctx.scope, drafts);
	paintReviewPanel();
}

function reviewFooter(sessionId, scope) {
	const footer = el("div", "review-footer");
	const drafts = loadDrafts(sessionId, scope);
	const pending = drafts.filter((d) => !d.sent);
	footer.appendChild(el("span", "review-footer-count", `${pending.length} local comment${pending.length === 1 ? "" : "s"}`));
	const send = button("Send to agent", "review-send");
	send.disabled = pending.length === 0;
	send.addEventListener("click", () => void sendReviewFeedback(sessionId, scope));
	footer.appendChild(send);
	return footer;
}

async function sendReviewFeedback(sessionId, scope) {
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
	if (reviewState?.baseRef) feedback.baseRef = reviewState.baseRef;
	const response = await invokeTend("tend_session_feedback", { sessionId, feedback });
	if (!response.ok) {
		reviewPanel.appendChild(reviewMessage(`${response.code ?? "ERROR"}: ${response.message ?? "send failed"}`, "error"));
		return;
	}
	// On success: sent drafts convert to sent chips and clear from storage.
	clearDrafts(sessionId, scope);
	paintReviewPanel();
	const notice = reviewMessage(
		response.data?.delivered
			? `Sent ${pending.length} comment${pending.length === 1 ? "" : "s"} to the agent.`
			: "Saved — the agent will see it on next start.",
		"success",
	);
	reviewPanel.appendChild(notice);
}

async function decideReview(decision, source) {
	const sessionId = attachedSessionId;
	if (!sessionId || !source) return;
	// Reject restores the worktree — DOUBLE-CONFIRM before a destructive action.
	if (decision === "reject") {
		if (!window.confirm("Reject this review? This restores the worktree to HEAD.")) return;
		if (!window.confirm("Really reject? The working-tree changes will be discarded.")) return;
	}
	const request = { sessionId, decision, sourceId: source.id, expectedDiffHash: source.diffHash };
	if (reviewState?.baseRef) request.baseRef = reviewState.baseRef;
	const response = await invokeTend("tend_session_review_decide", request);
	if (!response.ok) {
		// A moved diff surfaces plainly and NEVER auto-retries.
		const message =
			response.code === "STALE_REVIEW_DIFF"
				? "diff moved — refresh and re-review"
				: `${response.code ?? "ERROR"}: ${response.message ?? "decision failed"}`;
		reviewPanel.appendChild(reviewMessage(message, "error"));
		return;
	}
	reviewPanel.appendChild(reviewMessage(`Review ${decision}d.`, "success"));
	await renderReviewPanel();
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

function reviewMessage(text, variant) {
	const node = el("div", "review-message", text);
	node.dataset.variant = variant;
	return node;
}

// --- Docs panel (Spec D) ----------------------------------------------------
// Lists .pi/docs/*.json in the focused session's workspace, previews each
// (≤ 1 MB), JSON.parse fail-soft, and renders each doc's blocks through the
// EXISTING renderSurface path (display + input categories) — extended so
// htmlMarkup nodes mount through the view-markup sanitizer and diffPatch nodes
// render as the same diff line-rows as the review panel.
async function renderDocsPanel() {
	const sessionId = attachedSessionId;
	if (!docsPanel || !sessionId) return;
	docsPanel.replaceChildren(reviewMessage("Loading docs…", "loading"));
	const listing = await invokeTend("tend_session_files_list", {
		sessionId,
		path: ".pi/docs",
		limit: 200,
	});
	if (!listing.ok) {
		// A missing .pi/docs directory is an empty state, not an error.
		if (listing.code === "FILE_NOT_FOUND") {
			docsPanel.replaceChildren(reviewMessage("No review docs yet.", "empty"));
			return;
		}
		docsPanel.replaceChildren(reviewMessage(`${listing.code ?? "ERROR"}: ${listing.message ?? "list failed"}`, "error"));
		return;
	}
	const files = (listing.data?.entries ?? []).filter(
		(entry) => entry.kind === "file" && /\.json$/i.test(entry.relativePath ?? ""),
	);
	if (files.length === 0) {
		docsPanel.replaceChildren(reviewMessage("No review docs yet.", "empty"));
		return;
	}
	docsPanel.replaceChildren();
	const header = el("div", "docs-header");
	header.appendChild(el("span", "review-title", "Docs"));
	const refresh = button("Refresh", "docs-refresh");
	refresh.addEventListener("click", () => void renderDocsPanel());
	header.appendChild(refresh);
	docsPanel.appendChild(header);

	for (const file of files) {
		const preview = await invokeTend("tend_session_file_preview", {
			sessionId,
			path: file.relativePath,
			maxBytes: 1024 * 1024,
		});
		docsPanel.appendChild(renderDocCard(sessionId, file, preview));
	}
}

function renderDocCard(sessionId, file, preview) {
	const card = el("div", "docs-card");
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
	const title = el("div", "docs-card-title", String(doc?.title ?? docId));
	card.appendChild(title);
	const blocks = Array.isArray(doc?.blocks) ? doc.blocks : [];
	const surface = renderDocSurface(blocks, { sessionId, docId });
	if (surface) card.appendChild(surface);
	else card.appendChild(reviewMessage("Empty document.", "empty"));
	// A shared draft footer for this doc's block comments + question answers.
	card.appendChild(docFooter(sessionId, docId));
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
	const holder = el("div", "review-diff-pane review-diff-inline");
	const parsed = parseUnifiedDiff(patch);
	for (const file of parsed.files) {
		const fileEl = el("div", "review-file");
		const fileHeader = el("div", "review-file-header");
		fileHeader.appendChild(el("span", "review-file-path", file.path));
		fileEl.appendChild(fileHeader);
		for (const line of file.lines) {
			const row = el("div", "review-line");
			row.dataset.kind = line.kind;
			row.appendChild(el("span", "review-gutter review-gutter-old", numText(line.oldLineNumber)));
			row.appendChild(el("span", "review-gutter review-gutter-new", numText(line.newLineNumber)));
			const sign = line.kind === "add" ? "+" : line.kind === "remove" ? "−" : line.kind === "hunk" ? "" : " ";
			row.appendChild(el("span", "review-line-content", `${sign}${line.content ?? ""}`));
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
	const affordance = button("Comment", "docs-block-comment");
	affordance.addEventListener("click", () => openDocComposer(node, blockId, ctx));
	node.classList.add("docs-commentable");
	node.appendChild(affordance);
	renderDocBlockDrafts(node, blockId, ctx);
}

function renderDocBlockDrafts(node, blockId, ctx) {
	node.querySelector(".review-line-drafts")?.remove();
	const scope = `doc:${ctx.docId}`;
	const mine = loadDrafts(ctx.sessionId, scope).filter((d) => d.anchor?.blockId === blockId);
	if (mine.length === 0) return;
	const holder = el("div", "review-line-drafts");
	for (const draft of mine) {
		const chip = el("div", "review-draft-chip");
		if (draft.sent) chip.classList.add("is-sent");
		chip.appendChild(el("span", "review-draft-text", draft.text));
		if (!draft.sent) {
			const del = button("Delete", "review-draft-delete");
			del.addEventListener("click", () => {
				saveDrafts(ctx.sessionId, scope, loadDrafts(ctx.sessionId, scope).filter((d) => d.id !== draft.id));
				renderDocsPanel();
			});
			chip.appendChild(del);
		}
		holder.appendChild(chip);
	}
	node.appendChild(holder);
}

function openDocComposer(node, blockId, ctx) {
	node.querySelector(".review-composer")?.remove();
	const scope = `doc:${ctx.docId}`;
	const composer = el("div", "review-composer");
	composer.appendChild(el("div", "review-composer-label", "Comment"));
	const textarea = document.createElement("textarea");
	textarea.className = "review-composer-input";
	textarea.rows = 3;
	const actions = el("div", "review-composer-actions");
	const cancel = button("Cancel", "review-composer-cancel");
	cancel.addEventListener("click", () => composer.remove());
	const submit = button("Comment", "review-composer-submit");
	submit.addEventListener("click", () => {
		const text = textarea.value.trim();
		if (!text) return;
		const drafts = loadDrafts(ctx.sessionId, scope);
		drafts.push({ id: nextDraftId("fb"), kind: "comment", anchor: { docId: ctx.docId, blockId }, text });
		saveDrafts(ctx.sessionId, scope, drafts);
		composer.remove();
		renderDocsPanel();
	});
	actions.append(cancel, submit);
	composer.append(textarea, actions);
	node.appendChild(composer);
	textarea.focus();
}

function docFooter(sessionId, docId) {
	const scope = `doc:${docId}`;
	const footer = el("div", "review-footer");
	const pending = loadDrafts(sessionId, scope).filter((d) => !d.sent);
	footer.appendChild(el("span", "review-footer-count", `${pending.length} local comment${pending.length === 1 ? "" : "s"}`));
	const send = button("Send to agent", "review-send");
	send.disabled = pending.length === 0;
	send.addEventListener("click", () => void sendDocFeedback(sessionId, docId));
	footer.appendChild(send);
	return footer;
}

async function sendDocFeedback(sessionId, docId) {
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
		docsPanel.appendChild(reviewMessage(`${response.code ?? "ERROR"}: ${response.message ?? "send failed"}`, "error"));
		return;
	}
	clearDrafts(sessionId, scope);
	await renderDocsPanel();
}

// --- Question forms (Spec D) ------------------------------------------------
// An INTERACTIVE form (real inputs — renderer chrome, NOT agent-authored
// actions): radio for single, checkboxes for multi, textarea for freeform.
// Send folds the values through buildAskSubmission (validation lives there) into
// ONE tend_session_feedback request. Validation errors surface inline; after a
// successful send the form is marked answered (inert).
function renderQuestionForm(block, { docId, sessionId }) {
	const form = el("div", "vs-question-form docs-question-form");
	if (typeof block.id === "string") form.dataset.blockId = block.id;
	if (block.title) form.appendChild(el("div", "docs-question-title", String(block.title)));
	const questions = Array.isArray(block.questions) ? block.questions : [];
	const inputs = new Map(); // questionId -> reader() → value

	for (const question of questions) {
		const qEl = el("div", "docs-question");
		qEl.appendChild(el("div", "docs-question-label", String(question.title ?? question.id)));
		const options = Array.isArray(question.options) ? question.options : [];
		if (question.mode === "freeform") {
			const textarea = document.createElement("textarea");
			textarea.className = "docs-question-textarea";
			textarea.rows = 3;
			qEl.appendChild(textarea);
			inputs.set(question.id, () => ({ freeform: textarea.value }));
		} else {
			const groupName = `${block.id}:${question.id}`;
			const type = question.mode === "multi" ? "checkbox" : "radio";
			const checks = [];
			for (const option of options) {
				const label = el("label", "docs-option");
				const input = document.createElement("input");
				input.type = type;
				input.name = groupName;
				input.value = String(option.id);
				checks.push(input);
				label.appendChild(input);
				label.appendChild(el("span", "docs-option-label", String(option.label ?? option.id)));
				if (option.detail) label.appendChild(el("span", "docs-option-detail", String(option.detail)));
				qEl.appendChild(label);
			}
			inputs.set(question.id, () => ({ optionIds: checks.filter((c) => c.checked).map((c) => c.value) }));
		}
		form.appendChild(qEl);
	}

	const errorLine = el("div", "docs-question-error");
	errorLine.dataset.variant = "error";
	const send = button("Send", "docs-question-send");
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
		form.classList.add("is-answered");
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

function setTerminalState(label) {
	terminalState.textContent = label;
	terminalState.dataset.state = String(label).toLowerCase();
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
