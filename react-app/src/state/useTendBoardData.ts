import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createTendClient } from "../../../packages/core/src/client.mjs";
import {
	isRemoteProfile,
	profileLabel,
	resolveProfile,
} from "../../../packages/core/src/transport-profile.js";
import {
	addPane,
	createWorkspace,
	findPaneBySubject,
	focusPane,
	layoutFor,
	setPaneScreen,
} from "../../../packages/core/src/pane-layout.js";
import { crumbs, reconcile } from "../../../packages/core/src/screen-model.js";
import {
	BOARD_CONTEXT_SEEDS,
	PROFILE_SEEDS,
	WORKSPACE_PANE_SEEDS,
	sampleBoard,
	type BoardContextSeed,
	type ContextTone,
	type ProfileSeed,
	type ProfileState,
	type WorkspacePaneSeed,
} from "../data/boardSeed";
import { buildContextOverview, sessionTarget } from "./contextOverview.js";
import { buildBoardOverview } from "./boardOverview.js";
import { buildSessionPane } from "./sessionPane.js";
import { activeContextIdForWorkspace, contextCreationResult } from "./boardState.js";
import {
	appendRecentJournalRecords,
	createJournalFeedController,
	journalFeedMode,
	openJournalEventStream,
} from "./journalFeed.js";
import { contextAuthoringPrompt, slugifyContextId } from "./modalState.js";

const PROFILES_KEY = "tend.transportProfiles";
const SERVE_CONFIG_PATH = "./config.js";

export type TendIpcFailure = { ok: false; code?: string; message?: string; data?: unknown };

type TendIpcResult<T = unknown> = { ok: true; data: T } | TendIpcFailure;

export type ContextCreationData =
	| { contextId: string; sessionStarted: true }
	| {
			contextId: string;
			sessionStarted: false;
			partial: true;
			sessionStartFailure: TendIpcFailure;
	  };

type TransportProfile = {
	kind: "local" | "ssh";
	name?: string;
	stateDir?: string;
	target?: string;
	remoteStateDir?: string;
	sshOptions?: string[];
	mux?: "tmux" | "zellij";
};

type StoredProfiles = {
	active?: unknown;
	remotes?: unknown[];
};

type BoardSession = {
	id?: string;
	name?: string;
	title?: string;
	branch?: string;
	workspace?: string;
	status?: string;
	activity?: string;
	activityMessage?: string;
	narrationLine?: string;
	contextId?: string;
	lastError?: string;
	error?: string;
	closedAt?: string;
	updatedAt?: string;
	lastActivityAt?: string;
	lastFocusedAt?: string;
};

type BoardMonitor = {
	id?: string;
	name?: string;
	enabled?: boolean;
	status?: string;
	note?: string;
	pollTool?: string;
	watchedPrs?: unknown[];
	events?: Record<string, number>;
	scheduler?:
		| string
		| {
				status?: string;
				consecutiveFailures?: number;
				deadLetters?: number;
				lastTickAt?: string;
				nextTickAt?: string;
				lastError?: string;
		  };
};

type BoardSection = {
	id?: string;
	title?: string;
	config?: {
		id?: string;
		title?: string;
	};
	events?: unknown[];
	rows?: unknown[];
	items?: unknown[];
};

type BoardContext = {
	id?: string;
	name?: string;
	sessions?: BoardSession[];
	monitors?: BoardMonitor[];
	boardSections?: BoardSection[];
	newSession?: {
		input?: string;
		label?: string;
		defaultBranch?: string;
	};
};

type BoardSummary = {
	contexts?: number;
	sessions?: number;
	monitors?: number;
	runningSchedulers?: number;
	backgroundSessions?: number;
};

type ScreenState =
	| { level: "empty" }
	| { level: "context"; contextId: string }
	| { level: "session"; contextId: string; sessionId: string };

type WorkspaceModel = {
	panes: Array<{ id: string; screenState: ScreenState }>;
	focusedId: string;
	seq: number;
};

export type TendBoardData = {
	stateDir?: string;
	focus?: {
		sessionId?: string;
		updatedAt?: string;
	};
	summary?: BoardSummary;
	contexts?: BoardContext[];
};

