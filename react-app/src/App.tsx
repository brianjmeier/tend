import { type ComponentProps, type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { parseUnifiedDiff } from "../../packages/core/src/diff-doc.js";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItemIndicator,
	DropdownMenuItem,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectItemText,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Toolbar, ToolbarButton } from "@/components/ui/toolbar";
import {
	Toast,
	ToastClose,
	ToastDescription,
	ToastProvider,
	ToastViewport,
} from "@/components/ui/toast";
import {
	THEME_SEEDS,
	type ThemeName,
	type BoardOverviewContext,
	type BoardOverviewView,
	type BoardContextSeed,
	type ContextOverviewGroup,
	type ContextOverviewMonitor,
	type ContextOverviewRow,
	type ContextOverviewSection,
	type ContextOverviewSlab,
	type ContextOverviewView,
	type SessionPaneTerminal,
	type SessionPaneView,
	type WorkspacePaneSeed,
} from "./data/boardSeed";
import { MODEL_OPTIONS, isWatchPrsAction, modelOptions, profileMenuItems, watchPrChoices } from "./state/modalState.js";
import { usePaneTerminalLifecycle, type SessionSurface } from "./state/usePaneTerminalLifecycle";
import {
	buildDocsSurface,
	normalizeQuestionChoiceValue,
	questionChoiceOptions,
} from "./state/reviewDocsSurface.js";
import {
	buildReviewDecisionRequest,
	buildReviewFeedbackRequest,
	loadReviewDrafts,
	saveReviewDrafts,
} from "./state/sessionReview.js";
import { useTendShellState, type TendShellState } from "./state/useTendShellState";
import { useSessionReview } from "./state/useSessionReview";

// Session notices auto-dismiss; anything important also lands in the statusbar
// wire tail, so a toast lingering forever is noise, not signal.
const SESSION_NOTICE_DURATION_MS = 6_000;

/**
 * The board-level actions that context overviews (monitor chips, watch-PRs
 * picker) need. Threaded as ONE object so intermediate panes stay readable.
 */
type OverviewActions = {
	monitorAction: TendShellState["monitorAction"];
	listPrs: TendShellState["listPrs"];
	saveWatchedPrs: TendShellState["saveWatchedPrs"];
};

function ControlTooltip({ children, label }: { children: ReactNode; label: ReactNode }) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>{children}</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	);
}

function SessionNotice({ message }: { message: string }) {
	const [open, setOpen] = useState(true);

	useEffect(() => {
		setOpen(true);
	}, [message]);

	return (
		<Toast className="session-notice-toast" open={open} onOpenChange={setOpen}>
			<ToastDescription className="session-notice-copy">{message}</ToastDescription>
			<ToastClose className="session-notice-close" aria-label="Dismiss session notice">
				x
			</ToastClose>
		</Toast>
	);
}

type SidebarProps = Pick<
	TendShellState,
	"activeContext" | "contexts" | "createContext" | "listModels" | "resumeAll" | "selectContext" | "splitContext"
>;

type WorkspaceProps = Pick<TendShellState, "activePane" | "createSession" | "exitSession" | "openSession" | "panes" | "selectContext" | "selectPane"> & {
	invokeTend: TendShellState["invokeTend"];
	actions: OverviewActions;
};

type StatusbarProps = Pick<
	TendShellState,
	"activeContext" | "activeProfile" | "addRemote" | "boardSummary" | "lastAction" | "profiles" | "selectProfile" | "selectTheme" | "theme"
>;

function Workspace({ actions, activePane, createSession, exitSession, invokeTend, openSession, panes, selectContext, selectPane }: WorkspaceProps) {
	return (
		<div
			className="tend-workspace"
			data-n={panes.length}
			data-layout={activePane.layout}
			aria-label="Workspace"
		>
			{panes.map((pane, index) => (
				<WorkspacePane
					key={pane.id}
					pane={pane}
					actions={actions}
					activePaneId={activePane.id}
					isActive={pane.id === activePane.id}
					isPrimary={index === 0}
					createSession={createSession}
					exitSession={exitSession}
					invokeTend={invokeTend}
					openContext={selectContext}
					openSession={openSession}
					selectPane={selectPane}
				/>
			))}
		</div>
	);
}

function Sidebar({ activeContext, contexts, createContext, listModels, resumeAll, selectContext, splitContext }: SidebarProps) {
	const [newContextOpen, setNewContextOpen] = useState(false);

	return (
		<aside className="tend-sidebar" aria-label="Sessions by context">
			<div className="sidebar-tools">
				<Dialog open={newContextOpen} onOpenChange={setNewContextOpen}>
					<ControlTooltip label="New context">
						<DialogTrigger asChild>
							<Button
								id="new-context-button"
								className="sidebar-primary-action"
								aria-label="Create a new context"
							>
								<span className="button-icon" aria-hidden="true">
									+
								</span>
								<span>New context</span>
							</Button>
						</DialogTrigger>
					</ControlTooltip>
					<ModalDialogContent heading="New context" id="new-context">
						<NewContextModal createContext={createContext} listModels={listModels} onDone={() => setNewContextOpen(false)} />
					</ModalDialogContent>
				</Dialog>
			</div>

			<RadioGroup
				className="sidebar-contexts"
				value={activeContext.id}
				onValueChange={selectContext}
				aria-label="Context queue"
			>
				<p className="section-label">Contexts</p>
				{contexts.map((context) => (
					<ContextButton
						key={context.id}
						context={context}
						onSplit={splitContext}
					/>
				))}
			</RadioGroup>

			<footer className="sidebar-footer" aria-label="Fleet vitals">
				<ControlTooltip label="Resume all">
					<Button
						className="sidebar-footer-button"
						size="compact"
						aria-label="Resume all contexts"
						onClick={resumeAll}
					>
						<span className="button-icon" aria-hidden="true">
							R
						</span>
						<span>Resume all</span>
					</Button>
				</ControlTooltip>
				<span className="fleet-vital">{contexts.length} contexts</span>
			</footer>
		</aside>
	);
}

function ContextButton({
	context,
	onSplit,
}: {
	context: BoardContextSeed;
	onSplit: (contextId: string) => void;
}) {
	return (
		<div className="sidebar-context-row">
			<ControlTooltip label={context.label}>
				<RadioGroupItem
					className="sidebar-context-button"
					aria-label={`Open ${context.label}: ${context.activeSession}`}
					value={context.id}
				>
					<span className="state-dot" data-tone={context.tone} aria-hidden="true" />
					<span className="sidebar-context-copy">
						<strong>{context.label}</strong>
						<span>{context.meta}</span>
					</span>
					<span className="count-chip">{context.sessionCount}</span>
				</RadioGroupItem>
			</ControlTooltip>
			<ControlTooltip label="Split pane">
				<Button
					className="sidebar-split-button"
					size="icon"
					aria-label={`Open ${context.label} in a new pane`}
					onClick={() => onSplit(context.id)}
				>
					<span className="button-icon" aria-hidden="true">
						S
					</span>
				</Button>
			</ControlTooltip>
		</div>
	);
}

