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
import { useTendBoardData } from "./useTendBoardData";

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
	lastAction: string;
	profiles: readonly ProfileSeed[];
	contexts: readonly BoardContextSeed[];
	panes: readonly WorkspacePaneSeed[];
	theme: ThemeSeed;
	createSession: (contextId: string, input: string, value: string) => Promise<void>;
	invokeTend: (command: string, request: Record<string, unknown>) => Promise<unknown>;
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
	const activeContext = board.contexts.find((context) => context.id === board.activeContextId) ?? board.contexts[0] ?? EMPTY_CONTEXT;
	const activePane = board.panes.find((pane) => pane.isFocused) ?? firstSeed(board.panes);

	useEffect(() => {
		if (board.lastError) {
			setLastAction({ label: board.lastError });
		} else if (board.connectionState === "live") {
			setLastAction({ label: "Board state loaded" });
		} else if (board.connectionState === "offline") {
			setLastAction({ label: "Bridge unavailable" });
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

	function resumeAll() {
		setLastAction({ label: "Resume requested for all contexts" });
	}

	return {
		activeContext,
		activePane,
		activeProfile,
		boardSummary,
		lastAction: lastAction.label,
		profiles: board.profiles,
		contexts: board.contexts,
		panes: board.panes,
		theme,
		createSession,
		invokeTend: board.invokeTend,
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
