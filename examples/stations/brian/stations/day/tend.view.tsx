import { type ComponentProps, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Confirm, ContextMenu, controlKey, type Controls, cx, HourRail, Icon, IconButton, type LifeState, type MenuEntry, Plate, Press, RAIL_HOUR_PX, railSpanOf, Refusal, type RegionProps, RegionActions, type RegionStage, Row, type RowProps, Segmented, type Stand, StationSettings, Suggestion, TimeBand, TimeLeft, useControls, useRuntime, useScreen, useTimers } from "tend/kit";

import { messageOf } from "./lib/errors";
import type { CalendarScreen, MeetingBand, MeetingPromptDraw } from "./calendar/screen";
import { openOutside } from "./lib/open-outside";
import { dayCommandCenter } from "./command-center";
import { CalendarPicker } from "./calendar-picker";
import { CatchUpView } from "./catch-up-view";
import type { CalendarChoice } from "./calendar/port";
import { ReportDraftView } from "./report-view";
import type { ReportDraft } from "./report";
import type { DayReportApply } from "./report-apply";
import { cutByDrag, cutByPlus, emptyTimeAt, hasLength, isOnRail, movedBy, NO_SPAN, onTheRail, resizedBy, type Span, underThePointer } from "./cutting";
import { matchesOf, type Pick } from "./names";
import { needingYouOf, openingsOf, plannedGroupsOf, workersLaneOf, type PlannedEntry, type PlannedGroup } from "./page";
import { type Scope, SCOPE_KINDS, type ScopeKind } from "./north";
import { NeedsYouList } from "./needs-you-view";
import { AssistantReachPicker } from "./assistant-reach-view";
import { AutomaticMeetings } from "./meetings-view";
import type { DrawnReach } from "./assistant-reach";
import { AFK_MODES, CORNER_FADES_MS, DAY_OPENS, NIGHT_ICON, NIGHT_MODES, NO_DRAWN_ASSISTANT, NO_DRAWN_NIGHT, NO_NEEDS, presentDay, type DrawnNight, type DrawnTonight, type DayDrawLike, type DrawnBlock, type DrawnCatchUpRow, type DrawnChild, type Hop, type DrawnChoice, type DrawnCorner, type DrawnDayProposal, type DrawnDoubled, type DrawnNeedsYou, type DrawnGoal, type DrawnGoalProposal, type DrawnLater, type DrawnLog, type DrawnLogLine, type DrawnLogStep, type DrawnMeetings, type DrawnMenuItem, type DrawnName, type DrawnNorth, type DrawnPress, type DrawnProposal, type DrawnTarget, type Tone, type DrawnWorker, type DrawnWrapUp, type LogFilter } from "./presentation";
import { planningClockOf } from "./time";

/* Day renders one timed plan: personal blocks and blocks with Workers share the clock. Worker desks open beside Day, and the shared command center supplies attention and planning actions. The drawn words and lifecycle facts come from the trusted stations; this view keeps only selection, menus, and gestures. */

const BOX = "overflow-hidden rounded-card border border-line bg-card shadow-card";

type Pressed = { readonly id: string; readonly menu: readonly DrawnMenuItem[]; readonly at: { readonly x: number; readonly y: number } };
/** A ⋯ entry that is a choice, its options standing where its menu stood. */
type Choosing = { readonly id: string; readonly label: string; readonly action: string; readonly choice: DrawnChoice; readonly at: { readonly x: number; readonly y: number } };
/** A pointer held down on empty time: the instant it went down on, the empty time around it, where it went down on the screen, and whether it has moved far enough to be a drag. */
type Drag = { readonly from: number; readonly empty: Span; readonly y: number; readonly isDragging: boolean };

/** A block held by the pointer: which one, by its body or one edge, the instant and screen height it was picked up at, whether it has moved far enough to be carried, and where it would land. */
type Carry = { readonly id: string; readonly title: string; readonly state: LifeState; readonly span: Span; readonly edge: Handle; readonly from: number; readonly y: number; readonly isCarrying: boolean; readonly to: Span };
type Handle = "move" | "start" | "end";

const NO_DRAG: Drag = { from: 0, empty: NO_SPAN, y: 0, isDragging: false };
const NO_CARRY: Carry = { id: "", title: "", state: "resting", span: NO_SPAN, edge: "move", from: 0, y: 0, isCarrying: false, to: NO_SPAN };
const DRAG_SLOP_PX = 4;
/** Two lines of a row and the band's border: a block shorter than this stands on one line. */
const TWO_LINES_PX = 48;
const OUTSIDE_EMPTY_TIME = "[data-block], [data-group], [data-planned-worker], [data-meeting], [data-draft], [data-carry], button, input";
const OUTSIDE_A_CARRY = "button, input, [role='menu']";
/* A worker row inside a block opens itself; a double-click there is not the block's. */
const OUTSIDE_A_BLOCK_OPEN = "button, input, [role='button'], [role='menu']";
const assistantSessionOf = (answer: object): string => {
	if (!("id" in answer) || typeof answer.id !== "string") throw new Error("Day returned no assistant session.");
	return answer.id;
};
const OPEN_ITS_WORKERS = "Open its workers";
/** The hop to the assistant about one thing on the page — never named like the station's own Talk to Day (DAY-09). */
const ASK_DAY = "Ask Day about this";
/** Every section of the page shares the rail's left edge: the hour gutter and its gap (DAY-09). */
const PAGE_EDGE = "ml-[60px] phone:ml-0";
/** A Goal or north line: its words on the left edge every row title stands on. */
const LINE = "border-b border-line py-[6px] pl-[38px] pr-[10px]";
/* DAY-09: a rail with nothing on it is only a place to cut into, so its hours stand closer. */
const EMPTY_HOUR_PX = 48;
const EDGE = "absolute inset-x-0 z-10 h-[6px] cursor-ns-resize";
const FIELD = "min-w-0 border-0 bg-transparent p-0 font-sans text-row-title text-ink outline-none placeholder:text-faint";

/** A field's keys: ↵ commits, esc leaves — esc stops there so nothing above it closes too. */
const keysOf = (enter: () => void, escape: () => void) => (event: ReactKeyboardEvent) => {
	if (event.key === "Enter") {
		event.preventDefault();
		enter();
	}
	if (event.key === "Escape") {
		event.preventDefault();
		event.stopPropagation();
		escape();
	}
};

const NONE = -1;
const MOVES: Readonly<Record<string, number>> = { ArrowDown: 1, ArrowUp: -1 };

/** Where ↑ or ↓ leaves the selection: down to the last match at most, up past the first back to his own words. */
const movedOf = (key: string, selected: number, count: number): number => Math.min(Math.max(selected + (MOVES[key] ?? 0), NONE), count - 1);

const isMove = (key: string): boolean => key in MOVES;

/** The selection among the matches under a field: none until ↓ moves it, cleared as he types again. */
const useSelection = (count: number) => {
	const [selected, setSelected] = useState(NONE);
	const move = (event: ReactKeyboardEvent) => {
		event.preventDefault();
		setSelected(movedOf(event.key, selected, count));
	};
	return { selected, select: setSelected, clear: () => setSelected(NONE), move };
};

/** A press on a match leaves the field its focus: a click only selects. */
const keepFieldFocus = (event: { preventDefault: () => void }) => event.preventDefault();

/** The published items that match what is typed, listed under the field ⌘K-style: what leads each (its key, or what a project was published as) and its title. */
function Matches({ matches, selected, onSelect }: { readonly matches: readonly DrawnName[]; readonly selected: number; readonly onSelect: (index: number) => void }) {
	if (matches.length === 0) return null;
	return (
		<div role="listbox" aria-label="Matches" data-matches="" className="border-t border-line py-1">
			{matches.map((match, index) => (
				<div
					key={`${match.kind}:${match.id}`}
					role="option"
					data-match=""
					aria-selected={index === selected}
					className={cx("flex h-7 cursor-default items-center gap-2 px-[10px]", index === selected ? "bg-selected" : "hover:bg-hover")}
					onMouseDown={keepFieldFocus}
					onClick={() => onSelect(index)}
				>
					<span data-match-lead="" className="shrink-0 text-note tabular-nums text-muted">{match.lead}</span>
					<span data-match-title="" className="min-w-0 truncate text-row-title text-ink">{match.title}</span>
				</div>
			))}
		</div>
	);
}

const IN_A_FIELD = "input, textarea, [contenteditable='true'], [contenteditable='']";

const isInAField = (event: KeyboardEvent): boolean => event.target instanceof Element && event.target.closest(IN_A_FIELD) !== null;

/** What the page asks before the next undo (Brian, 2026-10-01: taking back a retrospective's Take); empty when it asks nothing. */
const undoAsksOf = (draw: DayDrawLike | null): string => (draw === null || draw.undoAsks === undefined ? "" : draw.undoAsks);

/** The step a key asks for: ⌘Z undo, ⌘⇧Z redo (ctrl off a Mac); none for any other key, or in a field. */
const historyStepOf = (event: KeyboardEvent): string => {
	const isHistoryKey = event.key.toLowerCase() === "z" && (event.metaKey || event.ctrlKey) && !event.altKey;
	if (!isHistoryKey || isInAField(event) || event.defaultPrevented) return "";
	return event.shiftKey ? "redo" : "undo";
};

/** Keys heard while the page is where they land — on it, or on nothing else — each handed to `act` as the action `actionOf` reads from it. */
const usePageKeys = (page: { readonly current: HTMLElement | null }, actionOf: (event: KeyboardEvent) => string, act: (action: string) => void): void => {
	useEffect(() => {
		const key = (event: KeyboardEvent) => {
			const target = event.target as Node;
			const isOnThePage = target === document.body || page.current?.contains(target) === true;
			const action = actionOf(event);
			if (!isOnThePage || action === "") return;
			event.preventDefault();
			act(action);
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
	});
};

/** ⌘⇧W asks for Wrap up (ctrl off a Mac); nothing in a field. */
const wrapUpKeyOf = (event: KeyboardEvent): string => {
	const isWrapUpKey = event.key.toLowerCase() === "w" && (event.metaKey || event.ctrlKey) && event.shiftKey && !event.altKey;
	if (!isWrapUpKey || isInAField(event) || event.defaultPrevented) return "";
	return "wrapUp";
};

/** The act a letter asks of the row selected: P parks, L moves to Later; none with a modifier held, or in a field. */
const ROW_KEYS: Readonly<Record<string, string>> = { p: "park", l: "later" };

/** ↵ on the page opens the selected block's Workers, as a double-click on it does. */
const openKeyOf = (event: KeyboardEvent): string => {
	if (event.key !== "Enter" || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || isInAField(event) || event.defaultPrevented) return "";
	return (event.target as Element).closest(OUTSIDE_A_BLOCK_OPEN) === null ? "openWorkers" : "";
};

const rowActionOf = (event: KeyboardEvent): string => {
	if (event.metaKey || event.ctrlKey || event.altKey || isInAField(event) || event.defaultPrevented) return "";
	return ROW_KEYS[event.key.toLowerCase()] ?? "";
};

/** The act or step just done, named in the corner with the press that walks back from it; one let go stays gone until the next. */
function Corner({ corner, walk }: { readonly corner: DrawnCorner; readonly walk: (action: string) => void }) {
	const [letGo, setLetGo] = useState("");
	const timers = useTimers();
	/* The needs-you rulings: an ended land's line leaves by itself; its row stays in Needs you. */
	useEffect(() => {
		if (corner.fades !== true || corner.key === "") return;
		const timer = timers.setTimeout(() => setLetGo(corner.key), CORNER_FADES_MS);
		return () => timers.clearTimeout(timer);
	}, [corner.key, corner.fades, timers]);
	if (corner.key === "" || corner.key === letGo) return null;
	const { action, label, icon } = corner.press;
	return (
		<Suggestion key={corner.key} action={{ label, icon, onPress: () => walk(action) }} onDismiss={() => setLetGo(corner.key)}>
			<span data-corner="" title={corner.reason === "" ? undefined : corner.reason}>{corner.words}</span>
		</Suggestion>
	);
}

const pickOf = (match: DrawnName): Pick => ({ kind: match.kind, id: match.id });

type Cut = (name: string, item: { readonly item?: Pick }) => void;

/** The block being cut: its span on the rail and the one field it asks for, its name, with what matches it listed under. ↵ cuts it by the match selected, else by his words; ↵ with no name does nothing; esc or leaving the field takes it away. */
function Draft({ span, label, names, onCut, onCancel }: { readonly span: Span; readonly label: string; readonly names: readonly DrawnName[]; readonly onCut: Cut; readonly onCancel: () => void }) {
	const [name, setName] = useState("");
	const matches = matchesOf(names, name);
	const selection = useSelection(matches.length);
	const words = name.trim();
	const enter = () => {
		const picked = matches[selection.selected];
		if (picked !== undefined) onCut(words, { item: pickOf(picked) });
		else if (words !== "") onCut(words, {});
	};
	const keys = keysOf(enter, onCancel);
	return (
		<TimeBand span={span} data-draft="" className="z-20 min-h-fit border-line-strong">
			<div className="flex min-h-7 items-center gap-2 px-[10px] py-1">
				<span data-span="" className="shrink-0 text-note tabular-nums text-muted">{label}</span>
				<input
					aria-label="Name the block"
					autoFocus
					placeholder="A ticket, a project or a line of text"
					className={cx(FIELD, "flex-1 font-medium")}
					value={name}
					onInput={(event) => {
						setName((event.target as HTMLInputElement).value);
						selection.clear();
					}}
					onKeyDownCapture={(event) => {
						if (isMove(event.key)) return selection.move(event);
						keys(event);
					}}
					onBlur={onCancel}
				/>
			</div>
			<Matches matches={matches} selected={selection.selected} onSelect={selection.select} />
		</TimeBand>
	);
}

const northKeyOf = (north: DrawnNorth): string => `${north.scope.kind}:${north.scope.id}`;

/** A Goal edits by its own id; the optional repository is station, not identity. */
function GoalLine({ goal, controls }: { readonly goal: DrawnGoal; readonly controls: Controls }) {
	const [draft, setDraft] = useState<string | null>(null);
	const key = controlKey("reviseGoal", goal.id);
	const saveRevision = (text: string) => {
		const line = text.trim();
		setDraft(null);
		if (line === "" || line === goal.line) return;
		controls.run(key, "reviseGoal", { id: goal.id, line });
	};
	const isEditing = draft !== null;
	return (
		<div data-goal={goal.id} className={LINE}>
			<div className="flex min-h-7 items-center gap-[10px]">
				{isEditing ? (
					<input
						aria-label="Goal"
						autoFocus
						className={cx(FIELD, "flex-1 font-medium")}
						value={draft}
						onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
						onKeyDownCapture={keysOf(() => saveRevision(draft), () => setDraft(null))}
						onBlur={() => setDraft(null)}
					/>
				) : (
					<span data-goal-line="" className="min-w-0 truncate text-row-title font-medium text-ink" title={goal.line}>{goal.line}</span>
				)}
				{isEditing || goal.repository === undefined ? null : <span data-goal-repository="" className="shrink-0 text-note text-muted phone:hidden">{goal.repository}</span>}
				{isEditing ? null : <span data-agreed="" className="shrink-0 text-note tabular-nums text-muted phone:hidden">{goal.agreedLabel}</span>}
				<span className="ml-auto flex shrink-0 items-center">
					<IconButton name="pencil" label="Edit Goal" size={13} box={24} busy={controls.state(key).busy === true} onClick={() => setDraft(goal.line)} />
				</span>
			</div>
			<Refusal text={controls.state(key).failure} />
		</div>
	);
}

function AddGoal({ controls, repositories }: { readonly controls: Controls; readonly repositories: readonly string[] }) {
	const [isAdding, setIsAdding] = useState(false);
	const [line, setLine] = useState("");
	const [repository, setRepository] = useState("");
	const key = controlKey("createGoal", "new");
	const cancelAdding = () => {
		setIsAdding(false);
		setLine("");
		setRepository("");
	};
	const createGoal = () => {
		const written = line.trim();
		if (written === "") return;
		cancelAdding();
		controls.run(key, "createGoal", { line: written, ...(repository === "" ? {} : { repository }) });
	};
	const cancelWhenFocusLeaves = (event: ReactFocusEvent<HTMLDivElement>) => {
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) cancelAdding();
	};
	return (
		<>
			{isAdding ? (
				<div data-goal-draft="" className="flex min-h-9 items-center gap-2 pl-[38px] pr-[10px]" onBlur={cancelWhenFocusLeaves}>
					<input
						aria-label="New Goal"
						autoFocus
						placeholder="Name a Goal"
						className={cx(FIELD, "flex-1 font-medium")}
						value={line}
						onInput={(event) => setLine((event.target as HTMLInputElement).value)}
						onKeyDownCapture={keysOf(createGoal, cancelAdding)}
					/>
					{repositories.length > 0 ? (
						<select
							aria-label="Goal repository"
							className="max-w-32 rounded-press border border-line bg-paper px-2 py-1 text-note text-muted"
							value={repository}
							onChange={(event) => setRepository(event.target.value)}
						>
							<option value="">No repository</option>
							{repositories.map((name) => <option key={name} value={name}>{name}</option>)}
						</select>
					) : null}
				</div>
			) : (
				<div className="flex h-7 items-center pl-[32px]">
					<IconButton name="plus" label="Add Goal" size={13} box={24} busy={controls.state(key).busy === true} onClick={() => setIsAdding(true)} />
				</div>
			)}
			<Refusal text={controls.state(key).failure} />
		</>
	);
}