function WorkspacePane({
	actions,
	activePaneId,
	createSession,
	isActive,
	isPrimary,
	exitSession,
	invokeTend,
	openContext,
	openSession,
	pane,
	selectPane,
}: {
	actions: OverviewActions;
	activePaneId: string;
	createSession: (contextId: string, input: string, value: string) => Promise<void>;
	isActive: boolean;
	isPrimary: boolean;
	exitSession: (contextId: string) => void;
	invokeTend: TendShellState["invokeTend"];
	openContext: (contextId: string) => void;
	openSession: (contextId: string, sessionId: string) => void;
	pane: WorkspacePaneSeed;
	selectPane: TendShellState["selectPane"];
}) {
	return (
		<section
			className={`workspace-pane ${isPrimary ? "workspace-pane-primary" : "workspace-pane-secondary"}`}
			data-active={isActive ? "true" : "false"}
			data-has-board={pane.board ? "true" : "false"}
			data-level={pane.level}
			aria-label={`${pane.title}: ${pane.status}`}
		>
			<RadioGroup
				className="workspace-pane-selector"
				value={activePaneId}
				onValueChange={selectPane}
				aria-label={`${pane.title} pane selection`}
			>
				<ControlTooltip label={pane.title}>
					<RadioGroupItem
						className="workspace-pane-head"
						aria-label={`Focus ${pane.title}: ${pane.status}`}
						value={pane.id}
					>
						<span className="pane-kicker">{pane.kicker}</span>
						<strong>{pane.title}</strong>
						<span>{pane.description}</span>
					</RadioGroupItem>
				</ControlTooltip>
			</RadioGroup>
			{pane.session ? (
				<SessionPane exitSession={exitSession} invokeTend={invokeTend} session={pane.session} />
			) : pane.overview ? (
				<ContextOverview actions={actions} createSession={createSession} overview={pane.overview} openSession={openSession} />
			) : pane.board ? (
				<BoardOverview onOpenContext={openContext} onOpenSession={openSession} overview={pane.board} />
			) : (
				<div className="overview-empty" role="status">
					<strong>No context open</strong>{" "}
					<span>Select a context from the sidebar or create a new context to begin.</span>
				</div>
			)}
		</section>
	);
}

function BoardOverview({
	onOpenContext,
	onOpenSession,
	overview,
}: {
	onOpenContext: (contextId: string) => void;
	onOpenSession: (contextId: string, sessionId: string) => void;
	overview: BoardOverviewView;
}) {
	const headline = overview.headline;
	return (
		<div className="board-overview">
			<section className="board-headline" data-clear={headline.clear ? "true" : "false"} aria-label="Fleet attention">
				<div className="board-headline-copy">
					<strong>{headline.clear ? "All clear" : `${headline.total} need you`}</strong>
					<span>{headline.causeText || `${headline.sessionCount} active ${headline.sessionCount === 1 ? "session" : "sessions"}`}</span>
				</div>
				<span className="board-headline-machinery">
					{headline.monitorsUp}/{headline.monitorsAll} monitors
					{headline.automationPaused ? " · automation paused" : ""}
				</span>
			</section>

			{overview.emptyText ? <p className="overview-empty board-overview-empty">{overview.emptyText}</p> : null}
			<div className="board-context-grid">
				{overview.contexts.map((context) => (
					<BoardContextCard
						context={context}
						key={context.id}
						onOpenContext={onOpenContext}
						onOpenSession={onOpenSession}
					/>
				))}
			</div>
		</div>
	);
}

function BoardContextCard({
	context,
	onOpenContext,
	onOpenSession,
}: {
	context: BoardOverviewContext;
	onOpenContext: (contextId: string) => void;
	onOpenSession: (contextId: string, sessionId: string) => void;
}) {
	return (
		<section
			className="board-context-card"
			data-attention={context.causeRows.length > 0 ? "true" : "false"}
			aria-label={`${context.name}: ${context.sessionCount} sessions`}
		>
			<Button className="board-context-head" onClick={() => onOpenContext(context.id)}>
				<strong>{context.name}</strong>
				<span className="board-context-count">{sessionCountText(context.sessionCount)}</span>
			</Button>
			<div className="board-context-chips" aria-label={`${context.name} state totals`}>
				{context.chips.failed > 0 ? <span data-tone="bad">{context.chips.failed} failed</span> : null}
				{context.chips.waiting > 0 ? <span data-tone="warn">{context.chips.waiting} waiting</span> : null}
				{context.chips.working > 0 ? <span data-tone="ok">{context.chips.working} working</span> : null}
				{context.chips.paused ? <span data-tone="warn">paused</span> : null}
			</div>
			{context.causeRows.map((cause) => (
				<Button
					className="board-cause-row"
					key={cause.cause}
					onClick={() => cause.sessionIds[0] ? onOpenSession(context.id, cause.sessionIds[0]) : onOpenContext(context.id)}
				>
					<strong>{cause.label} ×{cause.count}</strong>
					<span>{cause.reason}</span>
					<span>{cause.age}</span>
				</Button>
			))}
			<div className="board-session-list">
				{context.rows.map((row) => (
					<Button className="board-session-row" key={row.id} onClick={() => onOpenSession(context.id, row.id)}>
						<span className="session-state-pill">{row.state}</span>
						<strong>{row.title}</strong>
						<span>{row.age}</span>
					</Button>
				))}
			</div>
			{context.machinery.length > 0 ? (
				<footer className="board-context-machinery">
					{context.machinery.map((monitor) => (
						<span key={monitor.name} data-running={monitor.running ? "true" : "false"}>
							{monitor.name} · {monitor.status}
						</span>
					))}
				</footer>
			) : null}
		</section>
	);
}

