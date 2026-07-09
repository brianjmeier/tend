export const THEMES = ["slate", "porcelain", "graphite"] as const;

export type ThemeName = (typeof THEMES)[number];
export type ProfileState = "loading" | "live" | "ready" | "offline" | "blocked";
export type ContextTone = "ok" | "warn" | "bad";

export type ThemeSeed = {
	name: ThemeName;
	label: string;
};

export type ProfileSeed = {
	id: string;
	label: string;
	state: ProfileState;
	statusText: string;
	location: string;
};

export type BoardContextSeed = {
	id: string;
	label: string;
	meta: string;
	tone: ContextTone;
	sessionCount: number;
	activeSession: string;
};

export type ContextOverviewRow = {
	id: string;
	state?: string;
	title: string;
	age?: string;
};

export type ContextOverviewSlab = {
	cause: string;
	label: string;
	count: number;
	reason?: string;
	age?: string;
	members: ContextOverviewRow[];
};

export type ContextOverviewGroup = {
	key: string;
	label: string;
	rows: ContextOverviewRow[];
};

export type ContextOverviewMonitor = {
	id: string;
	title: string;
	status: string;
	running: boolean;
	meta: string;
	actions: string[];
	watchedPrs?: Array<number | string>;
};

export type ContextOverviewSection = {
	id: string;
	title: string;
	count: number;
};

export type ContextOverviewView = {
	id: string;
	name: string;
	sessionCount: number;
	slabs: ContextOverviewSlab[];
	groups: ContextOverviewGroup[];
	monitors: ContextOverviewMonitor[];
	sections: ContextOverviewSection[];
	newSession: {
		input: string;
		label: string;
		defaultValue: string;
		placeholder: string;
	} | null;
	emptyText?: string;
};

export type BoardOverviewHeadline = {
	clear: boolean;
	total: number;
	causeText: string;
	sessionCount: number;
	monitorsUp: number;
	monitorsAll: number;
	automationPaused: boolean;
};

export type BoardOverviewContext = {
	id: string;
	name: string;
	sessionCount: number;
	chips: {
		failed: number;
		waiting: number;
		working: number;
		paused: boolean;
	};
	causeRows: Array<{
		cause: string;
		label: string;
		count: number;
		sessionIds: string[];
		reason: string;
		age: string;
	}>;
	rows: Array<{
		id: string;
		state: string;
		title: string;
		age: string;
	}>;
	machinery: Array<{
		name: string;
		status: string;
		note: string;
		running: boolean;
	}>;
};

export type BoardOverviewView = {
	headline: BoardOverviewHeadline;
	contexts: BoardOverviewContext[];
	emptyText?: string;
};

export type SessionPaneTerminal = {
	key: string;
	sessionId?: string;
	terminalId: string;
	role: "pi" | "shell";
	label: string;
	status: string;
	output?: string;
	error?: string;
};

export type SessionPaneView = {
	id: string;
	contextId: string;
	title: string;
	status: string;
	activity: string;
	activityMessage: string;
	notice: string;
	error: string;
	metaParts: string[];
	crumbs: Array<{ level: string; id: string | null; label: string }>;
	terminals: {
		agent: SessionPaneTerminal;
		shell: SessionPaneTerminal;
	};
};

export type WorkspacePaneSeed = {
	id: string;
	kicker: string;
	title: string;
	description: string;
	status: string;
	layout: string;
	level: "empty" | "context" | "session";
	isFocused: boolean;
	board?: BoardOverviewView | null;
	overview?: ContextOverviewView | null;
	session?: SessionPaneView | null;
};

export const THEME_STORAGE_KEY = "tend.theme";

export const THEME_SEEDS: ThemeSeed[] = [
	{ name: "slate", label: "Slate" },
	{ name: "porcelain", label: "Porcelain" },
	{ name: "graphite", label: "Graphite" },
];

export const PROFILE_SEEDS: ProfileSeed[] = [
	{ id: "local", label: "Local", state: "live", statusText: "Live", location: "~/.pi/tend" },
];

export const BOARD_CONTEXT_SEEDS: BoardContextSeed[] = [
	{
		id: "plan",
		label: "Planning",
		meta: "2 sessions waiting",
		tone: "warn",
		sessionCount: 2,
		activeSession: "React migration plan",
	},
	{
		id: "build",
		label: "Build",
		meta: "1 live workspace",
		tone: "ok",
		sessionCount: 1,
		activeSession: "Renderer shell slice",
	},
	{
		id: "review",
		label: "Review",
		meta: "1 thread needs a pass",
		tone: "bad",
		sessionCount: 1,
		activeSession: "PR comment pass",
	},
];

export const WORKSPACE_PANE_SEEDS: WorkspacePaneSeed[] = [
	{
		id: "board",
		kicker: "Board",
		title: "Today's Tend board",
		description: "Planning waits on two sessions while Build stays live on the local profile.",
		status: "4 sessions",
		layout: "full",
		level: "empty",
		isFocused: true,
	},
	{
		id: "session",
		kicker: "Session",
		title: "Renderer handoff",
		description: "Active context notes are ready for the first React-owned pane body.",
		status: "Next: pane body",
		layout: "vertical",
		level: "context",
		isFocused: false,
	},
];

export function sampleBoard() {
	const now = Date.now();
	return {
		stateDir: "~/.pi/tend",
		focus: {},
		summary: {
			contexts: BOARD_CONTEXT_SEEDS.length,
			sessions: BOARD_CONTEXT_SEEDS.reduce((total, context) => total + context.sessionCount, 0),
			monitors: 1,
			runningSchedulers: 1,
			backgroundSessions: 1,
		},
		contexts: BOARD_CONTEXT_SEEDS.map((context) => ({
			id: context.id,
			name: context.label,
			sessions: Array.from({ length: context.sessionCount }, (_value, index) => ({
				id: `${context.id}-${index + 1}`,
				contextId: context.id,
				name: index === 0 ? context.activeSession : `${context.label} session ${index + 1}`,
				branch: index === 0 ? `feature/${context.id}` : undefined,
				workspace: index === 0 ? `/work/tend/${context.id}` : undefined,
				status: context.tone === "warn" ? "waiting" : "running",
				activity:
					index === 0 && context.tone === "bad"
						? "blocked"
						: index === 0 && context.tone === "ok"
							? "idle"
							: undefined,
				activityMessage: index === 0 && context.tone === "bad" ? "Review requested" : undefined,
				narrationLine: index === 0 ? `${context.label} session is ready` : undefined,
				lastActivityAt: new Date(now - (index + 4) * 60_000).toISOString(),
				lastFocusedAt: new Date(now - (index + 1) * 60_000).toISOString(),
				updatedAt: new Date(now - (index + 4) * 60_000).toISOString(),
			})),
			monitors:
				context.tone === "ok"
					? [
							{
								id: `${context.id}-monitor`,
								name: `${context.label} monitor`,
								scheduler: { status: "running" },
								events: { open: 1, deadLetters: 0 },
								pollTool: "github-prs",
								watchedPrs: [context.sessionCount],
							},
						]
					: [],
			boardSections: [
				{
					config: { id: `${context.id}-queue`, title: `${context.label} queue` },
					events: Array.from({ length: Math.max(1, context.sessionCount) }, (_value, index) => ({ id: `${context.id}-event-${index + 1}` })),
				},
			],
			newSession: { input: "branch", label: `New ${context.label} session` },
		})),
	};
}
