// Shared type and interface declarations for the contexts extension. Extracted
// from contexts.ts as pure type-only code motion (M6 refactor); behavior is
// unchanged. contexts.ts and tend-store.ts both import these (type-only), so
// there is no runtime dependency edge.

export type ContextKind = "context" | "source" | "monitor" | "inbox";
export type ContextAction = "list" | "get" | "upsert" | "delete";
export type SessionAction = "board" | "list" | "get" | "enter" | "focus" | "send" | "start" | "detach" | "close" | "archive" | "move";
export type InboxEventAction = "list" | "get" | "emit" | "update" | "delete" | "dead_letters" | "requeue";
export type InboxEventStatus = "pending" | "routed" | "completed" | "failed" | "ignored" | "dead_lettered";
export type SessionStatus = "waiting" | "running" | "focused" | "paused" | "closed" | "archived" | "failed";
export type SessionStartPolicy = "manual" | "automatic";
export type WorkspaceIsolation = "shallow-clone";
export type WorkspaceRefreshPolicy = "clean-only" | "never";
export type WorkspaceRefreshStatus =
	| "cloned"
	| "up-to-date"
	| "fast-forwarded"
	| "skipped-never"
	| "skipped-running"
	| "skipped-dirty"
	| "failed";
export type MonitorRuntimeAction =
	| "status"
	| "source_check"
	| "tick"
	| "dispatch"
	| "start"
	| "stop"
	| "watch"
	| "list_code"
	| "plan_code"
	| "sync_code"
	| "scaffold_code"
	| "discover_ci"
	| "get_recipe_params"
	| "set_recipe_params"
	| "clear_recipe_params"
	| "install_working_template"
	| "install_babysit_prs_template"
	| "install_pr_reviewer_template"
	| "install_reviewers_template";
export type SchedulerStatus = "running" | "stopped" | "failed" | "circuit_open";

export interface ContextToolParams {
	action?: ContextAction;
	kind?: ContextKind;
	id?: string;
	record?: Record<string, unknown>;
	limit?: number;
}

export interface SessionParams {
	action?: SessionAction;
	contextId?: string;
	id?: string;
	sessionKey?: string;
	branch?: string;
	repoUrl?: string;
	cwd?: string;
	name?: string;
	prompt?: string;
	model?: string;
	thinking?: string;
	allowedTools?: string[];
	permissions?: {
		allow?: string[];
		deny?: string[];
	};
	workspaceRefreshPolicy?: WorkspaceRefreshPolicy;
	start?: boolean;
	focus?: boolean;
	forceNew?: boolean;
	fork?: boolean;
	limit?: number;
}

export interface InboxEventsParams {
	action?: InboxEventAction;
	inboxId?: string;
	id?: string;
	event?: Record<string, unknown>;
	status?: InboxEventStatus;
	routeResult?: Record<string, unknown>;
	error?: string;
	limit?: number;
}

export interface MonitorRuntimeParams {
	action?: MonitorRuntimeAction;
	id?: string;
	monitorId?: string;
	sourceId?: string;
	inboxId?: string;
	deliver?: boolean;
	limit?: number;
	cwd?: string;
	intervalMs?: number;
	jobs?: string[];
	repo?: string;
	author?: string;
	discoverCi?: boolean;
	recipeParams?: Record<string, unknown>;
	key?: string;
	value?: unknown;
	keys?: string[];
	force?: boolean;
	name?: string;
	description?: string;
	defaultBranch?: string;
	sessionStartPolicy?: SessionStartPolicy;
	model?: string;
	thinking?: string;
	allowedTools?: string[];
	sync?: boolean;
	// Opt-in PR watching (action "watch"): the full replacement list of PR
	// numbers the monitor babysits; [] watches none.
	watchedPrs?: number[];
}

export interface BaseRecord {
	id: string;
	kind: ContextKind;
	name?: string;
	description?: string;
	createdAt: string;
	updatedAt: string;
}

export type ContextRecord = BaseRecord & {
	kind: "context";
	cwd?: string;
	repoUrl?: string;
	defaultBranch?: string;
	workspaceBaseDir?: string;
	workspaceIsolation?: WorkspaceIsolation;
	workspaceRefreshPolicy?: WorkspaceRefreshPolicy;
	sessionStartPolicy?: SessionStartPolicy;
	model?: string;
	thinking?: string;
	allowedTools?: string[];
	permissions?: {
		allow?: string[];
		deny?: string[];
	};
	board?: Record<string, unknown>;
	// Per-context "+ New session" CTA config; validated at author time
	// (define.mjs) and passed through the board payload to the renderer.
	newSession?: Record<string, unknown>;
};

export type SourceRecord = BaseRecord & {
	kind: "source";
	sourceType: string;
	tool?: string;
	check?: Record<string, unknown>;
	lastCheckAt?: string;
	lastCheckOk?: boolean;
	lastCheckOutput?: string;
	lastCheckError?: string;
	notes?: string;
};

export type MonitorWorkingHours = {
	timeZone: string;
	start: string;
	end: string;
};

export interface WorkingHoursGate {
	allowed: boolean;
	localTime?: string;
	nextActiveAt?: string;
	reason?: string;
}

export type MonitorRecord = BaseRecord & {
	kind: "monitor";
	contextId: string;
	sourceType?: string;
	sourceId?: string;
	inboxId?: string;
	enabled?: boolean;
	intervalMs?: number;
	workingHours?: MonitorWorkingHours;
	reviewFilter?: Record<string, unknown>;
	poll?: Record<string, unknown>;
	routes?: Record<string, unknown>[];
	cursor?: Record<string, unknown>;
	lastTickAt?: string;
	lastRunId?: string;
};