function SessionPane({
	exitSession,
	invokeTend,
	session,
}: {
	exitSession: (contextId: string) => void;
	invokeTend: TendShellState["invokeTend"];
	session: SessionPaneView;
}) {
	const terminal = usePaneTerminalLifecycle(session, invokeTend);
	const review = useSessionReview(session.id, invokeTend, terminal.surface === "review");
	const reviewDrafts = useReviewDraftWorkspace(session.id, review.activeSource as ReviewSource | null);
	const terminalVisible = terminal.surface === "terminal";
	const docsSurface = buildDocsSurface(session);
	const [stopping, setStopping] = useState(false);

	function handleSurfaceChange(value: string) {
		if (value === "terminal" || value === "review" || value === "docs") {
			terminal.showSurface(value as SessionSurface);
		}
	}

	// Stop is destructive (kills the agent process), so it confirm-gates once —
	// the same wording the old board kill used — then falls back to the context.
	async function stopSession() {
		if (stopping) return;
		if (!window.confirm(`Stop "${session.title}"? The session's agent process will be closed.`)) return;
		setStopping(true);
		try {
			await invokeTend("tend_session_close", { sessionId: session.id });
			exitSession(session.contextId);
		} finally {
			setStopping(false);
		}
	}

	function renderSessionPanel(fullscreenControl: ReactNode) {
		return (
			<Collapsible open={terminal.shellOpen} onOpenChange={terminal.setShellOpen} asChild>
				<Tabs
					className="session-panel"
					aria-label={`${session.title} session`}
					value={terminal.surface}
					onValueChange={handleSurfaceChange}
				>
					<header className="session-head">
						<ControlTooltip label="Back to the context (session keeps running)">
							<Button
								className="session-back-button"
								aria-label="Back to the context; session keeps running"
								onClick={() => exitSession(session.contextId)}
								size="icon"
							>
								<span aria-hidden="true">&lt;</span>
							</Button>
						</ControlTooltip>
						<div className="session-head-copy">
							<nav className="session-crumbs" aria-label="Breadcrumb">
								{session.crumbs.map((crumb, index) => (
									<span className={index === session.crumbs.length - 1 ? "session-crumb-current" : "session-crumb"} key={`${crumb.level}:${crumb.id ?? "root"}`}>
										{crumb.label}
									</span>
								))}
							</nav>
							<div className="session-title-row">
								<strong className="session-title">{session.title}</strong>
								<span className="session-state-chip">{session.status}</span>
								{session.activity ? <span className="session-activity-chip">{session.activity}</span> : null}
								<span className="session-meta">{session.metaParts.join(" · ")}</span>
							</div>
						</div>
						<div className="session-actions" aria-label={`${session.title} actions`}>
							<TabsList className="session-surface-tabs" aria-label={`${session.title} surfaces`}>
								<ControlTooltip label="Terminal">
									<TabsTrigger className="session-action-button" value="terminal" aria-label="Show session terminal">
										Terminal
									</TabsTrigger>
								</ControlTooltip>
								<ControlTooltip label="Review">
									<TabsTrigger className="session-action-button" value="review" aria-label="Review session">
										Review
									</TabsTrigger>
								</ControlTooltip>
								<ControlTooltip label="Docs">
									<TabsTrigger className="session-action-button" value="docs" aria-label="Open session docs">
										Docs
									</TabsTrigger>
								</ControlTooltip>
							</TabsList>
							<Toolbar className="session-command-row" aria-label={`${session.title} commands`}>
								<ControlTooltip label="Shell">
									<CollapsibleTrigger asChild>
										<ToolbarButton
											className="session-action-button"
											aria-label={terminal.shellOpen ? "Close session shell" : "Open session shell"}
											aria-expanded={terminal.shellOpen}
										>
											Shell
										</ToolbarButton>
									</CollapsibleTrigger>
								</ControlTooltip>
								{fullscreenControl}
								<ControlTooltip label="Stop the session's agent process">
									<ToolbarButton
										className="session-action-button session-stop-button"
										aria-label="Stop session"
										disabled={stopping}
										onClick={() => void stopSession()}
									>
										Stop
									</ToolbarButton>
								</ControlTooltip>
							</Toolbar>
						</div>
					</header>

					{session.error ? <div className="session-error">Error: {session.error}</div> : null}

					<div className="session-body" data-surface={terminal.surface}>
						<TabsContent value="terminal" className="session-tab-panel session-terminal-tab-panel">
							<div className="session-terminals" data-shell-open={terminal.shellOpen ? "true" : "false"}>
								<TerminalWell
									onInput={(data) => terminal.sendTerminalInput("agent", data)}
									onRecover={() => exitSession(session.contextId)}
									terminal={terminal.terminals.agent}
								/>
								<CollapsibleContent className="session-shell-panel">
									<TerminalWell
										onInput={(data) => terminal.sendTerminalInput("shell", data)}
										onRecover={() => exitSession(session.contextId)}
										terminal={terminal.terminals.shell}
									/>
								</CollapsibleContent>
							</div>
						</TabsContent>
						<TabsContent value="review" className="session-tab-panel">
							<ReviewSurfacePanel invokeTend={invokeTend} review={review} reviewDrafts={reviewDrafts} session={session} />
						</TabsContent>
						<TabsContent value="docs" className="session-tab-panel">
							<DocsSurfacePanel surface={docsSurface} />
						</TabsContent>
					</div>

					{terminalVisible && (session.notice || session.activityMessage) ? (
						<SessionNotice message={session.notice || session.activityMessage} />
					) : null}
				</Tabs>
			</Collapsible>
		);
	}

	return (
		<Sheet open={terminal.fullscreen} onOpenChange={terminal.setFullscreen}>
				{renderSessionPanel(
					<ControlTooltip label="Fullscreen">
						<SheetTrigger asChild>
							<ToolbarButton
								className="session-action-button"
								aria-label="Expand session view"
								aria-expanded={terminal.fullscreen}
							>
								Fullscreen
							</ToolbarButton>
						</SheetTrigger>
					</ControlTooltip>,
				)}
				<SheetContent className="session-fullscreen-content">
					<SheetTitle className="sr-only">{session.title} full session view</SheetTitle>
					{renderSessionPanel(
						<ControlTooltip label="Fullscreen">
							<SheetClose asChild>
								<ToolbarButton
									className="session-action-button"
									aria-label="Exit full session view"
									aria-expanded={terminal.fullscreen}
								>
									Fullscreen
								</ToolbarButton>
							</SheetClose>
						</ControlTooltip>,
					)}
				</SheetContent>
		</Sheet>
	);
}

type DocsSurfaceView = ReturnType<typeof buildDocsSurface>;

type ReviewDraft = {
	id: string;
	kind: "comment";
	anchor: {
		file: string;
		side: "new";
		lineStart: number;
		lineEnd: number;
		quote: string;
	};
	text: string;
};

type ReviewAnchor = ReviewDraft["anchor"];

type ReviewSource = {
	id: string;
	title?: string;
	diff: string;
	diffHash: string;
	truncated?: boolean;
};

type ReviewCommandResponse = {
	ok: boolean;
	code?: string;
	message?: string;
	data?: { delivered?: boolean };
};

function useReviewDraftWorkspace(sessionId: string, activeSource: ReviewSource | null) {
	const [drafts, setDrafts] = useState<ReviewDraft[]>([]);

	useEffect(() => {
		if (!activeSource) {
			setDrafts([]);
			return;
		}
		setDrafts(loadReviewDrafts(window.localStorage, sessionId, activeSource.diffHash) as ReviewDraft[]);
	}, [activeSource?.diffHash, sessionId]);

	function persist(next: ReviewDraft[]) {
		setDrafts(next);
		if (activeSource) saveReviewDrafts(window.localStorage, sessionId, activeSource.diffHash, next);
	}

	return { drafts, persist };
}

