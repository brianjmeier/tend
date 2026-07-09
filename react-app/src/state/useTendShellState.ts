import { useEffect, useMemo, useState } from "react";
import {
	THEME_SEEDS,
	THEME_STORAGE_KEY,
	type BoardContextSeed,
	type ProfileSeed,
	type ThemeName,
	type ThemeSeed,
	type WorkspacePaneSeed,
} from "../data/boardSeed";
import {
	useTendBoardData,
	type ContextCreationData,
	type MonitorRuntimeAction,
	type NewContextRequest,
} from "./useTendBoardData";

type ShellAction = {
	label: string;
};

const EMPTY_CONTEXT: BoardContextSeed = {
	id: "empty",
	label: "No contexts",
	meta: "0 sessions",
	tone: "ok",
	sessionCount: 0,
	activeSession: "No active session",
};

export type TendShellState = {
	activeContext: BoardContextSeed;
	activePane: WorkspacePaneSeed;
	activeProfile: ProfileSeed;
	boardSummary: string;
	isDemoData: boolean;
	lastAction: string;
	profiles: readonly ProfileSeed[];
	contexts: readonly BoardContextSeed[];
	panes: readonly WorkspacePaneSeed[];
	theme: ThemeSeed;
	addRemote: (raw: Record<string, unknown>) => boolean;
	createContext: (request: NewContextRequest) => Promise<{ ok: boolean; message?: string; partial?: boolean }>;
	createSession: (contextId: string, input: string, value: string) => Promise<void>;
	invokeTend: (command: string, request: Record<string, unknown>) => Promise<unknown>;
	listModels: () => Promise<Array<{ id: string }>>;
	listPrs: (contextId: string) => Promise<{ ok: boolean; data?: unknown; code?: string; message?: string }>;
	monitorAction: (action: MonitorRuntimeAction, monitorId: string, monitorTitle: string) => Promise<void>;
	saveWatchedPrs: (monitorId: string, watchedPrs: number[]) => Promise<{ ok: boolean; message?: string }>;
	selectProfile: (profileId: string) => void;
	selectTheme: (themeName: ThemeName) => void;
	selectContext: (contextId: string) => void;
	exitSession: (contextId: string) => void;
	selectPane: (paneId: string) => void;
	splitContext: (contextId: string) => void;
	startNewContext: () => void;
	resumeAll: () => void;
	openSession: (contextId: string, sessionId: string) => void;
};

function isThemeName(value: string | undefined): value is ThemeName {
	return value === "slate" || value === "porcelain" || value === "graphite";
}

function storedTheme(): ThemeName {
	if (typeof window === "undefined") return "slate";
	try {
		const value = window.localStorage?.getItem(THEME_STORAGE_KEY) ?? undefined;
		return isThemeName(value) ? value : "slate";
	} catch {
		return "slate";
	}
}

function firstSeed<T>(items: readonly T[]): T {
	const first = items[0];
	if (!first) throw new Error("Tend shell seed data must not be empty.");
	return first;
}

function findById<T extends { id: string }>(items: readonly T[], id: string) {
	return items.find((item) => item.id === id) ?? firstSeed(items);
}

function findTheme(name: ThemeName) {
	return THEME_SEEDS.find((theme) => theme.name === name) ?? firstSeed(THEME_SEEDS);
}