/** A scope's north: the scope in the eyebrow, the line, when it was agreed, and ✎ — the one act, which turns the line into its own field in place. ↵ agrees, esc or leaving puts the line back. */
function NorthLine({ north, controls }: { readonly north: DrawnNorth; readonly controls: Controls }) {
	const [draft, setDraft] = useState<string | null>(null);
	const key = controlKey("agreeNorth", northKeyOf(north));
	const agree = (text: string) => {
		const line = text.trim();
		setDraft(null);
		if (line === north.line) return;
		controls.run(key, "agreeNorth", { scope: north.scope, line, steer: [] });
	};
	const isEditing = draft !== null;
	const state = controls.state(key);
	return (
		<div data-north={northKeyOf(north)} className={LINE}>
			<div className="flex min-h-7 items-center gap-[10px]">
				<span data-eyebrow="" className="shrink-0 text-note text-muted">{`North · ${north.scope.name}`}</span>
				{isEditing ? (
					<input
						aria-label={`The north for ${north.scope.name}`}
						autoFocus
						className={cx(FIELD, "flex-1 font-medium")}
						value={draft}
						onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
						onKeyDownCapture={keysOf(() => agree(draft), () => setDraft(null))}
						onBlur={() => setDraft(null)}
					/>
				) : (
					<span data-north-line="" className="min-w-0 truncate text-row-title font-medium text-ink" title={north.line}>{north.line}</span>
				)}
				{isEditing ? null : <span data-agreed="" className="shrink-0 text-note tabular-nums text-muted">{north.agreedLabel}</span>}
				<span className="ml-auto flex shrink-0 items-center">
					<IconButton name="pencil" label="Edit the north" size={13} box={24} busy={state.busy === true} onClick={() => setDraft(north.line)} />
				</span>
			</div>
			<Refusal text={state.failure} />
		</div>
	);
}

const TONE_TEXT: Readonly<Record<Tone, string>> = { bad: "text-red", warn: "text-amber", ok: "text-green", none: "text-muted" };

/** A north a worker proposed: `Proposed · <scope>` in the eyebrow, the line, when it came and from which block, the ticket it suggests under it, ✓ to agree it and ⋯ — Edit turning the line into its own field in place, prefilled (↵ agrees Brian's words, esc puts the proposal back), the rest asking the daemon for this proposal. */
function ProposalLine({ proposal, controls }: { readonly proposal: DrawnProposal; readonly controls: Controls }) {
	const [draft, setDraft] = useState<string | null>(null);
	const [moreAt, setMoreAt] = useState<{ readonly x: number; readonly y: number } | null>(null);
	const key = controlKey(proposal.press.action, proposal.id);
	const run = (action: string, input: Readonly<Record<string, string>> = {}) => controls.run(controlKey(action, proposal.id), action, { id: proposal.id, ...input });
	const agreeEdited = (text: string) => {
		setDraft(null);
		run(proposal.press.action, { line: text.trim() });
	};
	const menu: MenuEntry[] = proposal.menu.map((item) => {
		const entry = { label: item.label, danger: item.danger === true, ...waitingOf(item) };
		if (item.action === "editProposal") return { ...entry, onSelect: () => setDraft(proposal.line) };
		return { ...entry, onSelect: () => run(item.action) };
	});
	const isEditing = draft !== null;
	const actions = [proposal.press.action, ...proposal.menu.map((item) => item.action)];
	return (
		<div data-proposal={proposal.id} className={LINE}>
			<div className="flex min-h-7 items-center gap-[10px]">
				<span data-eyebrow="" className="shrink-0 text-note text-muted">{`${proposal.kind === "ticket" ? "Ticket suggestion" : "Proposed"} · ${proposal.scope.name}`}</span>
				{isEditing ? (
					<input
						aria-label={`The proposed north for ${proposal.scope.name}`}
						autoFocus
						className={cx(FIELD, "flex-1 font-medium")}
						value={draft}
						onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
						onKeyDownCapture={keysOf(() => agreeEdited(draft), () => setDraft(null))}
						onBlur={() => setDraft(null)}
					/>
				) : (
					<span data-proposal-line="" className="min-w-0 truncate text-row-title font-medium text-ink" title={proposal.line}>{proposal.line}</span>
				)}
				{isEditing ? null : <span data-proposal-facts="" className="shrink-0 text-note tabular-nums text-muted">{proposal.facts}</span>}
				<span className="ml-auto flex shrink-0 items-center">
					<Press kind="quiet" size="sm" icon={proposal.press.icon} busy={controls.state(key).busy === true} disabled={proposal.press.reason !== undefined} title={proposal.press.reason} onClick={() => run(proposal.press.action)}>{proposal.press.label}</Press>
					<IconButton name="dots" label="More" size={13} box={24} tone="faint" active={moreAt !== null} onClick={(event) => setMoreAt({ x: event.clientX, y: event.clientY })} />
				</span>
			</div>
			{proposal.ticket.title === "" || proposal.kind === "ticket" ? null : (
				<div data-proposal-ticket="" className="flex min-h-6 items-center whitespace-pre text-note">
					<span className="shrink-0 text-muted">{"Ticket · "}</span>
					<span className="min-w-0 truncate text-ink">{proposal.ticket.title}</span>
					<span className={cx("shrink-0 whitespace-pre", TONE_TEXT[proposal.ticket.tone])}>{` · ${proposal.ticket.word}`}</span>
				</div>
			)}
			{actions.map((action) => <Refusal key={action} text={controls.state(controlKey(action, proposal.id)).failure} />)}
			<ContextMenu items={menu} at={moreAt} label={`More on the ${proposal.kind === "ticket" ? "ticket suggestion" : "proposed north"} for ${proposal.scope.name}`} onClose={() => setMoreAt(null)} />
		</div>
	);
}

const GOAL_TARGET_NEW = "new";
const GOAL_TARGET_EXISTING = (id: string): string => `goal:${id}`;

function GoalTicketLine({ ticket }: { readonly ticket: DrawnGoalProposal["ticket"] }) {
	if (ticket === null) return null;
	return (
		<div data-goal-proposal-ticket="" className="mt-1 flex min-h-6 items-center gap-1 whitespace-pre text-note">
			<span className="shrink-0 text-muted">Ticket ·</span>
			<span className="min-w-0 truncate text-ink">{ticket.title}</span>
			<span className={cx("shrink-0", TONE_TEXT[ticket.tone])}>{`· ${ticket.word}`}</span>
		</div>
	);
}

type PendingGoalSuggestion = Extract<DrawnGoalProposal, { status: "pending" }>;
type ApprovedGoalSuggestion = Extract<DrawnGoalProposal, { status: "approved" }>;

const approvalPayload = (proposal: PendingGoalSuggestion, goal: DrawnGoal | undefined, line: string, attachToBlock: boolean, repository: string) => ({
	id: proposal.id,
	targetKind: goal === undefined ? "new" : "existing",
	...(goal === undefined ? {} : { goalId: goal.id, expectedRevision: goal.revision }),
	attachToBlock,
	line: line.trim(),
	...(goal === undefined && repository !== "" ? { repository } : {}),
});

function PendingGoalProposalLine({ proposal, goals, repositories, controls }: { readonly proposal: PendingGoalSuggestion; readonly goals: readonly DrawnGoal[]; readonly repositories: readonly string[]; readonly controls: Controls }) {
	const [line, setLine] = useState(proposal.line);
	const [attachToBlock, setAttachToBlock] = useState("");
	const [repository, setRepository] = useState(proposal.target.kind === "new" ? proposal.target.repository ?? "" : "");
	const [targetChoice, setTargetChoice] = useState(proposal.target.kind === "existing" ? GOAL_TARGET_EXISTING(proposal.target.goalId) : GOAL_TARGET_NEW);
	const approveKey = controlKey("approveGoalProposal", proposal.id);
	const dismissKey = controlKey("dismissGoalProposal", proposal.id);
	const selectedGoal = targetChoice.startsWith("goal:") ? goals.find((goal) => GOAL_TARGET_EXISTING(goal.id) === targetChoice) : undefined;
	const isNewGoal = targetChoice === GOAL_TARGET_NEW;
	const isReady = line.trim() !== "" && attachToBlock !== "" && (isNewGoal || selectedGoal !== undefined);
	const approve = () => {
		if (!isReady) return;
		controls.run(approveKey, "approveGoalProposal", approvalPayload(proposal, selectedGoal, line, attachToBlock === "yes", repository));
	};
	const chooseTarget = (choice: string) => {
		setTargetChoice(choice);
		if (choice === GOAL_TARGET_NEW) {
			if (selectedGoal !== undefined && line === selectedGoal.line) setLine(proposal.line);
			return;
		}
		const chosen = goals.find((goal) => GOAL_TARGET_EXISTING(goal.id) === choice);
		if (chosen !== undefined && line === proposal.line) setLine(chosen.line);
	};
	const dismiss = () => controls.run(dismissKey, "dismissGoalProposal", { id: proposal.id });
	return (
		<div data-goal-proposal={proposal.id} className={cx(LINE, "py-2")}>
			<div className="flex min-h-7 flex-wrap items-center gap-2">
				<span data-eyebrow="" className="shrink-0 text-note text-muted">Worker Goal suggestion</span>
				<input aria-label={`Proposed Goal ${proposal.id}`} className={cx(FIELD, "min-w-40 flex-1 font-medium")} value={line} onInput={(event) => setLine((event.target as HTMLInputElement).value)} />
				<span data-goal-proposal-source="" className="w-full text-note text-muted">From {proposal.sourceBlock}</span>
			</div>
			<GoalTicketLine ticket={proposal.ticket} />
			<div className="mt-2 flex flex-wrap items-center gap-2">
				<label className="flex min-w-40 flex-1 flex-col gap-1 text-note text-muted">
					<span>Goal target</span>
					<select aria-label={`Goal target for ${proposal.id}`} className="min-h-9 rounded-press border border-line bg-paper px-2 text-ink" value={targetChoice} onChange={(event) => chooseTarget(event.target.value)}>
						<option value={GOAL_TARGET_NEW}>New Goal</option>
						{goals.map((goal) => <option key={goal.id} value={GOAL_TARGET_EXISTING(goal.id)}>{`Existing · ${goal.line}`}</option>)}
					</select>
				</label>
				{isNewGoal && repositories.length > 0 ? (
					<label className="flex min-w-36 flex-1 flex-col gap-1 text-note text-muted">
						<span>Repository</span>
						<select aria-label={`Goal repository for ${proposal.id}`} className="min-h-9 rounded-press border border-line bg-paper px-2 text-ink" value={repository} onChange={(event) => setRepository(event.target.value)}>
							<option value="">No repository</option>
							{repositories.map((name) => <option key={name} value={name}>{name}</option>)}
						</select>
					</label>
				) : null}
				<label className="flex min-w-44 flex-1 flex-col gap-1 text-note text-muted">
					<span>Source block · {proposal.sourceBlock}</span>
					<select aria-label={`Attach source block for ${proposal.id}`} className="min-h-9 rounded-press border border-line bg-paper px-2 text-ink" value={attachToBlock} onChange={(event) => setAttachToBlock(event.target.value)}>
						<option value="">Choose attachment</option>
						<option value="yes">Attach this block to the Goal</option>
						<option value="no">Leave this block unchanged</option>
					</select>
				</label>
				<Press kind="quiet" size="sm" icon="check" disabled={!isReady} title={!isReady ? "Choose a Goal target and whether to attach the source block." : undefined} busy={controls.state(approveKey).busy === true} onClick={approve}>Approve Goal</Press>
				<Press kind="quiet" size="sm" icon="x" busy={controls.state(dismissKey).busy === true} onClick={dismiss}>Dismiss</Press>
			</div>
			<Refusal text={controls.state(approveKey).failure} />
			<Refusal text={controls.state(dismissKey).failure} />
		</div>
	);
}