function ReviewSurfacePanel({
	invokeTend,
	review,
	reviewDrafts,
	session,
}: {
	invokeTend: TendShellState["invokeTend"];
	review: ReturnType<typeof useSessionReview>;
	reviewDrafts: ReturnType<typeof useReviewDraftWorkspace>;
	session: SessionPaneView;
}) {
	const activeSource = review.activeSource as ReviewSource | null;
	const parsed = useMemo(() => parseUnifiedDiff(activeSource?.diff ?? ""), [activeSource?.diff]);
	const drafts = reviewDrafts.drafts;
	const [composerAnchor, setComposerAnchor] = useState<ReviewAnchor | null>(null);
	const [commentText, setCommentText] = useState("");
	const [busy, setBusy] = useState(false);
	const [message, setMessage] = useState("");
	const [messageTone, setMessageTone] = useState<"error" | "success" | "warning" | "muted">("muted");
	const [staleDecisionHash, setStaleDecisionHash] = useState("");

	useEffect(() => {
		setComposerAnchor(null);
		setCommentText("");
	}, [activeSource?.diffHash, session.id]);

	function persistDrafts(next: ReviewDraft[]) {
		reviewDrafts.persist(next);
	}

	function openComposer(file: string, line: { content?: string; newLineNumber?: number | null }) {
		if (!Number.isInteger(line.newLineNumber)) return;
		const lineNumber = Number(line.newLineNumber);
		setComposerAnchor({
			file,
			side: "new",
			lineStart: lineNumber,
			lineEnd: lineNumber,
			quote: String(line.content ?? "").slice(0, 200),
		});
		setCommentText("");
	}

	function addDraft() {
		const text = commentText.trim();
		if (!composerAnchor || !text) return;
		const randomId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${drafts.length + 1}`;
		persistDrafts([
			...drafts,
			{ id: `review-${randomId}`, kind: "comment", anchor: composerAnchor, text },
		]);
		setComposerAnchor(null);
		setCommentText("");
	}

	async function sendFeedback() {
		if (!activeSource || busy || drafts.length === 0) return;
		setBusy(true);
		setMessage("");
		try {
			const request = buildReviewFeedbackRequest(session.id, activeSource, drafts);
			const response = (await invokeTend("tend_session_feedback", request)) as ReviewCommandResponse;
			if (!response.ok) {
				setMessage(`${response.code ?? "ERROR"}: ${response.message ?? "Feedback could not be saved."}`);
				setMessageTone("error");
				return;
			}
			const count = drafts.length;
			persistDrafts([]);
			if (response.data?.delivered === false) {
				setMessage(`Saved ${count} comment${count === 1 ? "" : "s"}; the agent will see it on next start.`);
				setMessageTone("warning");
			} else {
				setMessage(`Sent ${count} comment${count === 1 ? "" : "s"} to the agent.`);
				setMessageTone("success");
			}
		} catch (error) {
			setMessage(error instanceof Error ? error.message : String(error));
			setMessageTone("error");
		} finally {
			setBusy(false);
		}
	}

	async function decide(decision: "approve" | "reject") {
		if (!activeSource || busy || activeSource.truncated || staleDecisionHash === activeSource.diffHash) return;
		if (decision === "reject") {
			if (!window.confirm("Reject this snapshot and restore tracked worktree changes to HEAD?")) return;
			if (!window.confirm("Really reject & restore? Staged and tracked working-tree changes will be discarded.")) return;
		}
		setBusy(true);
		setMessage("");
		try {
			const request = buildReviewDecisionRequest(session.id, activeSource, decision);
			const response = (await invokeTend("tend_session_review_decide", request)) as ReviewCommandResponse;
			if (!response.ok) {
				if (response.code === "STALE_REVIEW_DIFF") {
					setStaleDecisionHash(activeSource.diffHash);
					setMessage("The diff moved. Refresh before deciding again.");
					setMessageTone("warning");
					return;
				}
				setMessage(`${response.code ?? "ERROR"}: ${response.message ?? "Review decision failed."}`);
				setMessageTone("error");
				return;
			}
			setMessage(decision === "approve" ? "Approval recorded for this snapshot." : "Snapshot rejected; tracked changes restored to HEAD.");
			setMessageTone("success");
			review.refresh();
		} catch (error) {
			setMessage(error instanceof Error ? error.message : String(error));
			setMessageTone("error");
		} finally {
			setBusy(false);
		}
	}

	function refreshReview() {
		setStaleDecisionHash("");
		setMessage("");
		review.refresh();
	}

	const decisionsDisabled = Boolean(
		busy ||
			!activeSource ||
			activeSource.truncated ||
			staleDecisionHash === activeSource?.diffHash,
	);

	return (
		<section className="session-review-surface" aria-label="Code review">
			<header className="review-surface-head">
				<div>
					<span className="surface-kicker">Review</span>
					<h3>{session.title}</h3>
				</div>
				<Toolbar className="review-decision-row" aria-label="Review decisions">
					<ToolbarButton className="review-decision-button" disabled={busy} onClick={refreshReview} type="button">
						Refresh
					</ToolbarButton>
					<ToolbarButton className="review-decision-button" disabled={decisionsDisabled} onClick={() => void decide("approve")} type="button">
						Approve snapshot
					</ToolbarButton>
					<ToolbarButton className="review-decision-button review-reject-button" disabled={decisionsDisabled} onClick={() => void decide("reject")} type="button">
						Reject &amp; restore
					</ToolbarButton>
				</Toolbar>
			</header>
			{review.review.status === "loading" ? (
				<div className="review-state-card" data-tone="loading" role="status">
					<span className="surface-kicker">Preparing snapshot</span>
					<strong>Loading review changes</strong>
					<p>Reading the current tracked diff and validating its decision hash.</p>
				</div>
			) : null}
			{review.review.status === "error" ? (
				<div className="review-state-card" data-tone="error" role="alert">
					<span className="surface-kicker">Review unavailable</span>
					<strong>Snapshot could not be loaded</strong>
					<p>{review.review.message}</p>
				</div>
			) : null}
			{message ? <p className="review-message" data-tone={messageTone} role="status">{message}</p> : null}
			{activeSource?.truncated ? (
				<p className="review-message" data-tone="warning" role="status">
					Diff truncated — decisions are disabled because the current hash does not cover changes beyond the preview limit.
				</p>
			) : null}
			{review.review.sources.length > 1 ? (
				<Tabs value={review.review.activeSourceId ?? undefined} onValueChange={review.selectSource}>
					<TabsList className="review-source-tabs" aria-label="Review sources">
						{review.review.sources.map((source: { id: string; title?: string }) => (
							<TabsTrigger key={source.id} value={source.id}>{source.title ?? source.id}</TabsTrigger>
						))}
					</TabsList>
				</Tabs>
			) : null}

			{review.review.status === "ready" && activeSource && parsed.files.length === 0 ? (
				<div className="review-state-card" data-tone="clean" role="status">
					<span className="surface-kicker">Current snapshot</span>
					<strong>Clean tree</strong>
					<p>No tracked changes need review.</p>
				</div>
			) : null}

			{activeSource && parsed.files.length > 0 ? (
				<div className="review-diff-layout">
					<nav className="review-file-rail" aria-label="Changed files">
						{parsed.files.map((file: { path: string; additions: number; deletions: number }) => (
							<a href={`#review-${session.id}-${reviewAnchorId(file.path)}`} key={file.path}>
								<strong>{file.path}</strong>
								<span>+{file.additions} -{file.deletions}</span>
							</a>
						))}
					</nav>
					<div className="review-diff-pane">
						{parsed.files.map((file: { path: string; additions: number; deletions: number; lines: Array<{ kind: string; content?: string; oldLineNumber?: number | null; newLineNumber?: number | null }> }) => (
							<section className="review-diff-file" id={`review-${session.id}-${reviewAnchorId(file.path)}`} key={file.path}>
								<header>
									<strong>{file.path}</strong>
									<span>+{file.additions} -{file.deletions}</span>
								</header>
								{file.lines.map((line, index) => {
									const commentable = (line.kind === "add" || line.kind === "context") && Number.isInteger(line.newLineNumber);
									const selected = Boolean(composerAnchor && composerAnchor.file === file.path && composerAnchor.lineStart === line.newLineNumber);
									return (
										<div className="review-line-wrap" key={`${file.path}:${index}:${line.oldLineNumber}:${line.newLineNumber}`}>
											<div className="review-diff-line" data-kind={line.kind}>
												<span className="review-gutter">{line.oldLineNumber ?? ""}</span>
												{commentable ? (
													<button className="review-gutter review-comment-gutter" aria-label={`Comment on ${file.path} line ${line.newLineNumber}`} onClick={() => openComposer(file.path, line)} type="button">
														{line.newLineNumber}
													</button>
												) : <span className="review-gutter">{line.newLineNumber ?? ""}</span>}
												<code>{line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}{line.content ?? ""}</code>
											</div>
											{selected ? (
												<div className="review-inline-composer">
													<Label htmlFor={`review-comment-${session.id}`}>Local comment</Label>
													<Textarea id={`review-comment-${session.id}`} autoFocus maxLength={10_000} onChange={(event) => setCommentText(event.currentTarget.value)} value={commentText} />
													<div>
														<Button onClick={() => setComposerAnchor(null)} type="button" variant="plain">Cancel</Button>
														<Button disabled={!commentText.trim()} onClick={addDraft} type="button">Comment</Button>
													</div>
												</div>
											) : null}
										</div>
									);
								})}
							</section>
						))}
					</div>
				</div>
			) : null}

			{activeSource ? (
				<footer className="review-feedback-footer">
					<div className="review-draft-list" aria-label="Local review comments">
						{drafts.map((draft) => (
							<div className="review-draft-chip" key={draft.id}>
								<span><strong>{draft.anchor.file}:{draft.anchor.lineStart}</strong> {draft.text}</span>
								<Button aria-label={`Delete comment on ${draft.anchor.file} line ${draft.anchor.lineStart}`} onClick={() => persistDrafts(drafts.filter((candidate) => candidate.id !== draft.id))} type="button" variant="plain">Delete</Button>
							</div>
						))}
					</div>
					<div className="review-feedback-actions">
						<span>{drafts.length} local comment{drafts.length === 1 ? "" : "s"}</span>
						<Button disabled={busy || drafts.length === 0} onClick={() => void sendFeedback()} type="button">Send to agent</Button>
					</div>
				</footer>
			) : null}
		</section>
	);
}

function reviewAnchorId(path: string) {
	return path.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "file";
}

