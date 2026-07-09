import { type ComponentProps, type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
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
import { MODEL_OPTIONS, isWatchPrsAction, profileMenuItems, watchPrChoices } from "./state/modalState.js";
import { usePaneTerminalLifecycle, type SessionSurface } from "./state/usePaneTerminalLifecycle";
import {
	buildDocsSurface,
	buildReviewSurface,
	normalizeQuestionChoiceValue,
	questionChoiceOptions,
} from "./state/reviewDocsSurface.js";
import { useTendShellState, type TendShellState } from "./state/useTendShellState";

const SESSION_NOTICE_DURATION_MS = 1_000_000_000;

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
	"activeContext" | "contexts" | "resumeAll" | "selectContext" | "splitContext"
>;

type WorkspaceProps = Pick<TendShellState, "activePane" | "createSession" | "exitSession" | "openSession" | "panes" | "selectPane"> & {
	invokeTend: TendShellState["invokeTend"];
};

type StatusbarProps = Pick<
	TendShellState,
	"activeContext" | "activeProfile" | "boardSummary" | "lastAction" | "profiles" | "selectProfile" | "selectTheme" | "theme"
>;

function Workspace({ activePane, createSession, exitSession, invokeTend, openSession, panes, selectPane }: WorkspaceProps) {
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
					activePaneId={activePane.id}
					isActive={pane.id === activePane.id}
					isPrimary={index === 0}
					createSession={createSession}
					exitSession={exitSession}
					invokeTend={invokeTend}
					openSession={openSession}
					selectPane={selectPane}
				/>
			))}
		</div>
	);
}

function Sidebar({ activeContext, contexts, resumeAll, selectContext, splitContext }: SidebarProps) {
	return (
		<aside className="tend-sidebar" aria-label="Sessions by context">
			<div className="sidebar-tools">
				<Dialog>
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
						<NewContextModal />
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
	activePaneId,
	createSession,
	isActive,
	isPrimary,
	exitSession,
	invokeTend,
	openSession,
	pane,
	selectPane,
}: {
	activePaneId: string;
	createSession: (contextId: string, input: string, value: string) => Promise<void>;
	isActive: boolean;
	isPrimary: boolean;
	exitSession: (contextId: string) => void;
	invokeTend: TendShellState["invokeTend"];
	openSession: (contextId: string, sessionId: string) => void;
	pane: WorkspacePaneSeed;
	selectPane: TendShellState["selectPane"];
}) {
	return (
		<section
			className={`workspace-pane ${isPrimary ? "workspace-pane-primary" : "workspace-pane-secondary"}`}
			data-active={isActive ? "true" : "false"}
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
				<ContextOverview createSession={createSession} overview={pane.overview} openSession={openSession} />
			) : (
				<span className="pane-status-line">{pane.status}</span>
			)}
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
	const terminalVisible = terminal.surface === "terminal";
	const reviewSurface = buildReviewSurface(session);
	const docsSurface = buildDocsSurface(session);
	function handleSurfaceChange(value: string) {
		if (value === "terminal" || value === "review" || value === "docs") {
			terminal.showSurface(value as SessionSurface);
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
						<ControlTooltip label="Back to the context">
							<Button
								className="session-back-button"
								aria-label="Back to the context"
								onClick={() => exitSession(session.contextId)}
								size="icon"
							>
								<span aria-hidden="true">&lt;</span>
							</Button>
						</ControlTooltip>
						<nav className="session-crumbs" aria-label="Breadcrumb">
							{session.crumbs.map((crumb, index) => (
								<span className={index === session.crumbs.length - 1 ? "session-crumb-current" : "session-crumb"} key={`${crumb.level}:${crumb.id ?? "root"}`}>
									{crumb.label}
								</span>
							))}
						</nav>
						<span className="session-state-chip">{session.status}</span>
						{session.activity ? <span className="session-activity-chip">{session.activity}</span> : null}
						<strong className="session-title">{session.title}</strong>
						<span className="session-meta">{session.metaParts.join(" · ")}</span>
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
								<ControlTooltip label="Exit">
									<ToolbarButton
										className="session-action-button"
										aria-label="Exit session"
										onClick={() => exitSession(session.contextId)}
									>
										Exit
									</ToolbarButton>
								</ControlTooltip>
								<ControlTooltip label="Stop">
									<span className="tooltip-disabled-anchor">
										<ToolbarButton className="session-action-button session-stop-button" aria-label="Stop session" disabled>
											Stop
										</ToolbarButton>
									</span>
								</ControlTooltip>
							</Toolbar>
						</div>
					</header>

					{session.error ? <div className="session-error">Error: {session.error}</div> : null}

					<div className="session-body" data-surface={terminal.surface}>
						<TabsContent value="terminal" className="session-tab-panel session-terminal-tab-panel">
							<div className="session-terminals" data-shell-open={terminal.shellOpen ? "true" : "false"}>
								<TerminalWell terminal={terminal.terminals.agent} onInput={(data) => terminal.sendTerminalInput("agent", data)} />
								<CollapsibleContent className="session-shell-panel">
									<TerminalWell terminal={terminal.terminals.shell} onInput={(data) => terminal.sendTerminalInput("shell", data)} />
								</CollapsibleContent>
							</div>
						</TabsContent>
						<TabsContent value="review" className="session-tab-panel">
							<ReviewSurfacePanel surface={reviewSurface} />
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
					<ControlTooltip label="Full">
						<SheetTrigger asChild>
							<ToolbarButton
								className="session-action-button"
								aria-label="Expand session view"
								aria-expanded={terminal.fullscreen}
							>
								Full
							</ToolbarButton>
						</SheetTrigger>
					</ControlTooltip>,
				)}
				<SheetContent className="session-fullscreen-content">
					<SheetTitle className="sr-only">{session.title} full session view</SheetTitle>
					{renderSessionPanel(
						<ControlTooltip label="Full">
							<SheetClose asChild>
								<ToolbarButton
									className="session-action-button"
									aria-label="Exit full session view"
									aria-expanded={terminal.fullscreen}
								>
									Full
								</ToolbarButton>
							</SheetClose>
						</ControlTooltip>,
					)}
				</SheetContent>
		</Sheet>
	);
}