function ApprovedGoalProposalLine({ proposal, controls }: { readonly proposal: ApprovedGoalSuggestion; readonly controls: Controls }) {
	const fileKey = controlKey("fileGoalTicket", proposal.id);
	const dismissKey = controlKey("dismissGoalProposal", proposal.id);
	const filing = proposal.ticket.word === "filing…";
	return <div data-goal-proposal={proposal.id} className={cx(LINE, "py-2")}>
		<div className="flex min-h-7 flex-wrap items-center gap-2">
			<span data-eyebrow="" className="shrink-0 text-note text-muted">Goal approved</span>
			<span data-goal-proposal-line="" className="min-w-0 flex-1 truncate text-row-title font-medium text-ink" title={proposal.line}>{proposal.line}</span>
			<span data-goal-proposal-source="" className="w-full text-note text-muted">From {proposal.sourceBlock}</span>
		</div>
		<div className="mt-2 flex flex-wrap items-center gap-2 text-note">
			<span className="text-muted">{proposal.attachedToBlock ? "Source block attached" : "Source block unchanged"}</span>
			<GoalTicketLine ticket={proposal.ticket} />
			<Press kind="quiet" size="sm" icon="plus" disabled={filing} title={filing ? "The ticket is being filed." : undefined} busy={controls.state(fileKey).busy === true} onClick={() => controls.run(fileKey, "fileGoalTicket", { id: proposal.id })}>Create ticket</Press>
			<Press kind="quiet" size="sm" icon="x" disabled={filing} title={filing ? "Wait for Backlog's answer before dismissing." : undefined} busy={controls.state(dismissKey).busy === true} onClick={() => controls.run(dismissKey, "dismissGoalProposal", { id: proposal.id })}>Dismiss</Press>
		</div>
		<Refusal text={controls.state(fileKey).failure} />
		<Refusal text={controls.state(dismissKey).failure} />
	</div>;
}

function GoalProposalLine({ proposal, goals, repositories, controls }: { readonly proposal: DrawnGoalProposal; readonly goals: readonly DrawnGoal[]; readonly repositories: readonly string[]; readonly controls: Controls }) {
	return proposal.status === "pending"
		? <PendingGoalProposalLine proposal={proposal} goals={goals} repositories={repositories} controls={controls} />
		: <ApprovedGoalProposalLine proposal={proposal} controls={controls} />;
}

/** The north being written; `isPicked` once its name and id were taken from a published project. */
type Adding = { readonly kind: ScopeKind; readonly name: string; readonly id: string; readonly line: string; readonly isPicked: boolean };
type Written = { readonly scope: Scope; readonly line: string };

const EMPTY_NORTH: Adding = { kind: "project", name: "", id: "", line: "", isPicked: false };
const isProject = (name: DrawnName): boolean => name.kind === "project";
const KIND_OPTIONS = SCOPE_KINDS.map((kind) => ({ value: kind, label: kind }));

/** The first north for a scope, drawn as an empty north line in place: the scope's kind, its name and id, then the line. A project's name lists the published projects that match under it; ↑↓ ↵ takes one's name and id. ↵ agrees the north when all three are written; esc or leaving the line abandons it. */
function NorthDraft({ names, onAgree, onAbandon }: { readonly names: readonly DrawnName[]; readonly onAgree: (written: Written) => void; readonly onAbandon: () => void }) {
	const [adding, setAdding] = useState<Adding>(EMPTY_NORTH);
	const written: Written = { scope: { kind: adding.kind, id: adding.id.trim(), name: adding.name.trim() }, line: adding.line.trim() };
	const isWritten = written.scope.name !== "" && written.scope.id !== "" && written.line !== "";
	const isNamingAProject = adding.kind === "project" && !adding.isPicked;
	const matches = isNamingAProject ? matchesOf(names.filter(isProject), adding.name) : [];
	const selection = useSelection(matches.length);
	const field = (key: "name" | "id" | "line") => ({
		value: adding[key],
		onInput: (event: { readonly target: EventTarget }) => {
			setAdding({ ...adding, [key]: (event.target as HTMLInputElement).value, isPicked: key === "line" && adding.isPicked });
			selection.clear();
		},
	});
	const take = (project: DrawnName) => {
		setAdding({ ...adding, name: project.title, id: project.id, isPicked: true });
		selection.clear();
	};
	const keys = keysOf(() => {
		const picked = matches[selection.selected];
		if (picked !== undefined) take(picked);
		else if (isWritten) onAgree(written);
	}, onAbandon);
	return (
		<div
			data-north-draft=""
			className={LINE}
			onKeyDownCapture={(event) => {
				if (isMove(event.key) && matches.length > 0) return selection.move(event);
				keys(event);
			}}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onAbandon();
			}}
		>
			<div className="flex min-h-7 flex-wrap items-center gap-[10px]">
				<span data-eyebrow="" className="shrink-0 text-note text-muted">North</span>
				<Segmented label="The scope's kind" value={adding.kind} options={KIND_OPTIONS} onChange={(kind) => {
					setAdding({ ...adding, kind });
					selection.clear();
				}} />
				<input aria-label="The scope's name" autoFocus placeholder="Its name" className={cx(FIELD, "w-40 font-medium")} {...field("name")} />
				<input aria-label="The scope's id" placeholder="its id" className={cx(FIELD, "w-40 font-mono text-fact")} {...field("id")} />
			</div>
			<Matches matches={matches} selected={selection.selected} onSelect={selection.select} />
			<div className="flex min-h-7 items-center">
				<input aria-label="The north" placeholder="What the day is for, in one line" className={cx(FIELD, "flex-1 font-medium")} {...field("line")} />
			</div>
		</div>
	);
}

/** The foot of the norths: + while nothing is being added, the empty north line while it is, and what the daemon refused. */
function AddNorth({ names, controls }: { readonly names: readonly DrawnName[]; readonly controls: Controls }) {
	const [isAdding, setIsAdding] = useState(false);
	const key = controlKey("agreeNorth", "new");
	const state = controls.state(key);
	const agree = (written: Written) => {
		setIsAdding(false);
		controls.run(key, "agreeNorth", { ...written, steer: [] });
	};
	return (
		<>
			{isAdding ? (
				<NorthDraft names={names} onAgree={agree} onAbandon={() => setIsAdding(false)} />
			) : (
				<div className="flex h-7 items-center pl-[32px]">
					<IconButton name="plus" label="Add a north" size={13} box={24} busy={state.busy === true} onClick={() => setIsAdding(true)} />
				</div>
			)}
			<Refusal text={state.failure} />
		</>
	);
}

/** The lead press: a bare glyph styled like ⋯, the word in its tooltip; one that waits on its story is disabled, the reason in its place. */
const leadOf = (id: string, press: DrawnPress | null, controls: Controls): ReactNode | undefined => {
	if (press === null) return undefined;
	const key = controlKey(press.action, id);
	const waiting = press.reason === undefined ? {} : { disabled: true, reason: press.reason };
	return <IconButton name={press.icon} label={press.label} size={13} box={24} busy={controls.state(key).busy === true} {...waiting} onClick={() => controls.run(key, press.action, press.action === "back" ? {} : { id })} />;
};

/** A ⋯ entry as the kit draws it: disabled with its reason while its story is not built. */
const waitingOf = (item: DrawnMenuItem): { readonly disabled?: boolean; readonly title?: string } => (item.reason === undefined ? {} : { disabled: true, title: item.reason });

const NO_SETTINGS = "This Tend lists no settings for Day.";

type Dispatch = (action: string, input: object) => Promise<object>;
type CalendarConnection = NonNullable<ComponentProps<typeof CalendarPicker>["connection"]>;

const calendarChoicesOf = (answer: object): CalendarChoice[] => {
	if (!("calendars" in answer) || !Array.isArray(answer.calendars) || answer.calendars.some((choice) => typeof choice !== "object" || choice === null || typeof choice.id !== "string" || typeof choice.label !== "string")) throw new Error("Day returned no calendar choices.");
	return answer.calendars as CalendarChoice[];
};

/** Day's calendars, in its settings (DAY-09): what its connection reads, listed as the sheet opens; a box shows its tick at once and takes effect as Day saves it, put back with the reason when Day refuses. */
function DayCalendars({ selected, connection, dispatch }: { readonly selected: readonly string[]; readonly connection: CalendarConnection | undefined; readonly dispatch: Dispatch }) {
	const [choices, setChoices] = useState<CalendarChoice[]>([]);
	const [asked, setAsked] = useState<readonly string[] | null>(null);
	const [isLoading, setIsLoading] = useState(false);
	const [error, setError] = useState("");
	const load = () => {
		setIsLoading(true);
		setError("");
		dispatch("listCalendars", {}).then(calendarChoicesOf).then(setChoices, (failure: unknown) => setError(messageOf(failure))).finally(() => setIsLoading(false));
	};
	useEffect(load, []);
	const shown = asked ?? selected;
	const toggle = (id: string, isOn: boolean) => {
		const next = isOn ? [...new Set([...shown, id])] : shown.filter((each) => each !== id);
		setAsked(next);
		setError("");
		dispatch("selectCalendars", { calendarIds: next }).then(() => setAsked(null), (failure: unknown) => {
			setAsked(null);
			setError(messageOf(failure));
		});
	};
	return <CalendarPicker selected={shown} choices={choices} busy={isLoading} error={error} onToggle={toggle} onRefresh={load} {...(connection === undefined ? {} : { connection })} />;
}

/** Day's own settings, the sheet every station draws, in place under the header, then its calendars, what its assistant may do and the meetings it reads by itself: Save hands the values to the stage and puts the sheet away; what the stage refused stands on it. Opened onto a section, it brings that section into view. */
function DaySettings({ settings, reach, meetings, calendars, focus, dispatch, onClose }: { readonly settings: NonNullable<RegionStage["settings"]>; readonly reach: DrawnReach | undefined; readonly meetings: DrawnMeetings | undefined; readonly calendars: { readonly selected: readonly string[]; readonly connection: CalendarConnection | undefined }; readonly focus: string; readonly dispatch: Dispatch; readonly onClose: () => void }) {
	const [isSaving, setIsSaving] = useState(false);
	const [refusal, setRefusal] = useState("");
	const sheet = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (focus === DAY_OPENS.calendars) sheet.current?.querySelector("[data-calendar-picker]")?.scrollIntoView({ block: "start" });
	}, [focus]);
	/* The phone draws the settings form as a sheet over everything: there it opens from its own press and puts itself away onto the sections, never the whole page. */
	const isPhone = useScreen().kind === "phone";
	const [isFormOpen, setIsFormOpen] = useState(!isPhone);
	const formDone = isPhone ? () => setIsFormOpen(false) : onClose;
	const save = (values: Readonly<Record<string, unknown>>) => {
		setIsSaving(true);
		settings.configure(values).then(() => {
			setIsSaving(false);
			formDone();
		}, (error: unknown) => {
			setIsSaving(false);
			setRefusal(messageOf(error));
		});
	};
	return (
		<div ref={sheet} data-day-settings="" className="px-2 pb-2">
			{isPhone ? (
				<div className="flex items-center gap-2 pt-2">
					<Press kind="quiet" size="touch" icon="pencil" onClick={() => setIsFormOpen(true)}>Edit settings</Press>
					<span className="flex-1" />
					<Press kind="quiet" size="touch" icon="x" onClick={onClose}>Close</Press>
				</div>
			) : null}
			{isFormOpen ? <StationSettings title="Day" schema={settings.schema} values={settings.values} file={settings.file} machines={settings.machines} saving={isSaving} {...(refusal === "" ? {} : { refusal })} onSave={save} onCancel={formDone} /> : null}
			<DayCalendars selected={calendars.selected} connection={calendars.connection} dispatch={dispatch} />
			{reach === undefined ? null : <AssistantReachPicker reach={reach} dispatch={dispatch} />}
			{meetings === undefined ? null : <AutomaticMeetings meetings={meetings} dispatch={dispatch} />}
		</div>
	);
}