function DocsSurfacePanel({ surface }: { surface: DocsSurfaceView }) {
	return (
		<section className="session-review-surface session-docs-surface" aria-label={surface.title}>
			<header className="review-surface-head">
				<div>
					<span className="surface-kicker">Docs</span>
					<h3>{surface.subtitle}</h3>
				</div>
				<Toolbar className="review-decision-row" aria-label="Docs actions" aria-describedby={surface.availability.id}>
					<ToolbarButton className="review-decision-button" disabled type="button">
						Submit answers
					</ToolbarButton>
				</Toolbar>
			</header>
			<aside id={surface.availability.id} className="surface-availability" role="status">
				<span className="surface-kicker">Read-only safety boundary</span>
				<strong>{surface.availability.title}</strong>
				<p>{surface.availability.reason}</p>
			</aside>
			<div className="docs-surface-grid">
				<section className="review-panel" aria-label="Review documents">
					<header className="review-panel-head">
						<strong>Documents</strong>
						<span>{surface.documents.length}</span>
					</header>
					<div className="review-source-list">
						{surface.documents.map((document) => (
							<div className="review-source-row" key={document.id}>
								<strong>{document.title}</strong>
								<span>{document.status}</span>
							</div>
						))}
					</div>
				</section>
				<section className="review-panel docs-preview-panel" aria-label={surface.filePreview.title}>
					<header className="review-panel-head">
						<strong>{surface.filePreview.title}</strong>
						<span>{surface.filePreview.path}</span>
					</header>
					<div className="docs-preview-lines">
						{surface.filePreview.lines.map((line) => (
							<div className="docs-preview-line" key={line.number}>
								<span>{line.number}</span>
								<code>{line.text}</code>
							</div>
						))}
					</div>
				</section>
				<section className="review-panel docs-ask-panel" aria-label={surface.askForm.title} aria-describedby={surface.availability.id}>
					<header className="review-panel-head">
						<strong>{surface.askForm.title}</strong>
					</header>
					<div className="docs-question-list">
						{surface.askForm.questions.map((question) => (
							<div className="docs-question" key={question.id}>
								<Label htmlFor={`${surface.askForm.id}-${question.id}`}>{question.label}</Label>
								{question.type === "choice" ? (
									<QuestionChoiceSelect disabled={question.disabled} formId={surface.askForm.id} question={question} />
								) : (
									<Textarea
										id={`${surface.askForm.id}-${question.id}`}
										disabled={question.disabled}
										aria-describedby={surface.availability.id}
										value={question.value}
									/>
								)}
							</div>
						))}
					</div>
				</section>
			</div>
		</section>
	);
}

function QuestionChoiceSelect({
	disabled,
	formId,
	question,
}: {
	disabled?: boolean;
	formId: string;
	question: DocsSurfaceView["askForm"]["questions"][number];
}) {
	const inputId = `${formId}-${question.id}`;
	const options: string[] = questionChoiceOptions(question);
	const normalizedValue = normalizeQuestionChoiceValue(question);
	const [selectedValue, setSelectedValue] = useState(normalizedValue);
	const optionsKey = options.join("\u001f");

	useEffect(() => {
		setSelectedValue(normalizedValue);
	}, [normalizedValue, optionsKey, question.id]);

	return (
		<Select value={selectedValue} onValueChange={setSelectedValue} name={inputId} disabled={disabled || options.length === 0}>
			<SelectTrigger id={inputId} aria-label={question.label} className="docs-choice-trigger">
				<strong>
					<SelectValue placeholder="Select" />
				</strong>
			</SelectTrigger>
			<SelectContent className="docs-choice-picker" id={`${inputId}-options`} aria-label={question.label}>
				{options.map((option) => (
					<SelectItem key={option} textValue={option} value={option}>
						<strong>
							<SelectItemText>{option}</SelectItemText>
						</strong>
					</SelectItem>
				))}
			</SelectContent>
		</Select>
	);
}

function TerminalWell({
	onInput,
	onRecover,
	terminal,
}: {
	onInput: (data: string) => void;
	onRecover: () => void;
	terminal: SessionPaneTerminal;
}) {
	const [draft, setDraft] = useState("");
	const disabled = terminal.status === "closed" || terminal.status === "blocked";

	useEffect(() => {
		setDraft("");
	}, [terminal.key]);

	function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (disabled || draft.length === 0) return;
		onInput(`${draft}\r`);
		setDraft("");
	}

	return (
		<section className="terminal-pane" data-status={terminal.status} data-role={terminal.role} aria-label={`${terminal.label} terminal`}>
			<header className="terminal-pane-head">
				<strong>{terminal.label}</strong>
				<span>{terminal.status}</span>
			</header>
			{terminal.status === "blocked" ? (
				<div className="session-error" role="alert">
					<span>{terminal.error || "Terminal could not be attached."}</span>
					<Button type="button" variant="plain" onClick={onRecover}>
						Return to context
					</Button>
				</div>
			) : null}
			<pre className="terminal-output" aria-live="polite">{terminal.output ?? ""}</pre>
			<form className="terminal-input-form" onSubmit={handleSubmit}>
				<Input
					aria-label={`Write to ${terminal.label}`}
					autoComplete="off"
					className="terminal-input"
					disabled={disabled}
					onChange={(event) => setDraft(event.currentTarget.value)}
					spellCheck={false}
					value={draft}
				/>
				<Button className="terminal-send-button" disabled={disabled || draft.length === 0} type="submit" variant="plain">
					Send
				</Button>
			</form>
		</section>
	);
}

function ContextOverview({
	actions,
	createSession,
	openSession,
	overview,
}: {
	actions: OverviewActions;
	createSession: (contextId: string, input: string, value: string) => Promise<void>;
	openSession: (contextId: string, sessionId: string) => void;
	overview: ContextOverviewView;
}) {
	return (
		<div className="context-overview">
			<div className="overview-strip" aria-label={`${overview.name} totals`}>
				<span>{sessionCountText(overview.sessionCount)}</span>
				{overview.sections.length > 0 ? <span>{sectionCountText(overview.sections.length)}</span> : null}
			</div>

			{overview.newSession ? (
				<NewSessionShell createSession={createSession} contextName={overview.name} form={overview.newSession} id={overview.id} />
			) : null}

			{overview.emptyText ? <p className="overview-empty">{overview.emptyText}</p> : null}

			{overview.slabs.map((slab) => (
				<ContextSlab key={slab.cause} contextId={overview.id} onOpen={openSession} slab={slab} />
			))}

			{overview.groups.map((group) => (
				<ContextGroup key={group.key} contextId={overview.id} group={group} onOpen={openSession} />
			))}

			{overview.monitors.length > 0 ? <MonitorList actions={actions} contextId={overview.id} monitors={overview.monitors} /> : null}
			{overview.sections.length > 0 ? <BoardSectionList sections={overview.sections} /> : null}
		</div>
	);
}

function ContextSlab({
	contextId,
	onOpen,
	slab,
}: {
	contextId: string;
	onOpen: (contextId: string, sessionId: string) => void;
	slab: ContextOverviewSlab;
}) {
	return (
		<section className="overview-panel overview-slab" data-cause={slab.cause} aria-label={slab.label}>
			<header className="overview-panel-head">
				<strong>{slab.label}</strong>
				<span>{slab.count}</span>
			</header>
			{slab.reason ? <p className="overview-reason">{slab.reason}</p> : null}
			<div className="context-session-list">
				{slab.members.map((row) => (
					<ContextSessionRow key={row.id} contextId={contextId} onOpen={onOpen} row={{ ...row, state: row.state ?? slab.cause }} />
				))}
			</div>
		</section>
	);
}

function ContextGroup({
	contextId,
	group,
	onOpen,
}: {
	contextId: string;
	group: ContextOverviewGroup;
	onOpen: (contextId: string, sessionId: string) => void;
}) {
	return (
		<section className="overview-panel" aria-label={group.label}>
			<header className="overview-panel-head">
				<strong>{group.label}</strong>
				<span>{group.rows.length}</span>
			</header>
			<div className="context-session-list">
				{group.rows.map((row) => (
					<ContextSessionRow key={row.id} contextId={contextId} onOpen={onOpen} row={row} />
				))}
			</div>
		</section>
	);
}

function ContextSessionRow({
	contextId,
	onOpen,
	row,
}: {
	contextId: string;
	onOpen: (contextId: string, sessionId: string) => void;
	row: ContextOverviewRow;
}) {
	return (
		<ControlTooltip label={row.title}>
			<Button
				className="context-session-row"
				aria-label={`Open ${row.title}`}
				onClick={() => onOpen(contextId, row.id)}
			>
				<span className="session-state-pill">{row.state ?? "session"}</span>
				<strong>{row.title}</strong>
				{row.age ? <span className="session-age">{row.age}</span> : null}
			</Button>
		</ControlTooltip>
	);
}