type ReviewSurfaceView = ReturnType<typeof buildReviewSurface>;
type DocsSurfaceView = ReturnType<typeof buildDocsSurface>;

function ReviewSurfacePanel({ surface }: { surface: ReviewSurfaceView }) {
	return (
		<section className="session-review-surface" aria-label={surface.title}>
			<header className="review-surface-head">
				<div>
					<span className="surface-kicker">Review</span>
					<h3>{surface.subtitle}</h3>
				</div>
				<Toolbar className="review-decision-row" aria-label="Review decisions">
					{surface.decisions.map((decision) => (
						<ToolbarButton className="review-decision-button" disabled={decision.disabled} key={decision.id} type="button">
							{decision.label}
						</ToolbarButton>
					))}
				</Toolbar>
			</header>
			<div className="review-surface-grid">
				<section className="review-panel" aria-label="Review summary">
					<header className="review-panel-head">
						<strong>Summary</strong>
					</header>
					<div className="review-summary-list">
						{surface.summary.map((row) => (
							<div className="review-summary-row" key={row.label}>
								<span>{row.label}</span>
								<strong>{row.value}</strong>
							</div>
						))}
					</div>
				</section>
				<section className="review-panel" aria-label="Review sources">
					<header className="review-panel-head">
						<strong>Sources</strong>
					</header>
					<div className="review-source-list">
						{surface.sources.map((source) => (
							<div className="review-source-row" key={source.id}>
								<strong>{source.label}</strong>
								<span>{source.status}</span>
							</div>
						))}
					</div>
				</section>
				<section className="review-panel review-files-panel" aria-label="Diff files">
					<header className="review-panel-head">
						<strong>Files</strong>
						<span>{surface.files.length}</span>
					</header>
					<div className="review-source-list">
						{surface.files.map((file) => (
							<div className="review-source-row" key={file.path}>
								<strong>{file.path}</strong>
								<span>{file.status}</span>
							</div>
						))}
					</div>
				</section>
				<section className="review-panel review-comment-panel" aria-label="Review comments">
					<header className="review-panel-head">
						<strong>Comments</strong>
					</header>
					<Textarea className="review-comment-box" readOnly value={surface.commentDraft} aria-label="Review comment draft" />
				</section>
			</div>
		</section>
	);
}