const AFK_ACTION: Readonly<Record<DayDrawLike["afk"], string>> = { on: "afk", off: "back" };
const NIGHT_ACTION: Readonly<Record<DrawnNight["mode"], string>> = { night: "night", day: "day" };

/** A band's ⋯ as the kit draws it — the Wrap up band's, the AFK band's: an entry waiting on its story disabled with the reason, Settings (and Change the time) opening the settings sheet when the stage carries it, every other entry asking the daemon with nothing more. */
const stationMenuOf = (menu: readonly DrawnMenuItem[], hasSettings: boolean, openSettings: () => void, run: (action: string) => void): MenuEntry[] =>
	menu.map((item) => {
		if (item.reason !== undefined) return { label: item.label, ...waitingOf(item) };
		if (item.action !== "settings") return { label: item.label, onSelect: () => run(item.action) };
		if (!hasSettings) return { label: item.label, disabled: true, title: NO_SETTINGS };
		return { label: item.label, onSelect: openSettings };
	});

const spanCell = (label: string): ReactNode => (label === "" ? undefined : <span data-span="" className="text-note tabular-nums text-muted">{label}</span>);

type More = (id: string, menu: readonly DrawnMenuItem[]) => RowProps["onMore"];

const childOf = (child: DrawnChild, more: More): RowProps => ({ name: child.title, state: child.state, word: child.word, age: child.age, chips: [child.id], ...(child.menu === undefined ? {} : { atRest: "more", onMore: more(child.id, child.menu) }) });

const isWritten = (word: string): boolean => word !== "";

/** A block on one line: its title, then its word and its state where the second line would have said them. */
const oneLineOf = (props: RowProps, row: DrawnBlock): RowProps => ({ ...props, word: [row.word, row.headline].filter(isWritten).join(" · "), hand: undefined });

/* A block's children stand under it as rows one level deep — always open, no fold: the design draws every ticket and every worker. */
const rowOf = (row: DrawnBlock | DrawnWorker | DrawnLater, controls: Controls, more: More, owner = ""): RowProps => ({
	name: row.title,
	state: row.state,
	word: row.word,
	age: row.age,
	chips: [...(owner === "" ? [] : [owner]), ...row.chips],
	hand: row.headline,
	trailing: spanCell(row.spanLabel),
	lead: leadOf(row.id, row.press, controls),
	...(row.menu.length === 0 ? {} : { atRest: "more", onMore: more(row.id, row.menu) }),
});

const workerCount = (rows: readonly DrawnWorker[]): number => rows.reduce((count, row) => count + (row.children.length === 0 ? 1 : workerCount(row.children)), 0);

function Block({ block, workers = [], controls, more, openWorker, depth = 0, isOneLine = false, isSelected = false }: { readonly block: DrawnBlock; readonly workers?: readonly DrawnWorker[]; readonly controls: Controls; readonly more: More; readonly openWorker: (worker: DrawnWorker) => void; readonly depth?: number; readonly isOneLine?: boolean; readonly isSelected?: boolean }) {
	const phone = useScreen().kind === "phone";
	const count = workerCount(workers);
	const row = { ...rowOf(block, controls, more, count === 0 ? "Mine" : `Workers ${count}`), selected: isSelected };
	if (isOneLine) return <Row {...(phone ? { ...row, hand: undefined } : oneLineOf(row, block))} depth={depth} />;
	return (
		<>
			<Row {...row} depth={depth} />
			{block.children.map((child) => <Row key={child.id} {...childOf(child, more)} depth={depth + 1} />)}
			{workers.map((worker) => <Worker key={worker.id} worker={worker} controls={controls} more={more} openWorker={openWorker} depth={depth + 1} />)}
		</>
	);
}

type PickUp = (block: DrawnBlock) => (event: ReactPointerEvent<HTMLElement>) => void;
/** A click that selects the row it lands on — never one on a press inside it. */
type Select = (id: string) => (event: { readonly target: EventTarget }) => void;
/** A double-click on a block that opens its Workers (Q11) — never one on a press or a Worker row inside it. */
type OpenWorkers = Select;

/** While a pointer is held, the window's moves go to `move` and its release, or its loss, to `up`. */
const usePointerHeld = (isHeld: boolean, move: (event: PointerEvent) => void, up: () => void): void => {
	useEffect(() => {
		if (!isHeld) return;
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
		return () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
		};
	});
};

const EDGE_SIDE = { start: "top-0", end: "bottom-0" } as const;

/** A carryable edge, drawn only where the rail shows it. */
function Edge({ edge, span, rail }: { readonly edge: "start" | "end"; readonly span: Span; readonly rail: DayDrawLike["day"]["rail"] }) {
	return isOnRail(span[edge], rail) ? <div data-edge={edge} className={cx(EDGE, EDGE_SIDE[edge])} /> : null;
}

/** The tooltip a block wears while a double-click on it opens something. */
const opensTitleOf = (workers: readonly DrawnWorker[]): string | undefined => (workers.some((worker) => worker.sessionId !== undefined) ? OPEN_ITS_WORKERS : undefined);

const isOneLineOf = (span: Span, rail: DayDrawLike["day"]["rail"], hourPx: number): boolean => railSpanOf(span, rail, hourPx).height < TWO_LINES_PX;

/** A block alone on the rail, an edge to carry wherever the rail shows one; one too short for two lines stands on one, at its true height. */
function BlockBand({ block, workers, rail, hourPx, isCarried, isSelected, controls, more, openWorker, pickUp, select, openWorkers }: { readonly block: DrawnBlock; readonly workers: readonly DrawnWorker[]; readonly rail: DayDrawLike["day"]["rail"]; readonly hourPx: number; readonly isCarried: boolean; readonly isSelected: boolean; readonly controls: Controls; readonly more: More; readonly openWorker: (worker: DrawnWorker) => void; readonly pickUp: PickUp; readonly select: Select; readonly openWorkers: OpenWorkers }) {
	const isOneLine = workers.length === 0 && isOneLineOf(block.span, rail, hourPx);
	return (
		<TimeBand span={block.span} data-block={block.id} data-planned-band="" data-span-hours={(block.span.end - block.span.start) / 3_600_000} data-owner={workers.length === 0 ? "mine" : "workers"} className={cx(isOneLine ? "flex items-center bg-paper-deep" : "min-h-fit", workers.length === 0 && "bg-paper-deep", isCarried && "opacity-50")} title={opensTitleOf(workers)} onPointerDown={pickUp(block)} onClick={select(block.id)} onDoubleClick={openWorkers(block.id)}>
			<Edge edge="start" span={block.span} rail={rail} />
			<div data-band-content="" className="min-w-0 flex-1">
				<Block block={block} workers={workers} controls={controls} more={more} openWorker={openWorker} isOneLine={isOneLine} isSelected={isSelected} />
			</div>
			<Edge edge="end" span={block.span} rail={rail} />
		</TimeBand>
	);
}

function WorkerBand({ worker, span, controls, more, openWorker }: { readonly worker: DrawnWorker; readonly span: Span; readonly controls: Controls; readonly more: More; readonly openWorker: (worker: DrawnWorker) => void }) {
	return <TimeBand span={span} data-planned-band="" data-span-hours={(span.end - span.start) / 3_600_000} data-planned-worker={worker.id} className="min-h-fit"><div data-band-content=""><Worker worker={worker} controls={controls} more={more} openWorker={openWorker} owner={`Workers ${workerCount([worker])}`} /></div></TimeBand>;
}

function MeetingRow({ meeting, controls, afkOn, depth = 0 }: { readonly meeting: MeetingBand; readonly controls: Controls; readonly afkOn: boolean; readonly depth?: number }) {
	const canSkip = meeting.when === "upcoming" && !meeting.skipped;
	const takeOver = meeting.when !== "past" && !afkOn && !meeting.skipped;
	const word = meeting.skipped ? "skipped" : meeting.when === "happening" ? "meeting now" : meeting.when;
	return <div data-meeting={meeting.key} className="relative">
		<Row name={meeting.title} state={meeting.when === "happening" ? "working" : "resting"} word={word} age="" depth={depth} hand={meeting.calendarStale ? meeting.calendarAgeMinutes === null ? "Calendar not synced" : `Calendar ${meeting.calendarAgeMinutes}m old` : undefined} trailing={spanCell(meeting.spanLabel)} />
		{takeOver || canSkip ? <div className="flex gap-2 pb-1 pl-3">
			{takeOver ? <Press kind="quiet" size="sm" onClick={() => controls.run(controlKey("takeOverMeeting", meeting.key), "takeOverMeeting", { key: meeting.key })}>Take over</Press> : null}
			{canSkip ? <Press kind="quiet" size="sm" onClick={() => controls.run(controlKey("skipMeeting", meeting.key), "skipMeeting", { key: meeting.key })}>Skip meeting</Press> : null}
		</div> : null}
		<Refusal text={controls.state(controlKey("skipMeeting", meeting.key)).failure} />
	</div>;
}

function MeetingBand({ meeting, controls, afkOn }: { readonly meeting: MeetingBand; readonly controls: Controls; readonly afkOn: boolean }) {
	return <TimeBand span={meeting.span} data-planned-band="" data-meeting={meeting.key} className="min-h-fit border-accent bg-accent-wash"><div data-band-content=""><MeetingRow meeting={meeting} controls={controls} afkOn={afkOn} /></div></TimeBand>;
}

function AllDayShelf({ allDay }: { readonly allDay: CalendarScreen["allDay"] }) {
	const [open, setOpen] = useState(false);
	if (allDay.length === 0) return null;
	return <div data-all-day="" className={cx(BOX, "mb-2 ml-[60px] phone:ml-0")}>
		<button type="button" aria-expanded={open} className="rounded-press px-3 py-2 text-note text-ink hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent" onClick={() => setOpen(!open)}>All day · {allDay.length}</button>
		{open ? <div className="max-h-48 overflow-y-auto border-t border-line px-3 pb-2 text-note text-ink">
			{allDay.map((event) => <div key={event.key} className="truncate py-1" title={event.title}>{event.title}</div>)}
		</div> : null}
	</div>;
}

/** The wait before AFK starts, on the view's clock: begun as long ago as the draw says has passed, read once per draw. */
function AfkTimeLeft({ prompt }: { readonly prompt: Extract<MeetingPromptDraw, { mode: "countdown" }> }) {
	const timers = useTimers();
	const stand: Stand = useMemo(() => ({ startedAt: timers.now() - (prompt.ms - prompt.leftMs), ms: prompt.ms }), [prompt.key, prompt.ms, prompt.leftMs, timers]);
	return <TimeLeft stand={stand} isPaused={false} label="Starting AFK" />;
}

function MeetingPrompt({ prompt, controls }: { readonly prompt: MeetingPromptDraw; readonly controls: Controls }) {
	const words = prompt.mode === "manual" ? "Day was away when this meeting began. Start AFK?" : "Starting AFK";
	return <div data-meeting-prompt={prompt.key} className={cx(BOX, PAGE_EDGE, "relative mb-2 border-warning px-3 py-2")}>
		<Row name={prompt.title} state="needs" word="Meeting started" age="" hand={words} />
		{prompt.calendarStale ? <div className="pl-3 text-note text-warning-text">Calendar is over 30 minutes old</div> : null}
		<div className="flex gap-2 pl-3">
			<Press kind="quiet" size="sm" onClick={() => controls.run("takeOverMeeting", "takeOverMeeting", {})}>Take over now</Press>
			<Press kind="quiet" size="sm" onClick={() => controls.run("notNowMeeting", "notNowMeeting", {})}>Not now</Press>
		</div>
		<Refusal text={controls.state("takeOverMeeting").failure || controls.state("notNowMeeting").failure} />
		{prompt.mode === "countdown" ? <AfkTimeLeft prompt={prompt} /> : null}
	</div>;
}

/** A block the assistant proposed, on the rail where it would go (DAY-09): dashed until taken, Take its labelled press, Drop and Ask Day about this in its ⋯. */
function ProposedBand({ proposal, span, controls, askDay }: { readonly proposal: DrawnDayProposal; readonly span: Span; readonly controls: Controls; readonly askDay: (compose: string) => void }) {
	const isPhone = useScreen().kind === "phone";
	const [moreAt, setMoreAt] = useState<{ readonly x: number; readonly y: number } | null>(null);
	const key = controlKey(proposal.press.action, proposal.id);
	const menu: MenuEntry[] = [
		...proposal.menu.map((item) => ({ label: item.label, danger: item.danger === true, ...waitingOf(item), onSelect: () => controls.run(controlKey(item.action, proposal.id), item.action, { id: proposal.id }) })),
		{ label: ASK_DAY, onSelect: () => askDay(`About your proposal "${proposal.title}" (${proposal.spanLabel}): `) },
	];
	const waiting = proposal.press.reason === undefined ? {} : { disabled: true, title: proposal.press.reason };
	const take = <Press kind="quiet" size="sm" icon={proposal.press.icon} busy={controls.state(key).busy === true} {...waiting} onClick={() => controls.run(key, proposal.press.action, { id: proposal.id })}>{proposal.press.label}</Press>;
	return (
		<TimeBand span={span} data-planned-band="" data-span-hours={(span.end - span.start) / 3_600_000} data-proposed={proposal.id} className="min-h-fit border-dashed border-line-strong bg-transparent shadow-none">
			<div data-band-content="">
				<Row name={proposal.title} state="resting" word={proposal.word === "" ? "Proposed" : `${proposal.word} proposed`} age="" hand={proposal.headline} trailing={spanCell(proposal.spanLabel)} {...(isPhone ? {} : { lead: take })} atRest="more" menuOpen={moreAt !== null} onMore={(event) => setMoreAt({ x: event.clientX, y: event.clientY })} />
				{isPhone ? <div className="flex justify-end px-3 pb-2">{take}</div> : null}
				{[proposal.press.action, ...proposal.menu.map((item) => item.action)].map((action) => <Refusal key={action} text={controls.state(controlKey(action, proposal.id)).failure} />)}
			</div>
			<ContextMenu items={menu} at={moreAt} label={`More on ${proposal.title}`} onClose={() => setMoreAt(null)} />
		</TimeBand>
	);
}