function MonitorList({
	actions,
	contextId,
	monitors,
}: {
	actions: OverviewActions;
	contextId: string;
	monitors: ContextOverviewMonitor[];
}) {
	return (
		<section className="overview-panel overview-machinery" aria-label="Machinery">
			<header className="overview-panel-head">
				<strong>Machinery</strong>
				<span>{monitors.length}</span>
			</header>
			<div className="context-monitor-list">
				{monitors.map((monitor) => (
					<article className="context-monitor" key={monitor.id}>
						<div className="context-monitor-copy">
							<strong>{monitor.title}</strong>
							<span>{monitor.meta}</span>
						</div>
						<span className="monitor-status" data-running={monitor.running ? "true" : "false"}>
							{monitor.status}
						</span>
						<Toolbar className="context-action-row" aria-label={`${monitor.title} actions`}>
							{monitor.actions.map((action) => {
								if (!isWatchPrsAction(action)) {
									return (
										<MonitorActionChip actions={actions} action={action} key={action} monitor={monitor} />
									);
								}
								const triggerId = `watch-prs-${monitor.id}`;
								return (
									<WatchPrsDialog
										key={action}
										action={action}
										actions={actions}
										contextId={contextId}
										monitor={monitor}
										triggerId={triggerId}
									/>
								);
							})}
						</Toolbar>
					</article>
				))}
			</div>
		</section>
	);
}

const MONITOR_RUNTIME_ACTIONS: Record<string, "start" | "stop" | "run"> = {
	Start: "start",
	Pause: "stop",
	"Run now": "run",
};

function MonitorActionChip({
	action,
	actions,
	monitor,
}: {
	action: string;
	actions: OverviewActions;
	monitor: ContextOverviewMonitor;
}) {
	const [busy, setBusy] = useState(false);
	const runtimeAction = MONITOR_RUNTIME_ACTIONS[action];

	async function handleClick() {
		if (!runtimeAction || busy) return;
		setBusy(true);
		try {
			await actions.monitorAction(runtimeAction, monitor.id, monitor.title);
		} finally {
			setBusy(false);
		}
	}

	return (
		<ControlTooltip label={monitorActionHint(action)}>
			<ToolbarButton
				className="context-action-chip context-action-button"
				aria-label={`${action}: ${monitor.title}`}
				disabled={!runtimeAction || busy}
				onClick={() => void handleClick()}
				type="button"
			>
				{action}
			</ToolbarButton>
		</ControlTooltip>
	);
}

function monitorActionHint(action: string) {
	if (action === "Run now") return "Run one poll cycle now";
	if (action === "Pause") return "Pause this monitor's scheduler";
	if (action === "Start") return "Start this monitor's scheduler";
	return action;
}

function WatchPrsDialog({
	action,
	actions,
	contextId,
	monitor,
	triggerId,
}: {
	action: string;
	actions: OverviewActions;
	contextId: string;
	monitor: ContextOverviewMonitor;
	triggerId: string;
}) {
	const [open, setOpen] = useState(false);

	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<ControlTooltip label="Choose which PRs this monitor babysits (opt-in)">
				<DialogTrigger asChild>
					<ToolbarButton
						id={triggerId}
						className="context-action-chip context-action-button"
						aria-label={`Watch PRs for ${monitor.title}`}
					>
						{action}
					</ToolbarButton>
				</DialogTrigger>
			</ControlTooltip>
			<ModalDialogContent heading="Watch PRs" id={triggerId}>
				<WatchPrsModal
					actions={actions}
					contextId={contextId}
					monitorId={monitor.id}
					monitorTitle={monitor.title}
					onDone={() => setOpen(false)}
					open={open}
					watchedPrs={monitor.watchedPrs ?? []}
				/>
			</ModalDialogContent>
		</Dialog>
	);
}

function BoardSectionList({ sections }: { sections: ContextOverviewSection[] }) {
	return (
		<section className="overview-panel" aria-label="Board sections">
			<header className="overview-panel-head">
				<strong>Board sections</strong>
				<span>{sections.length}</span>
			</header>
			<div className="board-section-list">
				{sections.map((section) => (
					<div className="board-section-row" key={section.id}>
						<strong>{section.title}</strong>
						<span>{eventCountText(section.count)}</span>
					</div>
				))}
			</div>
		</section>
	);
}

function NewSessionShell({
	contextName,
	createSession,
	form,
	id,
}: {
	contextName: string;
	createSession: (contextId: string, input: string, value: string) => Promise<void>;
	form: NonNullable<ContextOverviewView["newSession"]>;
	id: string;
}) {
	const inputId = `new-session-${id}`;
	const [draft, setDraft] = useState(form.defaultValue);
	const [submitting, setSubmitting] = useState(false);

	useEffect(() => {
		setDraft(form.defaultValue);
	}, [form.defaultValue]);

	async function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const trimmed = draft.trim();
		if (!trimmed || submitting) return;
		setSubmitting(true);
		try {
			await createSession(id, form.input, trimmed);
		} finally {
			setSubmitting(false);
		}
	}

	return (
		<form className="context-new-session" aria-label={`New session in ${contextName}`} onSubmit={handleSubmit}>
			<Label htmlFor={inputId}>{form.label}</Label>
			<div className="new-session-fields">
				<Input
					id={inputId}
					value={draft}
					className="new-session-input"
					aria-label={`${form.label} input`}
					autoComplete="off"
					onChange={(event) => setDraft(event.currentTarget.value)}
					placeholder={form.placeholder}
					spellCheck={false}
				/>
				<ControlTooltip label={`Start ${form.label}`}>
					<Button className="new-session-submit" aria-label={`Start ${form.label}`} disabled={submitting || draft.trim().length === 0} type="submit">
						<span className="button-icon" aria-hidden="true">
							+
						</span>
						<span>Start</span>
					</Button>
				</ControlTooltip>
			</div>
			<p className="new-session-hint">
				{form.input === "pr"
					? "Starts an agent session on the PR's head branch in this context."
					: "Starts an agent session on this branch in this context."}
			</p>
		</form>
	);
}

function sessionCountText(count: number) {
	return `${count} ${count === 1 ? "session" : "sessions"}`;
}

function sectionCountText(count: number) {
	return `${count} board ${count === 1 ? "section" : "sections"}`;
}

function eventCountText(count: number) {
	return `${count} ${count === 1 ? "event" : "events"}`;
}