function DocsSurfacePanel({ surface }: { surface: DocsSurfaceView }) {
	return (
		<section className="session-review-surface session-docs-surface" aria-label={surface.title}>
			<header className="review-surface-head">
				<div>
					<span className="surface-kicker">Docs</span>
					<h3>{surface.subtitle}</h3>
				</div>
				<Toolbar className="review-decision-row" aria-label="Docs actions">
					<ToolbarButton className="review-decision-button" disabled type="button">
						Submit answers
					</ToolbarButton>
				</Toolbar>
			</header>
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
				<section className="review-panel docs-ask-panel" aria-label={surface.askForm.title}>
					<header className="review-panel-head">
						<strong>{surface.askForm.title}</strong>
					</header>
					<div className="docs-question-list">
						{surface.askForm.questions.map((question) => (
							<div className="docs-question" key={question.id}>
								<Label htmlFor={`${surface.askForm.id}-${question.id}`}>{question.label}</Label>
								{question.type === "choice" ? (
									<QuestionChoiceSelect formId={surface.askForm.id} question={question} />
								) : (
									<Textarea id={`${surface.askForm.id}-${question.id}`} readOnly value={question.value} />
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
	formId,
	question,
}: {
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
		<Select value={selectedValue} onValueChange={setSelectedValue} name={inputId} disabled={options.length === 0}>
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
	terminal,
}: {
	onInput: (data: string) => void;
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
		<section className="terminal-pane" data-role={terminal.role} aria-label={`${terminal.label} terminal`}>
			<header className="terminal-pane-head">
				<strong>{terminal.label}</strong>
				<span>{terminal.status}</span>
			</header>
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
	createSession,
	openSession,
	overview,
}: {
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

			{overview.emptyText ? <p className="overview-empty">{overview.emptyText}</p> : null}

			{overview.slabs.map((slab) => (
				<ContextSlab key={slab.cause} contextId={overview.id} onOpen={openSession} slab={slab} />
			))}

			{overview.groups.map((group) => (
				<ContextGroup key={group.key} contextId={overview.id} group={group} onOpen={openSession} />
			))}

			{overview.monitors.length > 0 ? <MonitorList monitors={overview.monitors} /> : null}
			{overview.sections.length > 0 ? <BoardSectionList sections={overview.sections} /> : null}
			{overview.newSession ? (
				<NewSessionShell createSession={createSession} contextName={overview.name} form={overview.newSession} id={overview.id} />
			) : null}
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
		<section className="overview-panel overview-slab" aria-label={slab.label}>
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

function MonitorList({ monitors }: { monitors: ContextOverviewMonitor[] }) {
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
										<ToolbarButton className="context-action-chip context-action-button" disabled key={action} type="button">
											{action}
										</ToolbarButton>
									);
								}
								const triggerId = `watch-prs-${monitor.id}`;
								return (
									<Dialog key={action}>
										<ControlTooltip label="Watch PRs">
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
											<WatchPrsModal monitorTitle={monitor.title} watchedPrs={monitor.watchedPrs ?? []} />
										</ModalDialogContent>
									</Dialog>
								);
							})}
						</Toolbar>
					</article>
				))}
			</div>
		</section>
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
						<AddRemoteModal />
					</ModalDialogContent>
				</Dialog>
				<span className="connection-state" data-state={activeProfile.state}>
					{activeProfile.statusText}
				</span>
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