/** The assistant's proposed blocks the rail holds: placed, and not yet over. */
const railProposalsOf = (proposals: readonly DrawnDayProposal[], now: number): (DrawnDayProposal & { readonly span: Span })[] =>
	proposals.filter((proposal): proposal is DrawnDayProposal & { readonly span: Span } => proposal.span !== null && proposal.span.end > now);

/** Needs you without the proposed blocks the rail holds: each decision stands in one place (DAY-09). */
const withoutRailProposals = (needs: DrawnNeedsYou, ids: ReadonlySet<string>): DrawnNeedsYou => {
	const isOnRail = (row: DrawnNeedsYou["groups"][number]["rows"][number]): boolean => row.id === `proposal:${row.target}` && ids.has(row.target);
	const groups = needs.groups.map((group) => ({ ...group, rows: group.rows.filter((row) => !isOnRail(row)) })).filter((group) => group.rows.length > 0);
	const rows = groups.flatMap((group) => group.rows);
	return { total: rows.length, newCount: rows.filter((row) => row.isNew).length, groups };
};

/** Overlapping personal and Worker blocks share one band on the one clock. */
function GroupBand({ group, label, rail, carried, selected, controls, more, openWorker, pickUp, select, openWorkers, afkOn }: { readonly group: PlannedGroup; readonly label: string; readonly rail: DayDrawLike["day"]["rail"]; readonly carried: string; readonly selected: string; readonly controls: Controls; readonly more: More; readonly openWorker: (worker: DrawnWorker) => void; readonly pickUp: PickUp; readonly select: Select; readonly openWorkers: OpenWorkers; readonly afkOn: boolean }) {
	return (
		<TimeBand span={group.span} data-planned-band="" data-span-hours={(group.span.end - group.span.start) / 3_600_000} data-group={group.id} className="min-h-fit">
			<div data-band-content="">
			<Row name={group.title} state={group.state} word="" age="" trailing={spanCell(label)} />
			{group.entries.map((entry: PlannedEntry) => entry.kind === "block" ? (
				<div key={entry.id} data-member={entry.id} data-block={entry.id} data-owner={entry.workers.length === 0 ? "mine" : "workers"} className={cx("relative", entry.workers.length === 0 && "bg-paper-deep", carried === entry.id && "opacity-50")} title={opensTitleOf(entry.workers)} onPointerDown={pickUp(entry.block)} onClick={select(entry.id)} onDoubleClick={openWorkers(entry.id)}>
					<Edge edge="start" span={entry.span} rail={rail} />
					<Block block={entry.block} workers={entry.workers} controls={controls} more={more} openWorker={openWorker} depth={1} isSelected={selected === entry.id} />
					<Edge edge="end" span={entry.span} rail={rail} />
				</div>
			) : entry.kind === "worker" ? (
				<div key={entry.id} data-planned-worker={entry.id} data-owner="workers" className="relative">
					<Worker worker={entry.worker} controls={controls} more={more} openWorker={openWorker} depth={1} owner={`Workers ${workerCount([entry.worker])}`} />
				</div>
			) : (
				<MeetingRow key={entry.id} meeting={entry.meeting} controls={controls} afkOn={afkOn} depth={1} />
			))}
			</div>
		</TimeBand>
	);
}

const WRAP_UP_BAND = "border-transparent bg-paper-deep shadow-none";

/** A headline standing as a row's name: its first letter capitalised. */
const sentenceOf = (headline: string): string => headline.charAt(0).toUpperCase() + headline.slice(1);

/** A band's worded pill: its one-off, waiting with the reason when its story has not landed. */
function BandPill({ press, controls, touch = false }: { readonly press: DrawnPress; readonly controls: Controls; readonly touch?: boolean }) {
	const waiting = press.reason === undefined ? {} : { disabled: true, title: press.reason };
	return (
		<Press kind="quiet" size={touch ? "touch" : "sm"} className={touch ? "min-h-11" : undefined} icon={press.icon} busy={controls.state(press.action).busy === true} {...waiting} onClick={() => controls.run(press.action, press.action, {})}>
			{press.label}
		</Press>
	);
}

/** The Wrap up band across both lanes, as the meeting band stands: what it will do as its name, the time, the worded pill with the sunset — a band's one-off, its name said once (DAY-09) — and ⋯. On the rail at its hour when the hour fits there; under the rail otherwise, covering no block. */
function WrapUpBand({ band, goodNight, controls, onMore }: { readonly band: DrawnWrapUp; readonly goodNight: DrawnPress; readonly controls: Controls; readonly onMore: RowProps["onMore"] }) {
	const phone = useScreen().kind === "phone";
	if (phone) {
		const compact = <div className="flex min-w-0 items-center gap-1 px-2 py-1">
			<div className="min-w-0 flex-1 truncate text-note text-ink" title={band.headline}>{sentenceOf(band.headline)}</div>
			<BandPill press={band.press} controls={controls} />
			<BandPill press={goodNight} controls={controls} />
			<IconButton name="dots" label="More on Wrap up" size={13} box={28} tone="faint" onClick={onMore} />
		</div>;
		return band.isOnRail
			? <TimeBand span={band.span} data-wrap-up="" className={cx("z-10 min-h-fit", WRAP_UP_BAND)} style={{ maxHeight: 64 }}>{compact}</TimeBand>
			: <div data-wrap-up="" className={cx("mt-2 ml-[60px] overflow-hidden rounded-card border phone:ml-0", WRAP_UP_BAND)}>{compact}</div>;
	}
	const row = <Row name={sentenceOf(band.headline)} state={band.state} word="" age="" trailing={spanCell(band.timeLabel)} lead={<span className="inline-flex items-center gap-1"><BandPill press={band.press} controls={controls} /><BandPill press={goodNight} controls={controls} /></span>} atRest="more" onMore={onMore} />;
	if (band.isOnRail) return <TimeBand span={band.span} data-wrap-up="" className={cx("z-10 min-h-fit", WRAP_UP_BAND)} style={{ maxHeight: 64 }}>{row}</TimeBand>;
	return <div data-wrap-up="" className={cx(PAGE_EDGE, "mt-2 overflow-hidden rounded-card border", WRAP_UP_BAND)}>{row}</div>;
}

/** The band while AFK is on, above the lanes: since when, what it means, Back as its worded pill — a band's one-off — and ⋯ holding what later stories fill. */
function DoubledBand({ band, controls, onMore }: { readonly band: DrawnDoubled; readonly controls: Controls; readonly onMore: RowProps["onMore"] }) {
	const phone = useScreen().kind === "phone";
	return (
		<div data-doubled="" className={cx(PAGE_EDGE, "mb-2 overflow-hidden rounded-card border", WRAP_UP_BAND)}>
			{phone ? <div className="flex min-h-11 items-center gap-2 px-3 py-1">
				<span className="min-w-0 flex-1 truncate text-row-title font-medium text-ink" title={band.headline}>{band.title}</span>
				<BandPill press={band.press} controls={controls} touch />
				<IconButton name="dots" label="More on AFK" size={13} box={28} onClick={onMore} />
			</div> : <Row name={band.title} state="working" word="" age="" hand={band.headline} trailing={spanCell(band.fromLabel)} lead={<BandPill press={band.press} controls={controls} />} atRest="more" onMore={onMore} />}
		</div>
	);
}

/** The acts a row's presses dispatch, whose refusals stand under it. */
const actionsOf = (row: DrawnBlock | DrawnLater): string[] => [...(row.press === null ? [] : [row.press.action]), ...row.menu.filter((item) => item.href === undefined).map((item) => item.action)];

/** What the daemon refused of a row's presses, said in place. */
function RowRefusals({ row, controls }: { readonly row: DrawnBlock | DrawnLater; readonly controls: Controls }) {
	return (
		<>
			{actionsOf(row).map((action) => <Refusal key={action} text={controls.state(controlKey(action, row.id)).failure} />)}
		</>
	);
}

/** Later: a plate under the rail that folds, a row per thing on the radar, each selected by a click. Its fold is the page's, so a line of Log can open it onto the row it names. */
function LaterPlate({ rows, selected, isOpen, onToggle, controls, more, select }: { readonly rows: readonly DrawnLater[]; readonly selected: string; readonly isOpen: boolean; readonly onToggle: () => void; readonly controls: Controls; readonly more: More; readonly select: Select }) {
	if (rows.length === 0) return null;
	return (
		<div data-later="" className="mt-3">
			<Plate label="Later" count={rows.length} open={isOpen} onToggle={onToggle} />
			{isOpen
				? rows.map((row) => (
						<div key={row.id} data-later-row={row.id} onClick={select(row.id)}>
							<Row {...rowOf(row, controls, more)} selected={selected === row.id} />
						</div>
					))
				: null}
			<div data-later-refusals="" className="pl-3 empty:hidden">
				{rows.map((row) => <RowRefusals key={row.id} row={row} controls={controls} />)}
			</div>
		</div>
	);
}

/** A press to another planning day of Log: a bare glyph, the day in its tooltip, disabled saying why where there is none. */
function DayStep({ step, icon, onDay, busy }: { readonly step: DrawnLogStep; readonly icon: "chevron_l" | "chevron_r"; readonly onDay: (day: string) => void; readonly busy: boolean }) {
	const waiting = step.reason === undefined ? {} : { disabled: true, reason: step.reason };
	return <IconButton name={icon} label={step.label} size={13} box={24} busy={busy} {...waiting} onClick={() => onDay(step.day)} />;
}

const LOG_LINE = "grid h-[26px] touch:min-h-11 items-center gap-[10px] rounded-press pl-[10px] text-note";

/** A Log line with one available reference opens it directly. A future line
 * with several actions can keep a menu. */
function LogLine({ line, isSelected, more, select, open }: { readonly line: DrawnLogLine; readonly isSelected: boolean; readonly more: More; readonly select: Select; readonly open: (line: DrawnLogLine) => void }) {
	const [readingOpen, setReadingOpen] = useState(false);
	const hasDetail = line.reading !== undefined || line.checkerReason !== undefined;
	const only = line.menu.length === 1 ? line.menu[0] : undefined;
	const canOpen = only?.reason === undefined && (only?.opens !== undefined || only?.href !== undefined);
	const activate = () => canOpen ? open(line) : undefined;
	return (
		<>
			<div data-log-line={line.key} data-selected={isSelected ? "" : undefined} className={cx(LOG_LINE, canOpen ? "cursor-pointer hover:bg-hover" : "cursor-default", isSelected && "bg-selected")} style={{ gridTemplateColumns: "46px minmax(0, 1fr) auto" }} {...(canOpen ? { role: "button", tabIndex: 0, "aria-label": `Open ${line.what}` } : only?.reason === undefined ? {} : { "aria-disabled": true, title: only.reason })} onClick={canOpen ? activate : select(`log:${line.key}`)} onKeyDown={(event) => { if (canOpen && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); activate(); } }}>
				<span data-time="" className="text-note tabular-nums text-muted">{line.timeLabel}</span>
				<span data-what="" className="min-w-0 truncate text-muted" title={line.what}>{line.what}</span>
				<div className="flex items-center gap-1">
					{!hasDetail ? null : <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}><Press kind="quiet" size="sm" onClick={() => setReadingOpen(!readingOpen)}>{line.checkerReason === undefined ? readingOpen ? "Hide reading" : "Show reading" : readingOpen ? "Hide details" : "Show details"}</Press></span>}
					{line.menu.length > 1 ? <IconButton name="dots" label="More" size={13} box={24} tone="faint" onClick={more(line.key, line.menu)} /> : null}
				</div>
			</div>
			{readingOpen && hasDetail ? <div data-log-reading={line.key} className="ml-[66px] rounded-press bg-paper-deep px-3 py-2 text-note text-muted phone:ml-0">
				{line.reading === undefined ? null : <><span className="font-semibold text-ink">Double's reading</span><p className="whitespace-pre-wrap">{line.reading}</p></>}
				{line.checkerReason === undefined ? null : <><span className="font-semibold text-ink">Checker's reason</span><p className="whitespace-pre-wrap">{line.checkerReason}</p></>}
			</div> : null}
		</>
	);
}