function Statusbar({
	activeContext,
	activeProfile,
	addRemote,
	boardSummary,
	lastAction,
	profiles,
	selectProfile,
	selectTheme,
	theme,
}: StatusbarProps) {
	const profileTriggerRef = useRef<HTMLButtonElement>(null);
	const [addRemoteOpen, setAddRemoteOpen] = useState(false);

	return (
		<footer className="tend-statusbar" aria-label="Board status">
			<div className="statusbar-group">
				<span className="wordmark">Tend</span>
				<Dialog open={addRemoteOpen} onOpenChange={setAddRemoteOpen}>
					<DropdownMenu modal={false}>
						<ControlTooltip label="Profile">
							<DropdownMenuTrigger asChild>
								<Button
									ref={profileTriggerRef}
									id="profile-trigger"
									className="status-control"
									aria-label={`Current profile: ${activeProfile.label} at ${activeProfile.location}`}
									size="compact"
								>
									<span>Profile</span>
									<strong>{activeProfile.label}</strong>
									<span className="chevron" aria-hidden="true">
										v
									</span>
								</Button>
							</DropdownMenuTrigger>
						</ControlTooltip>
						<ProfileDropdownContent
							activeProfile={activeProfile}
							profiles={profiles}
							selectProfile={selectProfile}
							onAddRemote={() => setAddRemoteOpen(true)}
						/>
					</DropdownMenu>
					<ModalDialogContent
						heading="Add SSH connection"
						id="add-remote"
						onCloseAutoFocus={(event) => {
							event.preventDefault();
							profileTriggerRef.current?.focus();
						}}
					>
						<AddRemoteModal addRemote={addRemote} onDone={() => setAddRemoteOpen(false)} />
					</ModalDialogContent>
				</Dialog>
				<span
					className="connection-state"
					data-state={activeProfile.state}
					aria-label={`Connection: ${activeProfile.statusText}`}
				>
					{activeProfile.statusText}
				</span>
				<span className="profile-location">{activeProfile.location}</span>
			</div>

			<div className="statusbar-group statusbar-group-right">
				<span className="wire-tail">{lastAction}</span>
				<span className="board-summary">{activeContext.activeSession}</span>
				<span className="board-summary">{boardSummary}</span>
				<DropdownMenu modal={false}>
					<ControlTooltip label="Theme">
						<DropdownMenuTrigger asChild>
							<Button
								id="theme-trigger"
								className="status-control theme-control"
								aria-label={`Current theme: ${theme.label}`}
								size="compact"
							>
								<span className="button-icon" aria-hidden="true">
									T
								</span>
								<strong>{theme.label}</strong>
								<span className="chevron" aria-hidden="true">
									v
								</span>
							</Button>
						</DropdownMenuTrigger>
					</ControlTooltip>
					<DropdownMenuContent
						className="theme-dropdown"
						id="theme-menu"
						side="top"
						align="end"
						aria-label="Theme"
					>
						<DropdownMenuRadioGroup value={theme.name} onValueChange={(themeName) => selectTheme(themeName as ThemeName)}>
							{THEME_SEEDS.map((themeOption) => (
								<DropdownMenuRadioItem
									className="dropdown-radio-row"
									key={themeOption.name}
									value={themeOption.name}
								>
									<DropdownMenuItemIndicator className="dropdown-radio-indicator">
										<span className="dropdown-radio-dot" aria-hidden="true" />
									</DropdownMenuItemIndicator>
									<strong>{themeOption.label}</strong>
								</DropdownMenuRadioItem>
							))}
						</DropdownMenuRadioGroup>
					</DropdownMenuContent>
				</DropdownMenu>
			</div>
		</footer>
	);
}

function ProfileDropdownContent({
	activeProfile,
	onAddRemote,
	profiles,
	selectProfile,
}: {
	activeProfile: TendShellState["activeProfile"];
	onAddRemote: () => void;
	profiles: TendShellState["profiles"];
	selectProfile: TendShellState["selectProfile"];
}) {
	const items = profileMenuItems(profiles);
	const profileItems = items.filter((item) => item.kind === "profile");
	const actionItems = items.filter((item) => item.kind === "action");

	return (
		<DropdownMenuContent
			className="profile-dropdown"
			id="profile-menu"
			side="top"
			align="start"
			aria-label="Profile"
		>
			<DropdownMenuRadioGroup value={activeProfile.id} onValueChange={selectProfile}>
				{profileItems.map((item) => (
					<DropdownMenuRadioItem
						className="dropdown-radio-row"
						key={item.id}
						value={item.id}
					>
						<DropdownMenuItemIndicator className="dropdown-radio-indicator">
							<span className="dropdown-radio-dot" aria-hidden="true" />
						</DropdownMenuItemIndicator>
						<span className="dropdown-radio-copy">
							<strong>{item.label}</strong>
							{item.meta ? <span>{item.meta}</span> : null}
						</span>
					</DropdownMenuRadioItem>
				))}
			</DropdownMenuRadioGroup>
			{actionItems.map((item) => (
				<DropdownMenuItem className="dropdown-action-row" onSelect={onAddRemote} key={item.id}>
					<span>{item.label}</span>
				</DropdownMenuItem>
			))}
		</DropdownMenuContent>
	);
}

function ModalDialogContent({
	children,
	heading,
	id,
	onCloseAutoFocus,
}: {
	children: ReactNode;
	heading: string;
	id: string;
	onCloseAutoFocus?: ComponentProps<typeof DialogContent>["onCloseAutoFocus"];
}) {
	const titleId = `${id}-title`;
	const closeId = `${id}-close`;

	return (
		<DialogContent
			aria-describedby={`${id}-description`}
			aria-labelledby={titleId}
			onCloseAutoFocus={onCloseAutoFocus}
		>
			<header className="modal-head">
				<DialogTitle id={titleId}>{heading}</DialogTitle>
				<DialogDescription className="sr-only" id={`${id}-description`}>
					{heading}
				</DialogDescription>
				<DialogClose asChild>
					<Button className="modal-close-button" id={closeId} type="button" aria-label="Close" size="icon" variant="plain">
						x
					</Button>
				</DialogClose>
			</header>
			{children}
		</DialogContent>
	);
}