function NewContextModal() {
	const [contextName, setContextName] = useState("");
	const [contextIntent, setContextIntent] = useState("");
	const [selectedModelId, setSelectedModelId] = useState(MODEL_OPTIONS[0]?.id ?? "default");

	return (
		<form className="modal-form" onSubmit={(event) => event.preventDefault()}>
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
						{MODEL_OPTIONS.map((model) => (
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
			<footer className="modal-actions">
				<Button className="modal-primary-action" disabled size="compact" type="submit" variant="plain">
					Create &amp; open
				</Button>
			</footer>
		</form>
	);
}

function AddRemoteModal() {
	return (
		<form className="modal-form" onSubmit={(event) => event.preventDefault()}>
			<Label className="modal-field" htmlFor="remote-manual-name">
				<span>Display name</span>
				<Input id="remote-manual-name" autoComplete="off" placeholder="Optional" />
			</Label>
			<Label className="modal-field" htmlFor="remote-manual-target">
				<span>SSH host</span>
				<Input id="remote-manual-target" autoFocus autoComplete="off" spellCheck={false} placeholder="host or user@host" />
			</Label>
			<Label className="modal-field" htmlFor="remote-manual-state">
				<span>Remote state dir</span>
				<Input id="remote-manual-state" autoComplete="off" spellCheck={false} placeholder="~/.pi/tend" />
			</Label>
			<Label className="modal-switch-row" htmlFor="remote-manual-zellij">
				<Switch id="remote-manual-zellij" defaultChecked aria-label="Use zellij for sessions" />
				<span>Use zellij for sessions</span>
			</Label>
			<footer className="modal-actions modal-actions-split">
				<DialogClose asChild>
					<Button className="modal-secondary-action" size="compact" type="button" variant="plain">
						Cancel
					</Button>
				</DialogClose>
				<Button className="modal-primary-action" disabled size="compact" type="submit" variant="plain">
					Save
				</Button>
			</footer>
		</form>
	);
}

function WatchPrsModal({
	monitorTitle,
	watchedPrs,
}: {
	monitorTitle: string;
	watchedPrs: NonNullable<ContextOverviewMonitor["watchedPrs"]>;
}) {
	const choices = watchPrChoices(watchedPrs);

	return (
		<div className="modal-form">
			<div className="watch-context-line">{monitorTitle}</div>
			<div className="watch-pr-list" aria-label="Pull requests">
				{choices.map((choice) => (
					<Label className="modal-check-row watch-pr-row" htmlFor={choice.id} key={choice.id}>
						<Checkbox id={choice.id} defaultChecked={choice.checked} aria-label={choice.label} />
						<span>{choice.label}</span>
					</Label>
				))}
			</div>
			<footer className="modal-actions modal-actions-split">
				<DialogClose asChild>
					<Button className="modal-secondary-action" id="watch-prs-cancel" autoFocus size="compact" type="button" variant="plain">
						Cancel
					</Button>
				</DialogClose>
				<Button className="modal-primary-action" disabled size="compact" type="button" variant="plain">
					Save
				</Button>
			</footer>
		</div>
	);
}

export function TendBoardShell() {
	const shell = useTendShellState();

	return (
		<ToastProvider swipeDirection="right" duration={SESSION_NOTICE_DURATION_MS}>
			<TooltipProvider delayDuration={300}>
				<div className="titlebar-drag" data-tauri-drag-region />
				<main className="board-shell tend-react-shell" aria-label="Tend board">
					<Sidebar
						activeContext={shell.activeContext}
						contexts={shell.contexts}
						resumeAll={shell.resumeAll}
						selectContext={shell.selectContext}
						splitContext={shell.splitContext}
					/>
					<Workspace
						activePane={shell.activePane}
						createSession={shell.createSession}
						exitSession={shell.exitSession}
						invokeTend={shell.invokeTend}
						openSession={shell.openSession}
						panes={shell.panes}
						selectPane={shell.selectPane}
					/>
					<Statusbar
						activeContext={shell.activeContext}
						activeProfile={shell.activeProfile}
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