/** Log, the record: a plate beside Later with today's count, folded until its chevron — the Open glyph — expands it in place into one list, the filters across its top and the day it shows between the presses to the days either side. */
function LogPlate({ log, selected, more, select, open, onDay, busy, failure, openRequest }: { readonly log: DrawnLog; readonly selected: string; readonly more: More; readonly select: Select; readonly open: (line: DrawnLogLine) => void; readonly onDay: (day: string) => void; readonly busy: boolean; readonly failure: string; readonly openRequest: number }) {
	const [isOpen, setIsOpen] = useState(false);
	useEffect(() => { if (openRequest > 0) setIsOpen(true); }, [openRequest]);
	const [filter, setFilter] = useState<LogFilter>("all");
	const filters = log.filters.filter((option) => option.value === "all" || log.lines.some((line) => line.settlement === option.value));
	const activeFilter = filters.some((option) => option.value === filter) ? filter : "all";
	const shown = activeFilter === "all" ? log.lines : log.lines.filter((line) => line.settlement === activeFilter);
	const empty = filters.find((each) => each.value === activeFilter)?.empty ?? "";
	if (log.count === 0 && log.lines.length === 0 && log.earlier.day === "" && log.later.day === "") return null;
	return (
		<div data-log="" className="mt-1">
			<Plate label="Log" count={log.count} open={isOpen} onToggle={() => setIsOpen(!isOpen)} />
			{isOpen ? (
				<div data-log-open="" className="pl-[22px]">
					<div className="flex min-h-7 flex-wrap items-center gap-2 pb-2 pt-[2px]">
						{filters.length > 1 ? <Segmented label="Filter the log" value={activeFilter} options={filters} onChange={setFilter} /> : null}
						<span className="ml-auto flex items-center">
							<DayStep step={log.earlier} icon="chevron_l" onDay={onDay} busy={busy} />
							<span data-log-day="" className="px-[6px] text-note tabular-nums text-muted">{log.dayLabel}</span>
							<DayStep step={log.later} icon="chevron_r" onDay={onDay} busy={busy} />
						</span>
					</div>
					{shown.length === 0 ? (
						<p data-log-empty="" className="pl-[10px] text-note text-muted">{empty}</p>
					) : (
						shown.map((line) => <LogLine key={line.key} line={line} isSelected={selected === `log:${line.key}`} more={more} select={select} open={open} />)
					)}
				</div>
			) : null}
			<Refusal text={failure === "" ? undefined : failure} />
		</div>
	);
}

/** A target that brings a thing into view without selecting a row of the plan. */
const UNSELECTED_TARGETS: readonly DrawnTarget["kind"][] = ["north", "goal", "proposal", "goalProposal", "catchUp"];

/** Where a thing a line of Log names stands on the page. */
const TARGET_SELECTOR: Readonly<Record<DrawnTarget["kind"], (id: string) => string>> = {
	block: (id) => `[data-block="${id}"], [data-member="${id}"], [data-outside-block="${id}"], [data-planned-worker="${id}"], [data-foot-worker="${id}"]`,
	later: (id) => `[data-later-row="${id}"]`,
	north: (id) => `[data-north="${id}"]`,
	goal: (id) => `[data-goal="${id}"]`,
	report: (id) => `[data-report-draft="${id}"]`,
	worker: (id) => `[data-planned-worker="${id}"], [data-foot-worker="${id}"]`,
	proposal: (id) => `[data-proposal="${id}"]`,
	goalProposal: (id) => `[data-goal-proposal="${id}"]`,
	catchUp: (id) => `[data-catch-up-window="${id}"], [data-catch-up]`,
	lastNight: (id) => `[data-report-draft="${id}"] [data-report-last-night]`,
};

function Worker({ worker, controls, more, openWorker, owner = "", selected = "", depth = 0 }: { readonly worker: DrawnWorker; readonly controls: Controls; readonly more: More; readonly openWorker: (worker: DrawnWorker) => void; readonly owner?: string; readonly selected?: string; readonly depth?: number }) {
	const open = worker.sessionId === undefined ? undefined : () => openWorker(worker);
	return (
		<>
			<Row {...rowOf(worker, controls, more, owner)} selected={selected === worker.id} depth={depth}
				{...(open === undefined ? {} : { onOpen: open, onOpenBeside: open })}
				{...(worker.needsYou && open !== undefined ? { lead: <IconButton name="arrow_ur" label={`Review ${worker.title}`} size={14} box={24} onClick={open} /> } : {})}
			/>
			{worker.children.map((child) => <Worker key={child.id} worker={child} controls={controls} more={more} openWorker={openWorker} selected={selected} depth={depth + 1} />)}
		</>
	);
}

/* The kit Row's hand line speaks only muted or ink; a warned headline is recoloured from its wrapper, under the shell's width variants (0,3,0). */
const HAND_TONE: Readonly<Record<Tone, string>> = { bad: "[&_[data-hand]]:text-red", warn: "[&_[data-hand]]:text-amber", ok: "[&_[data-hand]]:text-green", none: "" };

/** Tonight's list (slice 8): a plate like Later's, a row per thing Brian agreed for the night, its state word leading the line — Waiting, Running, Held, Done, Not started — and Remove from Tonight in its ⋯. */
function TonightPlate({ rows, controls, more }: { readonly rows: readonly DrawnTonight[]; readonly controls: Controls; readonly more: More }) {
	const [isOpen, setIsOpen] = useState(true);
	if (rows.length === 0) return null;
	return (
		<div data-tonight="" className="mb-2 ml-[60px] phone:ml-0">
			<Plate label="Tonight" count={rows.length} open={isOpen} onToggle={() => setIsOpen(!isOpen)} />
			{isOpen ? rows.map((row) => (
				<div key={row.id} data-tonight-row={row.id} className={HAND_TONE[row.headlineTone]}>
					<Row name={row.title} state={row.state} word="" age="" hand={row.headline} atRest="more" onMore={more(row.id, row.menu)} />
				</div>
			)) : null}
			<div data-tonight-refusals="" className="pl-3 empty:hidden">
				{rows.map((row) => row.menu.map((item) => <Refusal key={`${row.id}:${item.action}`} text={controls.state(controlKey(item.action, row.id)).failure} />))}
			</div>
		</div>
	);
}

const composing = (compose: string) => (compose === "" ? undefined : { compose });