function NewContextModal({
	createContext,
	listModels,
	onDone,
}: {
	createContext: TendShellState["createContext"];
	listModels: TendShellState["listModels"];
	onDone: () => void;
}) {
	const [contextName, setContextName] = useState("");
	const [contextIntent, setContextIntent] = useState("");
	const [selectedModelId, setSelectedModelId] = useState(MODEL_OPTIONS[0]?.id ?? "default");
	const [models, setModels] = useState(MODEL_OPTIONS);
	const [status, setStatus] = useState("");
	const [submitting, setSubmitting] = useState(false);

	// Lazily fetch pi's model list once per modal open; degrades silently to
	// just "Default" when pi can't be listed (offline, remote down).
	useEffect(() => {
		let cancelled = false;
		void listModels().then((list) => {
			if (!cancelled && list.length > 0) setModels(modelOptions(list));
		});
		return () => {
			cancelled = true;
		};
	}, [listModels]);

	const canSubmit = contextName.trim().length > 0 && contextIntent.trim().length > 0 && !submitting;

	async function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!canSubmit) return;
		setSubmitting(true);
		setStatus("Creating context…");
		const response = await createContext({
			name: contextName,
			intent: contextIntent,
			model: selectedModelId === "default" ? undefined : selectedModelId,
		});
		setSubmitting(false);
		if (!response.ok) {
			setStatus(response.message ?? "Couldn't create the context.");
			return;
		}
		setStatus("");
		onDone();
	}

	return (
		<form className="modal-form" onSubmit={handleSubmit}>
			<Label className="modal-field" htmlFor="context-name">
				<span>Name</span>
				<Input
					id="context-name"
					autoFocus
					autoComplete="off"
					onChange={(event) => setContextName(event.currentTarget.value)}
					placeholder="Nightly deploy"
					value={contextName}
				/>
			</Label>
			<Label className="modal-field" htmlFor="context-intent">
				<span>Intent</span>
				<Textarea
					id="context-intent"
					onChange={(event) => setContextIntent(event.currentTarget.value)}
					rows={4}
					placeholder="Describe the work this context should track."
					value={contextIntent}
				/>
			</Label>
			<div className="modal-field">
				<Label htmlFor="context-model-trigger">Model</Label>
				<Select value={selectedModelId} onValueChange={setSelectedModelId}>
					<SelectTrigger id="context-model-trigger">
						<strong>
							<SelectValue placeholder="Default" />
						</strong>
					</SelectTrigger>
					<SelectContent className="model-inline-picker" id="context-model-options" aria-label="Models">
						{models.map((model) => (
							<SelectItem
								key={model.id}
								textValue={model.label}
								value={model.id}
							>
								<strong>
									<SelectItemText>{model.label}</SelectItemText>
								</strong>
								<span>{model.id}</span>
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</div>
			<p className="modal-hint">Creates the context recipe, then opens an agent session primed to interview you and finish setting it up.</p>
			<footer className="modal-actions">
				<span className="modal-state" role="status">
					{status}
				</span>
				<Button className="modal-primary-action" disabled={!canSubmit} size="compact" type="submit" variant="plain">
					Create &amp; open
				</Button>
			</footer>
		</form>
	);
}

function AddRemoteModal({ addRemote, onDone }: { addRemote: TendShellState["addRemote"]; onDone: () => void }) {
	const [remoteName, setRemoteName] = useState("");
	const [remoteTarget, setRemoteTarget] = useState("");
	const [remoteStateDir, setRemoteStateDir] = useState("");
	const [useZellij, setUseZellij] = useState(true);
	const [status, setStatus] = useState("");
	const canSave = remoteTarget.trim().length > 0;

	function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (!canSave) return;
		const added = addRemote({
			kind: "ssh",
			name: remoteName,
			target: remoteTarget,
			remoteStateDir,
			mux: useZellij ? "zellij" : "tmux",
		});
		if (!added) {
			setStatus("Enter an SSH host like devbox or user@host.");
			return;
		}
		onDone();
	}

	return (
		<form className="modal-form" onSubmit={handleSubmit}>
			<Label className="modal-field" htmlFor="remote-manual-name">
				<span>Display name</span>
				<Input id="remote-manual-name" autoComplete="off" placeholder="Optional" value={remoteName} onChange={(event) => setRemoteName(event.currentTarget.value)} />
			</Label>
			<Label className="modal-field" htmlFor="remote-manual-target">
				<span>SSH host</span>
				<Input
					id="remote-manual-target"
					autoFocus
					autoComplete="off"
					spellCheck={false}
					placeholder="host or user@host"
					value={remoteTarget}
					onChange={(event) => setRemoteTarget(event.currentTarget.value)}
				/>
			</Label>
			<Label className="modal-field" htmlFor="remote-manual-state">
				<span>Remote state dir</span>
				<Input
					id="remote-manual-state"
					autoComplete="off"
					spellCheck={false}
					placeholder="~/.pi/tend"
					value={remoteStateDir}
					onChange={(event) => setRemoteStateDir(event.currentTarget.value)}
				/>
			</Label>
			<Label className="modal-switch-row" htmlFor="remote-manual-zellij">
				<Switch id="remote-manual-zellij" defaultChecked aria-label="Use zellij for sessions" onCheckedChange={setUseZellij} />
				<span>Use zellij for sessions</span>
			</Label>
			<footer className="modal-actions modal-actions-split">
				<span className="modal-state" role="status">
					{status}
				</span>
				<DialogClose asChild>
					<Button className="modal-secondary-action" size="compact" type="button" variant="plain">
						Cancel
					</Button>
				</DialogClose>
				<Button className="modal-primary-action" disabled={!canSave} size="compact" type="submit" variant="plain">
					Save
				</Button>
			</footer>
		</form>
	);
}

type WatchPrChoice = ReturnType<typeof watchPrChoices>[number];

function WatchPrsModal({
	actions,
	contextId,
	monitorId,
	monitorTitle,
	onDone,
	open,
	watchedPrs,
}: {
	actions: OverviewActions;
	contextId: string;
	monitorId: string;
	monitorTitle: string;
	onDone: () => void;
	open: boolean;
	watchedPrs: NonNullable<ContextOverviewMonitor["watchedPrs"]>;
}) {
	const [choices, setChoices] = useState<WatchPrChoice[]>(() => watchPrChoices(watchedPrs));
	const [status, setStatus] = useState("Loading open PRs…");
	const [saving, setSaving] = useState(false);

	// The list of open PRs comes from the same tend_list_prs the old renderer
	// used; the saved watch list stays visible even when a PR is no longer open.
	useEffect(() => {
		if (!open) return;
		let cancelled = false;
		setStatus("Loading open PRs…");
		void actions.listPrs(contextId).then((response) => {
			if (cancelled) return;
			const prs =
				response.ok && Array.isArray((response.data as { prs?: unknown[] } | undefined)?.prs)
					? ((response.data as { prs: Array<{ number?: unknown; title?: unknown }> }).prs)
					: undefined;
			if (!response.ok) {
				setStatus(`Couldn't list open PRs (${response.code ?? "error"}) — showing the saved watch list.`);
			} else {
				setStatus("");
			}
			// When the listing failed, pass no open-PR list so saved entries render
			// plainly instead of being mislabeled "(no longer open)".
			setChoices(watchPrChoices(watchedPrs, response.ok ? (prs ?? []) : undefined));
		});
		return () => {
			cancelled = true;
		};
		// watchedPrs is board state that refreshes after save; reloading the modal
		// list mid-edit would clobber unchecked boxes, so only `open` retriggers.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, contextId]);

	function toggleChoice(number: number, checked: boolean) {
		setChoices((current) => current.map((choice) => (choice.number === number ? { ...choice, checked } : choice)));
	}

	async function handleSave() {
		setSaving(true);
		setStatus("Saving…");
		const selected = choices.filter((choice) => choice.checked).map((choice) => choice.number);
		const response = await actions.saveWatchedPrs(monitorId, selected);
		setSaving(false);
		if (!response.ok) {
			setStatus(response.message ?? "Couldn't save the watch list.");
			return;
		}
		onDone();
	}

	return (
		<div className="modal-form">
			<div className="watch-context-line">{monitorTitle}</div>
			<div className="watch-pr-list" aria-label="Pull requests">
				{choices.length === 0 && !status ? <p className="watch-empty">No open PRs.</p> : null}
				{choices.map((choice) => (
					<Label className="modal-check-row watch-pr-row" htmlFor={choice.id} key={choice.id}>
						<Checkbox
							id={choice.id}
							checked={choice.checked}
							onCheckedChange={(checked) => toggleChoice(choice.number, checked === true)}
							aria-label={choice.label}
						/>
						<span>{choice.label}</span>
					</Label>
				))}
			</div>
			<footer className="modal-actions modal-actions-split">
				<span className="modal-state" role="status">
					{status}
				</span>
				<DialogClose asChild>
					<Button className="modal-secondary-action" id="watch-prs-cancel" autoFocus size="compact" type="button" variant="plain">
						Cancel
					</Button>
				</DialogClose>
				<Button className="modal-primary-action" disabled={saving} onClick={() => void handleSave()} size="compact" type="button" variant="plain">
					Save
				</Button>
			</footer>
		</div>
	);
}

export function TendBoardShell() {
	const shell = useTendShellState();
	const overviewActions: OverviewActions = {
		monitorAction: shell.monitorAction,
		listPrs: shell.listPrs,
		saveWatchedPrs: shell.saveWatchedPrs,
	};

	return (
		<ToastProvider swipeDirection="right" duration={SESSION_NOTICE_DURATION_MS}>
			<TooltipProvider delayDuration={300}>
				<div className="titlebar-drag" data-tauri-drag-region />
				<main className="board-shell tend-react-shell" data-demo={shell.isDemoData ? "true" : "false"} aria-label="Tend board">
					{shell.isDemoData ? (
						<aside className="demo-data-banner" role="status">
							<strong>Demo data</strong>
							<span>The Tend bridge is unavailable; actions do not affect live workflows.</span>
						</aside>
					) : null}
					<Sidebar
						activeContext={shell.activeContext}
						contexts={shell.contexts}
						createContext={shell.createContext}
						listModels={shell.listModels}
						resumeAll={shell.resumeAll}
						selectContext={shell.selectContext}
						splitContext={shell.splitContext}
					/>
					<Workspace
						actions={overviewActions}
						activePane={shell.activePane}
						createSession={shell.createSession}
						exitSession={shell.exitSession}
						invokeTend={shell.invokeTend}
						openSession={shell.openSession}
						panes={shell.panes}
						selectContext={shell.selectContext}
						selectPane={shell.selectPane}
					/>
					<Statusbar
						activeContext={shell.activeContext}
						activeProfile={shell.activeProfile}
						addRemote={shell.addRemote}
						boardSummary={shell.boardSummary}
						lastAction={shell.lastAction}
						profiles={shell.profiles}
						selectProfile={shell.selectProfile}
						selectTheme={shell.selectTheme}
						theme={shell.theme}
					/>
				</main>
				<ToastViewport className="session-toast-viewport" />
			</TooltipProvider>
		</ToastProvider>
	);
}

export default TendBoardShell;