export function useTendShellState(): TendShellState {
	const board = useTendBoardData();
	const [themeName, setThemeName] = useState<ThemeName>(() => storedTheme());
	const [lastAction, setLastAction] = useState<ShellAction>({ label: "Board loading" });

	useEffect(() => {
		document.documentElement.dataset.theme = themeName;
		try {
			window.localStorage?.setItem(THEME_STORAGE_KEY, themeName);
		} catch {
			/* Theme still applies for this session when storage is unavailable. */
		}
	}, [themeName]);

	const theme = findTheme(themeName);
	const activeProfile = board.activeProfile;
	const activeContext = board.activeContextId
		? board.contexts.find((context) => context.id === board.activeContextId) ?? EMPTY_CONTEXT
		: EMPTY_CONTEXT;
	const activePane = board.panes.find((pane) => pane.isFocused) ?? firstSeed(board.panes);

	useEffect(() => {
		if (board.lastError) {
			setLastAction({ label: board.lastError });
		} else if (board.connectionState === "live") {
			setLastAction({ label: "Board state loaded" });
		} else if (board.connectionState === "offline") {
			setLastAction({ label: board.isDemoData ? "Demo data — Tend bridge unavailable" : "Bridge unavailable" });
		} else if (board.connectionState === "loading") {
			setLastAction({ label: "Board loading" });
		}
	}, [board.connectionState, board.lastError]);

	const boardSummary = useMemo(() => board.boardSummary, [board.boardSummary]);

	function selectTheme(nextThemeName: ThemeName) {
		setThemeName(nextThemeName);
		setLastAction({ label: "Theme changed" });
	}

	function selectProfile(profileId: string) {
		board.selectProfile(profileId);
		setLastAction({ label: "Profile changed" });
	}

	function selectContext(nextContextId: string) {
		const context = findById(board.contexts, nextContextId);
		board.openContext(context.id);
		setLastAction({ label: `${context.label} opened` });
	}

	function splitContext(nextContextId: string) {
		const context = findById(board.contexts, nextContextId);
		board.splitContext(context.id);
		setLastAction({ label: `${context.label} opened in a pane` });
	}

	function selectPane(nextPaneId: string) {
		const pane = findById(board.panes, nextPaneId);
		board.focusPane(pane.id);
		setLastAction({ label: `${pane.title} selected` });
	}

	function openSession(contextId: string, sessionId: string) {
		board.openSession(contextId, sessionId);
		setLastAction({ label: "Session selected" });
	}

	async function createSession(contextId: string, input: string, value: string) {
		const context = findById(board.contexts, contextId);
		setLastAction({ label: `Starting ${context.label} session` });
		const response = await board.createSession(context.id, input, value);
		setLastAction({
			label: response.ok ? `${context.label} session started` : response.message ?? response.code ?? "Session start failed",
		});
	}

	function exitSession(contextId: string) {
		const context = findById(board.contexts, contextId);
		board.openContext(context.id);
		setLastAction({ label: `${context.label} opened` });
	}

	function startNewContext() {
		board.reloadBoard();
		setLastAction({ label: "Board refresh requested" });
	}

	function addRemote(raw: Record<string, unknown>) {
		const added = board.addRemoteProfile(raw);
		setLastAction({ label: added ? "Remote added" : "Remote target is not valid" });
		return added;
	}

	async function createContext(request: NewContextRequest) {
		setLastAction({ label: `Creating ${request.name.trim() || "context"}` });
		const response = await board.createContext(request);
		if (!response.ok) {
			const message = response.message ?? response.code ?? "Context creation failed";
			setLastAction({ label: message });
			return { ok: false as const, message };
		}
		const result = response.data as ContextCreationData;
		if (!result.sessionStarted) {
			const reason = result.sessionStartFailure.message ?? result.sessionStartFailure.code ?? "unknown error";
			const message = `${request.name.trim()} created; session could not start: ${reason}`;
			board.openContext(result.contextId);
			setLastAction({ label: message });
			return { ok: true as const, partial: true, message };
		}
		setLastAction({ label: `${request.name.trim()} session started` });
		return { ok: true as const };
	}

	async function monitorAction(action: MonitorRuntimeAction, monitorId: string, monitorTitle: string) {
		const verb = action === "run" ? "Run" : action === "start" ? "Start" : "Pause";
		const response = await board.monitorRuntime(action, monitorId);
		setLastAction({
			label: response.ok
				? `${monitorTitle}: ${action === "run" ? "ran once" : action === "start" ? "started" : "paused"}`
				: `${verb} failed: ${response.message ?? response.code ?? "unknown error"}`,
		});
	}

	async function saveWatchedPrs(monitorId: string, watchedPrs: number[]) {
		const response = await board.saveWatchedPrs(monitorId, watchedPrs);
		setLastAction({
			label: response.ok
				? `Watching ${watchedPrs.length} ${watchedPrs.length === 1 ? "PR" : "PRs"}`
				: `Couldn't save watch list: ${response.message ?? response.code ?? "unknown error"}`,
		});
		return response.ok ? { ok: true as const } : { ok: false as const, message: response.message ?? response.code };
	}

	function resumeAll() {
		setLastAction({ label: "Resuming all monitors" });
		void board.resumeAllMonitors().then(() => setLastAction({ label: "Resume requested for all monitors" }));
	}

	return {
		activeContext,
		activePane,
		activeProfile,
		addRemote,
		boardSummary,
		isDemoData: board.isDemoData,
		lastAction: lastAction.label,
		profiles: board.profiles,
		contexts: board.contexts,
		createContext,
		panes: board.panes,
		theme,
		createSession,
		invokeTend: board.invokeTend,
		listModels: board.listModels,
		listPrs: board.listPrs,
		monitorAction,
		saveWatchedPrs,
		selectProfile,
		selectTheme,
		selectContext,
		exitSession,
		selectPane,
		splitContext,
		startNewContext,
		resumeAll,
		openSession,
	};
}