export type BoardConnectionState = "loading" | "live" | "offline" | "blocked";

export type NewContextRequest = {
	name: string;
	intent: string;
	model?: string;
};

export type MonitorRuntimeAction = "start" | "stop" | "run";

export type TendBoardState = {
	activeContextId?: string;
	activeProfile: ProfileSeed;
	boardSummary: string;
	connectionState: BoardConnectionState;
	contexts: readonly BoardContextSeed[];
	isDemoData: boolean;
	focusPane: (paneId: string) => void;
	addRemoteProfile: (raw: Record<string, unknown>) => boolean;
	createContext: (request: NewContextRequest) => Promise<TendIpcResult<ContextCreationData>>;
	createSession: (contextId: string, input: string, value: string) => Promise<TendIpcResult>;
	invokeTend: (command: string, request: Record<string, unknown>) => Promise<TendIpcResult>;
	lastError?: string;
	listModels: () => Promise<Array<{ id: string }>>;
	listPrs: (contextId: string) => Promise<TendIpcResult>;
	monitorRuntime: (action: MonitorRuntimeAction, monitorId: string) => Promise<TendIpcResult>;
	openContext: (contextId: string) => void;
	openSession: (contextId: string, sessionId: string) => void;
	panes: readonly WorkspacePaneSeed[];
	profiles: readonly ProfileSeed[];
	reloadBoard: () => void;
	resumeAllMonitors: () => Promise<void>;
	saveWatchedPrs: (monitorId: string, watchedPrs: number[]) => Promise<TendIpcResult>;
	selectProfile: (profileId: string) => void;
	splitContext: (contextId: string) => void;
};

export function emptyBoard(): TendBoardData {
	return {
		focus: {},
		summary: {
			contexts: 0,
			sessions: 0,
			monitors: 0,
			runningSchedulers: 0,
			backgroundSessions: 0,
		},
		contexts: [],
	};
}

export function parseServeConfig(source: string) {
	const token = readServeConfigString(source, "token");
	if (token === null) return undefined;
	const base = readServeConfigString(source, "base");
	return { base: base ?? "", token };
}

export async function loadServeConfig(scope: typeof globalThis = globalThis) {
	const win = scope.window;
	if (!win || win.__TEND_SERVE__ || typeof win.__TAURI__?.core?.invoke === "function") return;
	try {
		const response = await fetch(SERVE_CONFIG_PATH, { cache: "no-store" });
		if (!response.ok) return;
		const config = parseServeConfig(await response.text());
		if (config) win.__TEND_SERVE__ = config;
	} catch {
		/* The desktop bridge and static dev shell both work without serve config. */
	}
}

function readServeConfigString(source: string, key: "base" | "token") {
	const match = source.match(new RegExp(`${key}\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`));
	if (!match) return null;
	try {
		const value = JSON.parse(match[1]) as unknown;
		return typeof value === "string" ? value : null;
	} catch {
		return null;
	}
}

export function loadProfileStore(scope: typeof globalThis = globalThis) {
	const fallbackLocal = firstSeed(PROFILE_SEEDS);
	const fallbackProfile = resolveProfile({ kind: "local" }) as TransportProfile;
	const store = readStoredProfiles(scope);
	const remoteProfiles = (store.remotes ?? [])
		.map((profile) => resolveProfile(profile) as TransportProfile)
		.filter((profile) => isRemoteProfile(profile));
	const storedActive = resolveProfile(store.active) as TransportProfile;
	const localProfile = storedActive.kind === "local" ? storedActive : fallbackProfile;
	const activeProfile =
		storedActive.kind === "ssh" && remoteProfiles.some((profile) => profileKey(profile) === profileKey(storedActive))
			? storedActive
			: localProfile;
	return {
		activeProfile,
		fallbackLocal,
		profiles: [localProfile, ...remoteProfiles],
		remoteProfiles,
	};
}