export type InboxRecord = BaseRecord & {
	kind: "inbox";
	contextId: string;
	maxEvents?: number;
};

export type StoredRecord = ContextRecord | SourceRecord | MonitorRecord | InboxRecord;

export type ContextRecipeRecord = Partial<StoredRecord> & Record<string, unknown>;

export interface RecipeDefinition {
	id?: string;
	name?: string;
	description?: string;
	paramSchema?: Record<string, unknown>;
	recipe?: Record<string, unknown>;
	context?: ContextRecipeRecord;
	sources?: ContextRecipeRecord[];
	inboxes?: ContextRecipeRecord[];
	monitors?: ContextRecipeRecord[];
	schedulers?: Array<Partial<SchedulerRecord> & Record<string, unknown>>;
}

export interface SessionRecord {
	id: string;
	contextId: string;
	sessionKey: string;
	name?: string;
	branch: string;
	repoUrl: string;
	sourceCwd?: string;
	workspacePath: string;
	workspaceReused: boolean;
	workspaceIsolation: WorkspaceIsolation;
	workspaceRefreshPolicy?: WorkspaceRefreshPolicy;
	workspaceRefresh?: {
		policy: WorkspaceRefreshPolicy;
		status: WorkspaceRefreshStatus;
		at: string;
		reason?: string;
		beforeHead?: string;
		afterHead?: string;
	};
	piSessionFile?: string;
	parentSessionFile?: string;
	model?: string;
	thinking?: string;
	allowedTools?: string[];
	permissions?: {
		allow?: string[];
		deny?: string[];
	};
	permissionProfilePath?: string;
	status: SessionStatus;
	startPolicy: SessionStartPolicy;
	pid?: number;
	rpc?: {
		fifoPath?: string;
		logPath?: string;
		command?: string;
		startedAt?: string;
		detached?: boolean;
	};
	lastPrompt?: string;
	lastError?: string;
	// Run correlation id: minted at first route claim, threads the run's causal chain.
	runId?: string;
	inboxEvent?: {
		inboxId: string;
		eventId: string;
		monitorId?: string;
		type: string;
	};
	// Session activity heartbeat: "turn" while the agent loop is running, "idle"
	// between loops, "blocked" when the session needs outside help (e.g. a
	// provider failure Pi could not retry through). activityMessage carries the
	// human-readable blocker reason. lastActivityAt records when activity last
	// changed. Mirrors the lastFocusedAt ISO-timestamp convention.
	activity?: "turn" | "idle" | "blocked";
	activityMessage?: string;
	lastActivityAt?: string;
	createdAt: string;
	updatedAt: string;
	lastStartedAt?: string;
	lastFocusedAt?: string;
	closedAt?: string;
	archivedAt?: string;
}

export interface InboxEventRecord {
	id: string;
	inboxId: string;
	contextId?: string;
	monitorId?: string;
	type: string;
	dedupeKey?: string;
	source?: string;
	payload?: unknown;
	payloadPreview?: string;
	status: InboxEventStatus;
	attempts: number;
	routeResult?: Record<string, unknown>;
	error?: string;
	// Per-event processing lease: distinct from InboxEventDedupeClaim. The dedupe
	// claim answers "does this event already exist?"; the routeLease answers "is a
	// dispatcher currently working this event?". Both can be held at once.
	routeLease?: { owner: string; claimedAt: string; expiresAt: string };
	// Dispatch retry counter, separate from `attempts` (which counts routed
	// transitions). retryCount only increments on dispatch failure.
	retryCount?: number;
	// Backoff gate: an event with a future nextRetryAt is skipped by dispatch.
	nextRetryAt?: string;
	// Run correlation id: minted at first route claim, threads the run's causal chain.
	runId?: string;
	// When the event last transitioned to `routed`. Stuck-route reclaim uses this
	// to distinguish a completed routed handoff (no lease) from a genuinely stuck
	// one: a routed event with no lease is only reclaimed once its routedAt has
	// aged past the stuck-route timeout.
	routedAt?: string;
	// Append-only, bounded attempt history for observability.
	attemptHistory?: InboxEventAttempt[];
	// Archived dead-letter envelope (mirrored from the DLQ copy).
	deadLetter?: { at: string; finalError?: string; retryCount: number };
	createdAt: string;
	updatedAt: string;
}

export interface InboxEventAttempt {
	at: string;
	owner: string;
	status: "routed" | "failed" | "dead_lettered" | "recovered";
	retryCount: number;
	error?: string;
	reason?: string;
}

export interface InboxEventDedupeClaim {
	inboxId: string;
	dedupeKey: string;
	eventId: string;
	claimedAt: string;
	updatedAt: string;
	recoveredAt?: string;
}

export interface SchedulerRecord {
	monitorId: string;
	status: SchedulerStatus;
	intervalMs: number;
	startedAt?: string;
	stoppedAt?: string;
	updatedAt: string;
	lastTickAt?: string;
	nextTickAt?: string;
	consecutiveFailures: number;
	backoffMs: number;
	lastError?: string;
	lastSkipAt?: string;
	lastSkipReason?: string;
	lock?: {
		owner: string;
		startedAt: string;
		expiresAt: string;
	};
	// Circuit breaker over tick+dispatch outcomes. consecutiveFailures here is
	// distinct from the top-level consecutiveFailures used for backoff timing.
	circuit?: {
		state: "closed" | "open" | "half_open";
		consecutiveFailures: number;
		trippedAt?: string;
		openUntil?: string;
		lastReason?: string;
	};
}