export default function DayView({ draw, dispatch, stage }: RegionProps<DayDrawLike>) {
	const controls = useControls(dispatch);
	const [logPage, setLogPage] = useState<DrawnLog | null>(null);
	const [reportDraft, setReportDraft] = useState<ReportDraft | null>(null);
	const [reportDirty, setReportDirty] = useState(false);
	const [reportBusy, setReportBusy] = useState(false);
	const [reportFailure, setReportFailure] = useState("");
	const [reportApply, setReportApply] = useState<DayReportApply | undefined>();
	const [logBusy, setLogBusy] = useState(false);
	const [logFailure, setLogFailure] = useState("");
	const [logOpenRequest, setLogOpenRequest] = useState(0);
	const [catchUpError, setCatchUpError] = useState("");
	const standDouble = async (claimId?: string) => {
		setCatchUpError("");
		try {
			await dispatch("standDoubleAnswer", claimId === undefined ? {} : { claimId });
		} catch (error) { setCatchUpError(messageOf(error)); }
	};
	/** Change (plan v35): the answer reviewed, then its worker opened with the question and the answer quoted — nothing sent. */
	const changeDouble = async (row: DrawnCatchUpRow) => {
		setCatchUpError("");
		try {
			await dispatch("changeDoubleAnswer", { claimId: row.id });
			if (row.change !== undefined) openHop(row.change);
		} catch (error) { setCatchUpError(messageOf(error)); }
	};
	const showLogDay = async (day: string) => {
		setLogBusy(true);
		setLogFailure("");
		try {
			const answer = await dispatch("showLogDay", { day });
			if (!("log" in answer) || typeof answer.log !== "object" || answer.log === null) throw new Error("Day returned no Log page.");
			setLogPage(answer.log as DrawnLog);
		} catch (error) {
			setLogFailure(messageOf(error));
		} finally {
			setLogBusy(false);
		}
	};
	const showReport = async (id: string) => {
		setReportBusy(true);
		setReportFailure("");
		try {
			const answer = await dispatch("showReport", { id });
			if (!("draft" in answer) || typeof answer.draft !== "object" || answer.draft === null) throw new Error("Day returned no report draft.");
			setReportDraft(answer.draft as ReportDraft);
			setReportApply("apply" in answer && typeof answer.apply === "object" && answer.apply !== null ? answer.apply as DayReportApply : undefined);
			setReportDirty(false);
			requestAnimationFrame(() => page.current?.querySelector(`[data-report-draft="${id}"]`)?.scrollIntoView({ block: "nearest" }));
		} catch (error) {
			setReportFailure(messageOf(error));
		} finally {
			setReportBusy(false);
		}
	};
	const applyReport = async () => {
		if (reportDraft === null || reportDirty || reportBusy) return;
		setReportBusy(true);
		setReportFailure("");
		try {
			const answer = await dispatch("applyReport", { id: reportDraft.id, expectedRevision: reportDraft.revision });
			if ("apply" in answer && typeof answer.apply === "object" && answer.apply !== null) setReportApply(answer.apply as DayReportApply);
		} catch (error) { setReportFailure(messageOf(error)); }
		finally { setReportBusy(false); }
	};
	useEffect(() => {
		if (reportDraft === null || reportDirty || reportApply?.state !== "pending") return;
		const timer = window.setInterval(() => {
			void dispatch("showReport", { id: reportDraft.id }).then((answer) => {
				if ("apply" in answer && typeof answer.apply === "object" && answer.apply !== null) setReportApply(answer.apply as DayReportApply);
			}).catch(() => {});
		}, 1_000);
		return () => window.clearInterval(timer);
	}, [reportDraft?.id, reportDirty, reportApply?.state]);
	const saveReport = async () => {
		if (reportDraft === null) return;
		setReportBusy(true);
		setReportFailure("");
		try {
			const answer = await dispatch("editReportDraft", { id: reportDraft.id, expectedRevision: reportDraft.revision, recap: reportDraft.recap, changes: reportDraft.changes });
			if (!("draft" in answer) || typeof answer.draft !== "object" || answer.draft === null) throw new Error("Day returned no saved report revision.");
			setReportDraft(answer.draft as ReportDraft);
			setReportApply(undefined);
			setReportDirty(false);
		} catch (error) {
			setReportFailure(messageOf(error));
		} finally {
			setReportBusy(false);
		}
	};
	const { openExternal } = useRuntime();
	const [pressed, setPressed] = useState<Pressed | null>(null);
	const [bandAt, setBandAt] = useState<{ readonly x: number; readonly y: number } | null>(null);
	const [doubledAt, setDoubledAt] = useState<{ readonly x: number; readonly y: number } | null>(null);
	/** The settings sheet, by the section it was opened onto; null while it is away. */
	const [configuring, setConfiguring] = useState<string | null>(null);
	const settings = stage?.settings;
	const [openRefusal, setOpenRefusal] = useState("");
	const openSettings = (section: string) => {
		if (settings === undefined) { setOpenRefusal(NO_SETTINGS); return; }
		setOpenRefusal("");
		setConfiguring(section);
	};
	const openCalendars = () => openSettings(DAY_OPENS.calendars);
	const [assistantRefusal, setAssistantRefusal] = useState("");
	/** Talk to Day: the daemon finds or starts the one assistant, and it opens beside the page — the first time each day its composer holding the planning words Day suggests, never sent. */
	const talkToDay = async () => {
		setAssistantRefusal("");
		try {
			const answer = await dispatch("openAssistant", {});
			const words = "compose" in answer && typeof answer.compose === "string" ? answer.compose : "";
			stage?.openSession?.(assistantSessionOf(answer), "beside", composing(words));
		} catch (error) {
			setAssistantRefusal(messageOf(error));
		}
	};
	const opensOf: Readonly<Record<string, () => void>> = {
		[DAY_OPENS.calendars]: openCalendars,
		[DAY_OPENS.settings]: () => openSettings(DAY_OPENS.settings),
		[DAY_OPENS.assistant]: () => { void talkToDay(); },
	};
	const openRequest = stage?.openRequest;
	useEffect(() => {
		if (openRequest === undefined || draw === null) return;
		stage?.consumeOpenRequest?.(openRequest.id);
		if (Object.hasOwn(opensOf, openRequest.key)) opensOf[openRequest.key]!();
	}, [openRequest?.id, draw === null]);
	const calendarConnection = draw?.calendarConnection === undefined || draw.calendarConnection === null ? undefined : {
		label: draw.calendarConnection,
		begin: async () => {
			const answer = await dispatch("beginCalendarAuthorization", {});
			if (!("url" in answer) || typeof answer.url !== "string" || answer.url.length === 0) throw new Error("Day returned no consent URL.");
			return answer.url;
		},
		complete: async (redirect: string) => {
			const answer = await dispatch("completeCalendarAuthorization", { redirect });
			if (!("connected" in answer) || answer.connected !== true) throw new Error("Day did not confirm the calendar connection.");
		},
		open: (url: string) => openOutside(openExternal, url),
	};
	const [selected, setSelected] = useState("");
	const [onlyNeeds, setOnlyNeeds] = useState(false);
	const commandDisposer = useRef<() => void>(() => {});
	useEffect(() => () => commandDisposer.current(), []);
	const openWorker = (worker: DrawnWorker) => {
		if (worker.sessionId !== undefined) stage?.openSession?.(worker.sessionId, "beside");
	};
	const more = (id: string, menu: readonly DrawnMenuItem[]): RowProps["onMore"] => (event) => setPressed({ id, menu, at: { x: event.clientX, y: event.clientY } });
	const press = (id: string, action: string, input: Readonly<Record<string, string>> = {}) => controls.run(controlKey(action, id), action, { id, ...input });
	const page = useRef<HTMLDivElement>(null);
	const [hourPx, setHourPx] = useState(RAIL_HOUR_PX);
	const [isGoalsOpen, setIsGoalsOpen] = useState(true);
	const [isTodayOpen, setIsTodayOpen] = useState(true);
	useLayoutEffect(() => {
		if (draw === null || page.current === null) return;
		const bands = [...page.current.querySelectorAll<HTMLElement>("[data-planned-band]")];
		const contents = bands.flatMap((band) => {
			const content = band.querySelector<HTMLElement>("[data-band-content]");
			return content === null ? [] : [{ band, content }];
		});
		const measure = () => {
			const required = contents.reduce((height, { band, content }) => {
				const hours = Number(band.dataset.spanHours);
				return hours > 0 ? Math.max(height, Math.ceil(content.scrollHeight / hours)) : height;
			}, contents.length === 0 ? EMPTY_HOUR_PX : RAIL_HOUR_PX);
			setHourPx((height) => height === required ? height : required);
		};
		measure();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(measure);
		for (const { content } of contents) observer.observe(content);
		return () => observer.disconnect();
	}, [draw, onlyNeeds, isTodayOpen]);
	const [isLaterOpen, setIsLaterOpen] = useState(true);
	/** A thing on the page a line of Log names: selected, Later opened onto it, and brought into view once it is drawn. */
	const openTarget = (target: DrawnTarget) => {
		if (target.kind === "worker") { stage?.openSession?.(target.id, "beside"); return; }
		if (target.kind === "report") { void showReport(target.id); return; }
		if (target.kind === "lastNight") { void showReport(target.id).then(() => requestAnimationFrame(() => page.current?.querySelector(TARGET_SELECTOR.lastNight(target.id))?.scrollIntoView({ block: "nearest" }))); return; }
		if (target.kind === "later") setIsLaterOpen(true);
		setSelected(UNSELECTED_TARGETS.includes(target.kind) ? "" : target.id);
		requestAnimationFrame(() => page.current?.querySelector(TARGET_SELECTOR[target.kind](target.id))?.scrollIntoView({ block: "nearest" }));
	};
	const [hopRefusal, setHopRefusal] = useState("");
	/** Talk to Day about something on the page (v3 §3): the assistant opens beside, its composer holding the words, nothing sent. */
	const talkToDayAbout = async (text: string) => {
		setHopRefusal("");
		try {
			stage?.openSession?.(assistantSessionOf(await dispatch("talkToDayAbout", { text })), "beside", { compose: text });
		} catch (error) { setHopRefusal(messageOf(error)); }
	};
	/** Talk to the double (needs-you rulings): Day re-grants it for this one claim when its window closed, then it opens beside, its composer holding the words, nothing sent. */
	const talkToDouble = async (to: Extract<Hop["to"], { kind: "double" }>, compose: string) => {
		setHopRefusal("");
		try {
			await dispatch("talkToDouble", { claimId: to.claimId });
			stage?.openSession?.(to.sessionId, "beside", composing(compose));
		} catch (error) { setHopRefusal(messageOf(error)); }
	};
	const HOPS: { readonly [K in Hop["to"]["kind"]]: (to: Extract<Hop["to"], { kind: K }>, compose: string) => void } = {
		session: (to, compose) => stage?.openSession?.(to.sessionId, "beside", composing(compose)),
		double: (to, compose) => { void talkToDouble(to, compose); },
		day: (_to, compose) => { void talkToDayAbout(compose); },
		page: (to) => openTarget(to.target),
		desk: (to) => stage?.openDesk?.({ station: to.station, desk: to.desk }, "beside"),
		href: (to) => openOutside(openExternal, to.href),
		station: (to) => stage?.openStation?.(to.stationId),
	};
	/** A hop opens where it lands, its composer pre-filled and never sent; one to an agent that is gone does nothing. */
	const openHop = (hop: Hop) => {
		if (hop.reason !== undefined) return;
		(HOPS[hop.to.kind] as (to: Hop["to"], compose: string) => void)(hop.to, hop.compose);
	};
	const focusProposal = (id: string) => requestAnimationFrame(() => page.current?.querySelector(`[data-proposal="${id}"]`)?.scrollIntoView({ block: "nearest" }));
	const focusGoalProposal = (id: string) => requestAnimationFrame(() => page.current?.querySelector(`[data-goal-proposal="${id}"]`)?.scrollIntoView({ block: "nearest" }));
	const choose = (id: string, item: DrawnMenuItem) => () => {
		if (item.opens?.kind === "report") void showReport(item.opens.id);
		else if (item.opens !== undefined) openTarget(item.opens);
		else if (item.href === undefined) press(id, item.action);
		else openOutside(openExternal, item.href);
	};
	const [choosing, setChoosing] = useState<Choosing | null>(null);
	const entryOf = (held: Pressed, item: DrawnMenuItem): MenuEntry => {
		const entry = { label: item.label, danger: item.danger === true, ...waitingOf(item) };
		const { choice } = item;
		if (choice === undefined) return { ...entry, onSelect: choose(held.id, item) };
		return { ...entry, onSelect: () => setChoosing({ id: held.id, label: item.label, action: item.action, choice, at: held.at }) };
	};
	const menuOf = (held: Pressed): MenuEntry[] => held.menu.map((item) => entryOf(held, item));
	const optionsOf = (held: Choosing): MenuEntry[] =>
		held.choice.options.map((option) => ({ label: option.label, onSelect: () => press(held.id, held.action, { [held.choice.field]: option.value }) }));
	const select: Select = (id) => (event) => {
		if ((event.target as Element).closest("button, input, [role='menu']") === null) setSelected(id);
	};
	const openBlockWorkers = (id: string) => {
		for (const opening of openingsOf(draw === null ? [] : draw.workers, id)) stage?.openSession?.(opening.sessionId, opening.how);
	};
	const openWorkers: OpenWorkers = (id) => (event) => {
		if ((event.target as Element).closest(OUTSIDE_A_BLOCK_OPEN) === null) openBlockWorkers(id);
	};
	const refresh = controls.state("refresh");
	const cutting = controls.state("cut");
	const arranging = controls.state("arrange");
	const undoing = controls.state("undo");
	const redoing = controls.state("redo");
	const [undoAsking, setUndoAsking] = useState("");
	const walk = (action: string) => {
		if (action === "calendars") return openCalendars();
		if (action === "showHandovers") {
			if (page.current?.querySelector("[data-catch-up]") === null) setLogOpenRequest((count) => count + 1);
			return requestAnimationFrame(() => page.current?.querySelector("[data-catch-up], [data-log]")?.scrollIntoView({ block: "nearest" }));
		}
		if (action === "showRecord") {
			setLogOpenRequest((count) => count + 1);
			return requestAnimationFrame(() => page.current?.querySelector("[data-log]")?.scrollIntoView({ block: "nearest" }));
		}
		const asks = action === "undo" ? undoAsksOf(draw) : "";
		if (asks !== "") return setUndoAsking(asks);
		return controls.run(action, action, {});
	};
	const confirmUndo = () => {
		setUndoAsking("");
		void controls.run("undo", "undo", { confirmed: true });
	};
	usePageKeys(page, historyStepOf, walk);
	usePageKeys(page, wrapUpKeyOf, (action) => {
		if (draw !== null && draw.wrapUp.press.reason === undefined) walk(action);
	});
	usePageKeys(page, openKeyOf, () => {
		if (draw?.blocks.some((block) => block.id === selected) === true) openBlockWorkers(selected);
	});
	usePageKeys(page, rowActionOf, (action) => {
		const isBlock = draw?.blocks.some((block) => block.id === selected) === true;
		const isRow = draw?.later.some((row) => row.id === selected) === true;
		if (isBlock || (isRow && action === "park")) press(selected, action);
	});
	const [draft, setDraft] = useState<Span>(NO_SPAN);
	const [drag, setDrag] = useState<Drag>(NO_DRAG);
	const [carry, setCarry] = useState<Carry>(NO_CARRY);
	const lane = useRef<HTMLDivElement>(null);
	const commandMode = () => dayCommandCenter(draw!, needingYouOf(draw!.workers), {
		openWorker,
		openHop,
		cut: (input) => { void controls.run("cut", "cut", input); },
		startAfk: (name) => { void controls.run("afk", "afk", name === "" ? {} : { name }); },
		showNeeds: () => setOnlyNeeds(true),
		showAll: () => setOnlyNeeds(false),
		openLater: () => {
			setIsLaterOpen(true);
			requestAnimationFrame(() => page.current?.querySelector("[data-later]")?.scrollIntoView({ block: "nearest" }));
		},
		focusBlock: (id) => openTarget({ kind: "block", id }),
		focusProposal,
		focusGoalProposal,
	});
	const commandModeRef = useRef(commandMode);
	commandModeRef.current = commandMode;
	useEffect(() => {
		if (draw === null) return;
		return stage?.registerCommandCenter?.(() => commandModeRef.current());
	}, [draw === null, stage?.registerCommandCenter]);
	const openDayCommands = () => {
		if (draw === null || stage?.openCommandCenter === undefined) return;
		commandDisposer.current();
		commandDisposer.current = stage.openCommandCenter(commandMode());
	};
	const pageKey = (event: ReactKeyboardEvent) => {
		if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
			event.preventDefault();
			event.stopPropagation();
			openDayCommands();
		}
	};
	const rail = draw === null ? NO_SPAN : draw.day.rail;
	const offsetOf = (clientY: number): number => clientY - (lane.current?.getBoundingClientRect().top ?? 0);
	const instantAt = (clientY: number, round: boolean): number => (round ? onTheRail(offsetOf(clientY), rail, hourPx) : underThePointer(offsetOf(clientY), rail, hourPx));

	usePointerHeld(hasLength(drag.empty), (event) => {
		if (!drag.isDragging && Math.abs(event.clientY - drag.y) < DRAG_SLOP_PX) return;
		if (!drag.isDragging) setDrag({ ...drag, isDragging: true });
		setDraft(cutByDrag(drag.from, instantAt(event.clientY, true), drag.empty));
	}, () => setDrag(NO_DRAG));

	const landing = (clientY: number): Span => (carry.edge === "move" ? movedBy(carry.span, carry.from, instantAt(clientY, false), rail) : resizedBy(carry.span, carry.edge, carry.from, instantAt(clientY, false), rail));
	usePointerHeld(hasLength(carry.span), (event) => {
		if (!carry.isCarrying && Math.abs(event.clientY - carry.y) < DRAG_SLOP_PX) return;
		setCarry({ ...carry, isCarrying: true, to: landing(event.clientY) });
	}, () => {
		const hasMoved = carry.isCarrying && (carry.to.start !== carry.span.start || carry.to.end !== carry.span.end);
		if (hasMoved) controls.run("arrange", "arrange", { id: carry.id, start: carry.to.start, end: carry.to.end });
		setCarry(NO_CARRY);
	});

	if (draw === null) {
		return (
			<div aria-busy="true" className="flex flex-col gap-1 px-2 pt-3">
				{[260, 340].map((width) => (
					<div key={width} className="flex h-[42px] items-center border-b border-line pl-[10px]">
						<span className="h-3 animate-pulse rounded-chip bg-hover" style={{ width }} />
					</div>
				))}
			</div>
		);
	}

	const workers = workersLaneOf(draw.workers, draw.day.now);
	const needsWork = (worker: DrawnWorker): boolean => needingYouOf([worker]).length > 0;
	const shownWorkers = onlyNeeds ? draw.workers.filter(needsWork) : draw.workers;
	const linkedBlocks = new Set(shownWorkers.map((worker) => worker.blockId).filter((id): id is string => id !== undefined));
	const shownBlocks = onlyNeeds ? draw.blocks.filter((block) => linkedBlocks.has(block.id)) : draw.blocks;
	const shownMeetings = onlyNeeds ? [] : draw.calendar.meetings;
	const assistant = draw.assistant ?? NO_DRAWN_ASSISTANT;
	const night = draw.night ?? NO_DRAWN_NIGHT;
	/* Ruling 19: while Good night waits on AFK, the rail's Night is shut and says why. */
	const nightWaits = night.mode === "day" ? night.goodNight.reason : undefined;
	const isShut = (mode: DrawnNight["mode"]): boolean => mode === "night" && nightWaits !== undefined;
	const railModes = NIGHT_MODES.map((mode) => isShut(mode.value) ? { ...mode, disabled: { reason: nightWaits! } } : mode);
	const planned = plannedGroupsOf(shownBlocks, shownWorkers, shownMeetings);
	const isVisibleOnRail = (span: Span): boolean => span.end > draw.day.rail.start && span.start < draw.day.rail.end;
	const visiblePlanned = planned.filter((group) => isVisibleOnRail(group.span));
	const outsidePlanned = planned.filter((group) => !isVisibleOnRail(group.span)).flatMap((group) => group.entries);
	const proposed = onlyNeeds ? [] : railProposalsOf(assistant.proposals, draw.day.now).filter((proposal) => isVisibleOnRail(proposal.span));
	const needs = withoutRailProposals(draw.needsYou ?? NO_NEEDS, new Set(proposed.map((proposal) => proposal.id)));
	const isTaken = (span: Span): boolean => [...visiblePlanned.map((group) => group.span), ...proposed.map((proposal) => proposal.span)].some((each) => each.start < span.end && span.start < each.end);
	const wrapUpOnRail = draw.wrapUp.isOnRail && !isTaken(draw.wrapUp.span);
	const wrapUpBand = <WrapUpBand band={{ ...draw.wrapUp, isOnRail: wrapUpOnRail }} goodNight={night.goodNight} controls={controls} onMore={(event) => setBandAt({ x: event.clientX, y: event.clientY })} />;
	const foot = onlyNeeds ? workers.foot.filter(needsWork) : workers.foot;
	const emptyFrom = Math.max(draw.day.now, draw.day.rail.start);
	const spans = [...draw.blocks.map((block) => block.span), ...draw.calendar.meetings.map((meeting) => meeting.span), ...proposed.map((proposal) => proposal.span)];
	const plus = cutByPlus(spans, draw.day.rail, draw.day.now);
	const clock = planningClockOf({ zone: draw.zone });
	const isDrafting = hasLength(draft);
	const hasNoCalendar = draw.calendar.selectedCalendarIds.length === 0;
	const cut: Cut = (name, item) => {
		controls.run("cut", "cut", { start: draft.start, end: draft.end, name, ...item });
		setDraft(NO_SPAN);
	};
	const spanLabelOf = (span: Span): string => `${clock.timeOf(span.start)} – ${clock.timeOf(span.end)}`;
	const pickUp: PickUp = (block) => (event) => {
		if (event.button !== 0 || (event.target as Element).closest(OUTSIDE_A_CARRY) !== null) return;
		const edge = ((event.target as Element).closest("[data-edge]")?.getAttribute("data-edge") ?? "move") as Handle;
		setCarry({ id: block.id, title: block.title, state: block.state, span: block.span, edge, from: instantAt(event.clientY, false), y: event.clientY, isCarrying: false, to: block.span });
	};
	const carried = carry.isCarrying ? carry.id : "";
	const pressEmptyTime = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0 || (event.target as Element).closest(OUTSIDE_EMPTY_TIME) !== null) return;
		const empty = emptyTimeAt(instantAt(event.clientY, false), spans, draw.day.rail);
		if (!hasLength(empty)) return;
		setDrag({ from: instantAt(event.clientY, true), empty, y: event.clientY, isDragging: false });
	};
	const isRailEmpty = visiblePlanned.length === 0 && proposed.length === 0 && !isDrafting && !onlyNeeds;

	return (
		<>
			<RegionActions>
				<span data-night-rail="" className="inline-flex h-7 items-center gap-2 whitespace-nowrap text-note">
					<Icon name={NIGHT_ICON[night.mode]} size={14} className="text-muted" />
					<Segmented label="Day or Night" value={night.mode} options={railModes} onChange={(value) => walk(NIGHT_ACTION[value])} />
				</span>
				<span data-afk-rail="" className="inline-flex h-7 items-center gap-2 whitespace-nowrap text-note">
					<span className="text-note text-muted">AFK</span>
					<Segmented label="AFK" value={draw.afk} options={AFK_MODES} onChange={(value) => walk(AFK_ACTION[value])} />
				</span>
				<IconButton name="refresh" label="Sync Day now" size={14} busy={refresh.busy === true} onClick={() => controls.run("refresh", "refresh", {})} />
				<IconButton name="search" label="Day commands" size={14} disabled={stage?.openCommandCenter === undefined} reason="The command center is unavailable here." onClick={openDayCommands} />
			</RegionActions>
			{configuring !== null && settings !== undefined ? <DaySettings settings={settings} reach={draw.assistant?.reach} meetings={draw.meetings} calendars={{ selected: draw.calendar.selectedCalendarIds, connection: calendarConnection }} focus={configuring} dispatch={dispatch} onClose={() => setConfiguring(null)} /> : null}
			<div ref={page} data-day-page="" className="px-2 pb-2 pt-[2px]" onKeyDownCapture={pageKey}>
				<div data-goals="" className={PAGE_EDGE}>
					<Plate label="Goals" open={isGoalsOpen} onToggle={() => setIsGoalsOpen(!isGoalsOpen)} />
					{isGoalsOpen ? <>
						{draw.goals.map((goal) => <GoalLine key={goal.id} goal={goal} controls={controls} />)}
						<AddGoal controls={controls} repositories={draw.repositories} />
						{draw.goalProposals.map((proposal) => <GoalProposalLine key={proposal.id} proposal={proposal} goals={draw.goals} repositories={draw.repositories} controls={controls} />)}
					</> : null}
				</div>
				{draw.norths.length > 0 || draw.proposals.length > 0 ? <div data-norths="" className={cx(PAGE_EDGE, "mb-2")}>
					{draw.norths.map((north) => <NorthLine key={northKeyOf(north)} north={north} controls={controls} />)}
					{draw.proposals.map((proposal) => <ProposalLine key={proposal.id} proposal={proposal} controls={controls} />)}
					{draw.norths.length > 0 && draw.goals.length === 0 ? <AddNorth names={draw.names} controls={controls} /> : null}
				</div> : null}
				{draw.afk === "on" ? <DoubledBand band={draw.doubled} controls={controls} onMore={(event) => setDoubledAt({ x: event.clientX, y: event.clientY })} /> : null}
				{draw.calendar.prompt !== null && draw.afk === "off" ? <MeetingPrompt prompt={draw.calendar.prompt} controls={controls} /> : null}
				<NeedsYouList needs={needs} hands={{ controls, dispatch, openHop, openTarget, openHref: (href) => openOutside(openExternal, href), ...(stage?.dispatchStation === undefined ? {} : { dispatchStation: stage.dispatchStation }) }} />
				<TonightPlate rows={night.rows} controls={controls} more={more} />
				{onlyNeeds ? <div data-needs-filter="" className={cx(PAGE_EDGE, "mb-2 flex items-center gap-2 text-note text-warning-text")}>Showing blocks whose Workers need you <Press kind="quiet" size="sm" icon="list" onClick={() => setOnlyNeeds(false)}>Show all</Press></div> : null}
				<div data-today="" data-lane-head="planned" className={PAGE_EDGE}>
					<Plate label="Today" open={isTodayOpen} onToggle={() => setIsTodayOpen(!isTodayOpen)} verbs={<IconButton name="plus" label="Cut a block" size={14} box={24} busy={cutting.busy === true} disabled={!hasLength(plus)} reason="No empty time left in the day" onClick={() => setDraft(plus)} />} />
				</div>
				{isTodayOpen ? <>
				<AllDayShelf allDay={draw.calendar.allDay} />
				<div data-refusals="" className={cx(PAGE_EDGE, "pb-2 empty:hidden")}>
					<Refusal text={openRefusal} />
					<Refusal text={assistantRefusal} />
					<Refusal text={hopRefusal} />
					<Refusal text={cutting.failure} />
					<Refusal text={arranging.failure} />
					<Refusal text={undoing.failure} />
					<Refusal text={redoing.failure} />
					<Refusal text={controls.state("wrapUp").failure} />
					<Refusal text={controls.state("skipTonight").failure} />
					<Refusal text={controls.state("afk").failure} />
					<Refusal text={controls.state("back").failure} />
					<Refusal text={controls.state("night").failure} />
					<Refusal text={controls.state("day").failure} />
					{draw.blocks.map((block) => <RowRefusals key={block.id} row={block} controls={controls} />)}
				</div>
				<HourRail bounds={draw.day.rail} hours={draw.day.hours} now={draw.day.now} nowLabel={draw.day.nowLabel} hourPx={hourPx}>
					<div ref={lane} data-lane="planned" className="relative h-full select-none" onPointerDown={pressEmptyTime}>
						{draw.doubled.span === null ? null : <TimeBand span={draw.doubled.span} data-afk-span="" aria-hidden="true" className="pointer-events-none z-0 border-accent bg-accent-wash shadow-none" />}
						{visiblePlanned.map((group) => group.entries.length === 1 ? (
							group.entries[0]!.kind === "block" ? (
								<BlockBand key={group.id} block={group.entries[0]!.block} workers={group.entries[0]!.workers} rail={draw.day.rail} hourPx={hourPx} isCarried={carried === group.id} isSelected={selected === group.id} controls={controls} more={more} openWorker={openWorker} pickUp={pickUp} select={select} openWorkers={openWorkers} />
							) : group.entries[0]!.kind === "worker" ? (
								<WorkerBand key={group.id} worker={group.entries[0]!.worker} span={group.entries[0]!.span} controls={controls} more={more} openWorker={openWorker} />
							) : (
								<MeetingBand key={group.id} meeting={group.entries[0]!.meeting} controls={controls} afkOn={draw.afk === "on"} />
							)
						) : (
							<GroupBand key={group.id} group={group} label={spanLabelOf(group.span)} rail={draw.day.rail} carried={carried} selected={selected} controls={controls} more={more} openWorker={openWorker} pickUp={pickUp} select={select} openWorkers={openWorkers} afkOn={draw.afk === "on"} />
						))}
						{proposed.map((proposal) => <ProposedBand key={proposal.id} proposal={proposal} span={proposal.span} controls={controls} askDay={(compose) => { void talkToDayAbout(compose); }} />)}
						{carry.isCarrying ? (
							<TimeBand span={carry.to} data-carry={carry.id} className={cx("pointer-events-none z-20 border-line-strong shadow-pop", isOneLineOf(carry.to, draw.day.rail, hourPx) && "flex items-center")}>
								<div className="min-w-0 flex-1">
									<Row name={carry.title} state={carry.state} word="" age="" trailing={spanCell(spanLabelOf(carry.to))} />
								</div>
							</TimeBand>
						) : null}
						{isDrafting ? <Draft span={draft} label={spanLabelOf(draft)} names={draw.names} onCut={cut} onCancel={() => setDraft(NO_SPAN)} /> : null}
						{isRailEmpty && hasNoCalendar ? (
							<TimeBand span={{ start: emptyFrom, end: draw.day.rail.end }} data-empty-span="" className="grid place-content-center border-dashed bg-transparent shadow-none">
								<Press kind="quiet" size="sm" icon="clock" onClick={openCalendars}>Connect a calendar</Press>
							</TimeBand>
						) : null}
					</div>
					{wrapUpOnRail ? wrapUpBand : null}
				</HourRail>
				{wrapUpOnRail ? null : wrapUpBand}
				{outsidePlanned.length === 0 ? null : <div data-outside-hours="" className={cx(BOX, PAGE_EDGE, "mt-2")}>
					<Row name="Outside working hours" state="resting" word={`${outsidePlanned.length} planned`} age="" />
					{outsidePlanned.map((entry) => entry.kind === "block" ? <div key={entry.id} data-outside-block={entry.id} title={opensTitleOf(entry.workers)} onClick={select(entry.id)} onDoubleClick={openWorkers(entry.id)}>
						<Block block={entry.block} workers={entry.workers} controls={controls} more={more} openWorker={openWorker} depth={1} isSelected={selected === entry.id} />
					</div> : entry.kind === "worker" ? <div key={entry.id} data-planned-worker={entry.id}>
						<Worker worker={entry.worker} controls={controls} more={more} openWorker={openWorker} depth={1} owner={`Workers ${workerCount([entry.worker])}`} />
					</div> : <div key={entry.id} data-outside-meeting={entry.id}>
						<MeetingRow meeting={entry.meeting} controls={controls} afkOn={draw.afk === "on"} depth={1} />
					</div>)}
				</div>}
				{foot.length === 0 ? null : (
					<div data-foot-group="" className={cx(BOX, PAGE_EDGE, "mt-2")}>
						<Row name="Beside the plan" state="resting" word={`${foot.length} running`} age="" />
						{foot.map((worker) => <div key={worker.id} data-foot-worker={worker.id}><Worker worker={worker} controls={controls} more={more} openWorker={openWorker} selected={selected} depth={1} /></div>)}
					</div>
				)}
				</> : null}
				<div className={PAGE_EDGE}>
					<CatchUpView catchUp={draw.catchUp} openHop={openHop} stand={(id) => { void standDouble(id); }} change={(row) => { void changeDouble(row); }} error={catchUpError} />
					<LaterPlate rows={draw.later} selected={selected} isOpen={isLaterOpen} onToggle={() => setIsLaterOpen(!isLaterOpen)} controls={controls} more={more} select={select} />
					<LogPlate log={logPage ?? draw.log} selected={selected} more={more} select={select} open={(line) => { const item = line.menu[0]; if (item !== undefined && item.reason === undefined) choose(line.key, item)(); }} onDay={(day) => { void showLogDay(day); }} busy={logBusy} failure={logFailure} openRequest={logOpenRequest} />
				</div>
				{reportDraft === null ? null : <div data-report-open="" className={cx(BOX, PAGE_EDGE, "mt-2")}>
					<div className="flex items-center justify-end gap-2 px-3 pt-2">
						{reportDirty ? <Press kind="quiet" size="sm" icon="check" busy={reportBusy} onClick={() => { void saveReport(); }}>Save draft</Press> : null}
						<Press kind="quiet" size="sm" icon="x" onClick={() => { setReportDraft(null); setReportDirty(false); }}>{reportDirty ? "Discard changes" : "Close report"}</Press>
					</div>
					<ReportDraftView draft={reportDraft} editingDisabled={reportBusy || reportApply?.state === "pending"} applying={reportBusy} applyState={reportApply} unsavedEdits={reportDirty} onApply={() => { void applyReport(); }} onEdit={(edit) => { if (reportBusy || reportApply?.state === "pending") return; setReportDraft((current) => current === null ? null : { ...current, ...edit }); setReportDirty(true); }} />
					<Refusal text={reportFailure} />
				</div>}
				{reportDraft === null ? <Refusal text={reportFailure} /> : null}
			</div>
			<Corner corner={draw.corner} walk={walk} />
			{undoAsking === "" ? null : <Confirm title={undoAsking} verb="Undo" onConfirm={confirmUndo} onCancel={() => setUndoAsking("")} />}
			{pressed === null ? null : <ContextMenu items={menuOf(pressed)} at={pressed.at} label={`More on ${pressed.id}`} onClose={() => setPressed(null)} />}
			{choosing === null ? null : <ContextMenu items={optionsOf(choosing)} at={choosing.at} label={choosing.label} onClose={() => setChoosing(null)} />}
			<ContextMenu items={stationMenuOf(draw.wrapUp.menu, settings !== undefined, () => openSettings(DAY_OPENS.settings), walk)} at={bandAt} label="More on Wrap up" onClose={() => setBandAt(null)} />
			<ContextMenu items={stationMenuOf(draw.doubled.menu, settings !== undefined, () => openSettings(DAY_OPENS.settings), walk)} at={doubledAt} label="More on AFK" onClose={() => setDoubledAt(null)} />
		</>
	);
}

export const present = presentDay;