function readStoredProfiles(scope: typeof globalThis): StoredProfiles {
	try {
		const raw = scope.window?.localStorage?.getItem(PROFILES_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as StoredProfiles;
		return parsed && typeof parsed === "object" ? parsed : {};
	} catch {
		return {};
	}
}

function persistProfileStore(active: TransportProfile, profiles: readonly TransportProfile[]) {
	try {
		const remotes = profiles.filter((profile) => isRemoteProfile(profile));
		window.localStorage?.setItem(PROFILES_KEY, JSON.stringify({ active, remotes }));
	} catch {
		/* Profile selection still applies for this session when storage is unavailable. */
	}
}

function isBoardData(value: unknown): value is TendBoardData {
	return Boolean(value && typeof value === "object" && Array.isArray((value as TendBoardData).contexts));
}

function firstSeed<T>(items: readonly T[]): T {
	const first = items[0];
	if (!first) throw new Error("Tend seed data must not be empty.");
	return first;
}

function profileKey(profile: TransportProfile) {
	return isRemoteProfile(profile)
		? `ssh:${profile.target ?? ""}:${profile.remoteStateDir ?? ""}`
		: "local";
}

function profileLocation(profile: TransportProfile, board: TendBoardData | undefined) {
	if (isRemoteProfile(profile)) return `${profile.target}:${profile.remoteStateDir || "~/.pi/tend"}`;
	return profile.stateDir || board?.stateDir || "~/.pi/tend";
}

function profileStatusText(state: ProfileState) {
	if (state === "loading") return "Loading";
	if (state === "offline") return "Offline";
	if (state === "blocked") return "Blocked";
	if (state === "ready") return "Ready";
	return "Live";
}

function profileState(state: ProfileState): ProfileState {
	return state;
}

function toProfileSeed(profile: TransportProfile, board: TendBoardData | undefined, connectionState: ProfileState): ProfileSeed {
	const fallback = firstSeed(PROFILE_SEEDS);
	return {
		id: profileKey(profile),
		label: profileLabel(profile) || fallback.label,
		state: profileState(connectionState),
		statusText: profileStatusText(connectionState),
		location: profileLocation(profile, board),
	};
}

function visibleProfiles(
	profiles: readonly TransportProfile[],
	activeProfile: TransportProfile,
	board: TendBoardData | undefined,
	connectionState: BoardConnectionState,
) {
	return profiles.map((profile) =>
		toProfileSeed(profile, board, profileKey(profile) === profileKey(activeProfile) ? connectionState : "ready"),
	);
}

function mapContextTone(context: BoardContext): ContextTone {
	const sessions = Array.isArray(context.sessions) ? context.sessions : [];
	const monitors = Array.isArray(context.monitors) ? context.monitors : [];
	if (
		sessions.some((session) => ["blocked", "failed", "error", "closed"].includes(String(session.status ?? ""))) ||
		monitors.some(
			(monitor) =>
				Number((typeof monitor.scheduler === "object" ? monitor.scheduler.consecutiveFailures : 0) ?? 0) > 0 ||
				Number(monitor.events?.deadLetters ?? 0) > 0,
		)
	) {
		return "bad";
	}
	if (
		sessions.some((session) => ["waiting", "pending", "queued"].includes(String(session.status ?? ""))) ||
		monitors.some(
			(monitor) =>
				(typeof monitor.scheduler === "string" ? monitor.scheduler : monitor.scheduler?.status) === "running" ||
				Number(monitor.events?.open ?? 0) > 0,
		)
	) {
		return "warn";
	}
	return "ok";
}

function labelForContext(context: BoardContext, index: number) {
	const name = typeof context.name === "string" && context.name.trim() ? context.name.trim() : undefined;
	const id = typeof context.id === "string" && context.id.trim() ? context.id.trim() : undefined;
	return name ?? id ?? `Context ${index + 1}`;
}

function sessionLabel(session: BoardSession | undefined) {
	if (!session) return "No sessions yet";
	return session.name || session.title || session.branch || session.id || "Untitled session";
}

function activeSessionForContext(context: BoardContext) {
	const sessions = Array.isArray(context.sessions) ? context.sessions : [];
	return sessionLabel(
		sessions.find((session) => ["running", "waiting", "pending"].includes(String(session.status ?? ""))) ?? sessions[0],
	);
}

function contextMeta(context: BoardContext) {
	const sessionCount = Array.isArray(context.sessions) ? context.sessions.length : 0;
	const monitorCount = Array.isArray(context.monitors) ? context.monitors.length : 0;
	const sessionLabelText = sessionCount === 1 ? "session" : "sessions";
	if (monitorCount > 0) {
		const monitorLabel = monitorCount === 1 ? "monitor" : "monitors";
		return `${sessionCount} ${sessionLabelText} - ${monitorCount} ${monitorLabel}`;
	}
	return `${sessionCount} ${sessionLabelText}`;
}

export function mapContexts(board: TendBoardData): readonly BoardContextSeed[] {
	const contexts = Array.isArray(board.contexts) ? board.contexts : [];
	if (contexts.length === 0) return [];
	return contexts.map((context, index) => ({
		id: typeof context.id === "string" && context.id.trim() ? context.id.trim() : `context-${index + 1}`,
		label: labelForContext(context, index),
		meta: contextMeta(context),
		tone: mapContextTone(context),
		sessionCount: Array.isArray(context.sessions) ? context.sessions.length : 0,
		activeSession: activeSessionForContext(context),
	}));
}

function summarizeBoard(board: TendBoardData, profile: ProfileSeed) {
	const contexts = Array.isArray(board.contexts) ? board.contexts : [];
	const sessionCount =
		typeof board.summary?.sessions === "number"
			? board.summary.sessions
			: contexts.reduce((total, context) => total + (Array.isArray(context.sessions) ? context.sessions.length : 0), 0);
	const contextCount = typeof board.summary?.contexts === "number" ? board.summary.contexts : contexts.length;
	const sessionLabelText = sessionCount === 1 ? "session" : "sessions";
	const contextLabelText = contextCount === 1 ? "context" : "contexts";
	return `${sessionCount} ${sessionLabelText} - ${contextCount} ${contextLabelText} - ${profile.label}`;
}

function contextById(board: TendBoardData, contextId: string | undefined) {
	const contexts = Array.isArray(board.contexts) ? board.contexts : [];
	return contexts.find((context) => context.id === contextId);
}

function sessionById(board: TendBoardData, sessionId: string | undefined) {
	if (!sessionId) return undefined;
	for (const context of Array.isArray(board.contexts) ? board.contexts : []) {
		const session = context.sessions?.find((candidate) => candidate.id === sessionId);
		if (session) return { context, session };
	}
	return undefined;
}

function startedSessionTarget(data: unknown) {
	if (!data || typeof data !== "object") return null;
	const session = (data as { session?: BoardSession }).session;
	const context = (data as { context?: { id?: string } }).context;
	const sessionId = typeof session?.id === "string" && session.id.trim() ? session.id.trim() : undefined;
	const contextId =
		typeof session?.contextId === "string" && session.contextId.trim()
			? session.contextId.trim()
			: typeof context?.id === "string" && context.id.trim()
				? context.id.trim()
				: undefined;
	return sessionId && contextId ? { contextId, sessionId } : null;
}

function sessionStartRequest(contextId: string, input: string, value: string) {
	const trimmed = value.trim();
	return input === "pr" ? { contextId, headRefName: trimmed } : { contextId, branch: trimmed };
}

function screenKicker(screenState: ScreenState) {
	if (screenState.level === "context") return "Context";
	if (screenState.level === "session") return "Session";
	return "Canvas";
}

function screenTitle(board: TendBoardData, screenState: ScreenState) {
	if (screenState.level === "context") {
		const context = contextById(board, screenState.contextId);
		return context ? labelForContext(context, 0) : screenState.contextId;
	}
	if (screenState.level === "session") {
		return sessionLabel(sessionById(board, screenState.sessionId)?.session);
	}
	const contextCount = Array.isArray(board.contexts) ? board.contexts.length : 0;
	return `${contextCount} ${contextCount === 1 ? "context" : "contexts"}`;
}

function screenDescription(board: TendBoardData, screenState: ScreenState) {
	if (screenState.level === "context") {
		const context = contextById(board, screenState.contextId);
		return context ? activeSessionForContext(context) : "Context no longer appears in the latest board.";
	}
	if (screenState.level === "session") {
		const owner = sessionById(board, screenState.sessionId);
		const contextName = owner?.context ? labelForContext(owner.context, 0) : screenState.contextId;
		const sessionStatus = owner?.session?.status ? ` - ${owner.session.status}` : "";
		return `${contextName}${sessionStatus}`;
	}
	const contexts = mapContexts(board);
	const sessionCount = contexts.reduce((total, context) => total + context.sessionCount, 0);
	return `${sessionCount} ${sessionCount === 1 ? "session" : "sessions"} visible on this profile.`;
}

function screenStatus(board: TendBoardData, screenState: ScreenState) {
	if (screenState.level === "context") {
		const context = contextById(board, screenState.contextId);
		return context ? contextMeta(context) : "Missing context";
	}
	if (screenState.level === "session") {
		return sessionById(board, screenState.sessionId)?.session?.status ?? "Missing session";
	}
	const summary = board.summary;
	if (summary?.runningSchedulers) return `${summary.runningSchedulers} schedulers`;
	if (typeof summary?.sessions === "number") return `${summary.sessions} sessions`;
	return "Canvas";
}

function mapPanes(board: TendBoardData, workspace: WorkspaceModel, records: unknown[]): readonly WorkspacePaneSeed[] {
	const boardPane = firstSeed(WORKSPACE_PANE_SEEDS);
	const layout = layoutFor(workspace.panes.length);
	return workspace.panes.map((pane, index) => {
		const trail = crumbs(pane.screenState, board);
		const crumb = trail.map((entry: { label: string }) => entry.label).join(" / ");
		return {
			...boardPane,
			id: pane.id,
			kicker: `${screenKicker(pane.screenState)} ${index + 1}`,
			title: screenTitle(board, pane.screenState),
			description: pane.screenState.level === "empty" ? screenDescription(board, pane.screenState) : crumb,
			status: screenStatus(board, pane.screenState),
			layout,
			level: pane.screenState.level,
			isFocused: pane.id === workspace.focusedId,
			board: pane.screenState.level === "empty" ? buildBoardOverview({ board, records }) : undefined,
			overview:
				pane.screenState.level === "context"
					? buildContextOverview({ board, contextId: pane.screenState.contextId, records })
					: undefined,
			session:
				pane.screenState.level === "session"
					? buildSessionPane({
							board,
							contextId: pane.screenState.contextId,
							sessionId: pane.screenState.sessionId,
							paneId: pane.id,
						})
					: undefined,
		};
	});
}

export function useTendBoardData(): TendBoardState {
	const initialProfiles = useMemo(() => loadProfileStore(), []);
	const [profiles, setProfiles] = useState<readonly TransportProfile[]>(initialProfiles.profiles);
	const [activeProfile, setActiveProfile] = useState<TransportProfile>(initialProfiles.activeProfile);
	const [board, setBoard] = useState<TendBoardData>(() => emptyBoard());
	const [workspace, setWorkspace] = useState<WorkspaceModel>(() => createWorkspace() as WorkspaceModel);
	const [connectionState, setConnectionState] = useState<BoardConnectionState>("loading");
	const [isDemoData, setIsDemoData] = useState(false);
	const [feedReadyProfileKey, setFeedReadyProfileKey] = useState<string | undefined>();
	// Startup hydrates the Journal's canonical bounded recent tail, then live
	// deliveries append under the same cap. The tail is a projection cache only;
	// the Journal remains the durable source and owns the authoritative cursor.
	const [recentJournalRecords, setRecentJournalRecords] = useState<unknown[]>([]);
	const [lastError, setLastError] = useState<string | undefined>();
	const activeProfileRef = useRef(activeProfile);
	const boardRef = useRef(board);
	const loadTokenRef = useRef(0);

	useEffect(() => {
		activeProfileRef.current = activeProfile;
	}, [activeProfile]);

	useEffect(() => {
		boardRef.current = board;
	}, [board]);

	const client = useMemo(
		() =>
			createTendClient({
				getProfile: () => activeProfileRef.current,
				getStateDir: () => boardRef.current?.stateDir ?? activeProfileRef.current.stateDir,
			}),
		[],
	);

	const reloadBoard = useCallback(() => {
		const token = ++loadTokenRef.current;
		const requestedProfileKey = profileKey(activeProfileRef.current);
		setConnectionState("loading");
		setLastError(undefined);
		void (async () => {
			await loadServeConfig();
			const response = (await client.invokeTend("tend_board_get", {})) as TendIpcResult<TendBoardData>;
			if (token !== loadTokenRef.current) return;
			if (response.ok && isBoardData(response.data)) {
				boardRef.current = response.data;
				setBoard(response.data);
				setConnectionState("live");
				setIsDemoData(false);
				setFeedReadyProfileKey(requestedProfileKey);
				return;
			}
			if (!response.ok && response.code === "TAURI_UNAVAILABLE") {
				boardRef.current = sampleBoard();
				setBoard(sampleBoard());
				setConnectionState("offline");
				setIsDemoData(true);
				setFeedReadyProfileKey(undefined);
				setRecentJournalRecords([]);
				return;
			}
			setConnectionState("blocked");
			boardRef.current = emptyBoard();
			setBoard(emptyBoard());
			setIsDemoData(false);
			setFeedReadyProfileKey(undefined);
			setRecentJournalRecords([]);
			setLastError(response.ok ? "Board response did not include contexts." : response.message ?? response.code ?? "Board load failed");
		})();
	}, [client]);

	const reloadBoardQuietly = useCallback(async () => {
		const token = loadTokenRef.current;
		await loadServeConfig();
		const response = (await client.invokeTend("tend_board_get", {})) as TendIpcResult<TendBoardData>;
		if (token !== loadTokenRef.current) return undefined;
		if (!response.ok) {
			throw new Error(`${response.code ?? "BOARD_RELOAD_FAILED"}: ${response.message ?? "Board reload failed"}`);
		}
		if (!isBoardData(response.data)) throw new Error("Board response did not include contexts.");
		return response.data;
	}, [client]);

	useEffect(() => {
		reloadBoard();
	}, [activeProfile, reloadBoard]);

	useEffect(() => {
		const activeKey = profileKey(activeProfile);
		if (feedReadyProfileKey !== activeKey) return undefined;
		const mode = journalFeedMode(activeProfile, globalThis);
		if (!mode) return undefined;
		const ownsActiveProfile = () => profileKey(activeProfileRef.current) === activeKey;
		const controller = createJournalFeedController({
			mode,
			invokeTend: client.invokeTend,
			initialBoard: boardRef.current,
			getBoard: () => boardRef.current,
			onBoard: (nextBoard: TendBoardData) => {
				if (!ownsActiveProfile()) return;
				boardRef.current = nextBoard;
				setBoard(nextBoard);
			},
			onRecords: (records: unknown[]) => {
				if (!ownsActiveProfile()) return;
				setRecentJournalRecords((current) => appendRecentJournalRecords(current, records));
			},
			reloadBoard: reloadBoardQuietly,
			onError: (error: Error) => {
				if (ownsActiveProfile()) setLastError(`Journal feed: ${error.message}`);
			},
			subscribe: (eventName: string, handler: (event: { payload: unknown }) => void) => {
				const listen = window.__TAURI__?.event?.listen;
				if (typeof listen !== "function") throw new Error("Tauri Journal events are not available");
				return listen(eventName, handler);
			},
			openStream: (url: string, onData: (data: string) => void) =>
				openJournalEventStream(globalThis, url, onData, (error: Error) => {
					if (ownsActiveProfile()) setLastError(`Journal feed: ${error.message}`);
				}),
			serve: window.__TEND_SERVE__,
		});
		void controller.start();
		return () => controller.stop();
	}, [activeProfile, client, feedReadyProfileKey, reloadBoardQuietly]);

	useEffect(() => {
		setWorkspace((current) => {
			let next = current;
			for (const pane of current.panes) {
				const reconciled = reconcile(pane.screenState, board) as ScreenState;
				if (reconciled !== pane.screenState) {
					next = setPaneScreen(next, pane.id, reconciled) as WorkspaceModel;
				}
			}
			return next;
		});
	}, [board]);

	const currentProfile = toProfileSeed(activeProfile, board, connectionState);
	const contexts = useMemo(() => mapContexts(board), [board]);
	const panes = useMemo(
		() => mapPanes(board, workspace, recentJournalRecords),
		[board, recentJournalRecords, workspace],
	);
	const activeContextId = useMemo(() => activeContextIdForWorkspace(workspace), [workspace]);
	const boardSummary = useMemo(() => summarizeBoard(board, currentProfile), [board, currentProfile]);
	const profileSeeds = useMemo(
		() => visibleProfiles(profiles, activeProfile, board, connectionState),
		[activeProfile, board, connectionState, profiles],
	);

	function selectProfile(profileId: string) {
		const nextProfile = profiles.find((profile) => profileKey(profile) === profileId) ?? activeProfile;
		if (profileKey(nextProfile) === profileKey(activeProfile)) return;
		activeProfileRef.current = nextProfile;
		loadTokenRef.current += 1;
		setConnectionState("loading");
		setFeedReadyProfileKey(undefined);
		setRecentJournalRecords([]);
		setActiveProfile(nextProfile);
		persistProfileStore(nextProfile, profiles);
	}

	function focusWorkspacePane(paneId: string) {
		setWorkspace((current) => focusPane(current, paneId) as WorkspaceModel);
	}

	function openContext(contextId: string) {
		const target: ScreenState = { level: "context", contextId };
		setWorkspace((current) => {
			const existing = findPaneBySubject(current, target);
			if (existing) return focusPane(current, existing.id) as WorkspaceModel;
			return setPaneScreen(focusPane(current, current.focusedId), current.focusedId, target) as WorkspaceModel;
		});
	}

	function openSession(contextId: string, sessionId: string) {
		const target = sessionTarget(contextId, sessionId) as ScreenState;
		setWorkspace((current) => {
			const existing = findPaneBySubject(current, target);
			if (existing) return focusPane(current, existing.id) as WorkspaceModel;
			return setPaneScreen(focusPane(current, current.focusedId), current.focusedId, target) as WorkspaceModel;
		});
	}

	async function createSession(contextId: string, input: string, value: string) {
		const response = (await client.invokeTend("tend_working_session_start", sessionStartRequest(contextId, input, value))) as TendIpcResult;
		if (!response.ok) {
			setLastError(response.message ?? response.code ?? "Session start failed");
			return response;
		}
		const target = startedSessionTarget(response.data);
		if (target) {
			openSession(target.contextId, target.sessionId);
		}
		reloadBoard();
		return response;
	}

	function addRemoteProfile(raw: Record<string, unknown>) {
		const profile = resolveProfile(raw) as TransportProfile;
		if (!isRemoteProfile(profile)) return false;
		const next = [
			...profiles.filter((existing) => !isRemoteProfile(existing) || existing.target !== profile.target),
			profile,
		];
		setProfiles(next);
		activeProfileRef.current = profile;
		loadTokenRef.current += 1;
		setConnectionState("loading");
		setFeedReadyProfileKey(undefined);
		setRecentJournalRecords([]);
		setActiveProfile(profile);
		persistProfileStore(profile, next);
		return true;
	}

	// Scaffold the recipe (+sync), then open a primed authoring session on the
	// new context. If the session fails to start the context still exists, so
	// the board reload surfaces it and the operator can enter it there.
	async function createContext(request: NewContextRequest): Promise<TendIpcResult<ContextCreationData>> {
		const name = request.name.trim();
		const id = slugifyContextId(name);
		if (!id) return { ok: false, code: "INVALID_NAME", message: "Pick a name with at least one letter or number." };
		const scaffoldRequest: Record<string, unknown> = { id, name };
		if (request.model) scaffoldRequest.model = request.model;
		const scaffolded = (await client.invokeTend("tend_scaffold", scaffoldRequest)) as TendIpcResult;
		if (!scaffolded.ok) return scaffolded;
		reloadBoard();
		const startRequest: Record<string, unknown> = {
			contextId: id,
			forceNew: true,
			branch: "main",
			name,
			prompt: contextAuthoringPrompt(name, id, request.intent),
		};
		if (request.model) startRequest.model = request.model;
		const started = (await client.invokeTend("tend_working_session_start", startRequest)) as TendIpcResult;
		if (started.ok) {
			const target = startedSessionTarget(started.data);
			if (target) openSession(target.contextId, target.sessionId);
			reloadBoard();
		}
		return contextCreationResult(id, started) as TendIpcResult<ContextCreationData>;
	}

	async function listModels(): Promise<Array<{ id: string }>> {
		const response = (await client.invokeTend("tend_models", {})) as TendIpcResult<{ models?: Array<{ id?: unknown }> }>;
		if (!response.ok || !Array.isArray(response.data?.models)) return [];
		return response.data.models
			.map((model) => ({ id: typeof model?.id === "string" ? model.id : "" }))
			.filter((model) => model.id.length > 0);
	}

	function listPrs(contextId: string) {
		return client.invokeTend("tend_list_prs", { contextId }) as Promise<TendIpcResult>;
	}

	// "run" executes one poll cycle: a tick followed by a forced dispatch, the
	// same pair the old renderer used, so events land without waiting a period.
	async function monitorRuntime(action: MonitorRuntimeAction, monitorId: string): Promise<TendIpcResult> {
		if (action === "run") {
			const tick = (await client.invokeTend("tend_monitor_runtime", { action: "tick", id: monitorId })) as TendIpcResult;
			if (!tick.ok) return tick;
			const dispatch = (await client.invokeTend("tend_monitor_runtime", {
				action: "dispatch",
				id: monitorId,
				force: true,
			})) as TendIpcResult;
			reloadBoard();
			return dispatch;
		}
		const response = (await client.invokeTend("tend_monitor_runtime", { action, id: monitorId })) as TendIpcResult;
		if (response.ok) reloadBoard();
		return response;
	}

	async function saveWatchedPrs(monitorId: string, watchedPrs: number[]): Promise<TendIpcResult> {
		const response = (await client.invokeTend("tend_monitor_runtime", {
			action: "watch",
			monitorId,
			watchedPrs,
		})) as TendIpcResult;
		if (response.ok) reloadBoard();
		return response;
	}

	// Start every stopped monitor, then ONE quiet reload — a per-monitor reload
	// would thrash the board mid-start.
	async function resumeAllMonitors() {
		const monitors = (boardRef.current?.contexts ?? []).flatMap((context) => context.monitors ?? []);
		for (const monitor of monitors) {
			const status = typeof monitor.scheduler === "string" ? monitor.scheduler : monitor.scheduler?.status;
			if (status === "running" || !monitor.id) continue;
			try {
				await client.invokeTend("tend_monitor_runtime", { action: "start", id: monitor.id });
			} catch {
				/* A monitor that won't start is non-fatal; the reload reconciles the rest. */
			}
		}
		reloadBoard();
	}

	function splitContext(contextId: string) {
		const target: ScreenState = { level: "context", contextId };
		setWorkspace((current) => {
			const existing = findPaneBySubject(current, target);
			if (existing) return focusPane(current, existing.id) as WorkspaceModel;
			const split = addPane(current, target) as WorkspaceModel;
			if (split !== current) return split;
			return setPaneScreen(focusPane(current, current.focusedId), current.focusedId, target) as WorkspaceModel;
		});
	}

	return {
		activeContextId,
		activeProfile: currentProfile,
		addRemoteProfile,
		boardSummary,
		connectionState,
		contexts,
		isDemoData,
		createContext,
		createSession,
		focusPane: focusWorkspacePane,
		invokeTend: client.invokeTend,
		lastError,
		listModels,
		listPrs,
		monitorRuntime,
		openContext,
		openSession,
		panes,
		profiles: profileSeeds,
		reloadBoard,
		resumeAllMonitors,
		saveWatchedPrs,
		selectProfile,
		splitContext,
	};
}
