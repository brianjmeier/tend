import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
	type AgeTone,
	Banner,
	Chip,
	controlKey,
	type Controls,
	cx,
	type DeskProps,
	EmptyState,
	ExternalLink,
	Icon,
	IconButton,
	type IconName,
	Island,
	IslandRule,
	IslandVerb,
	LandingBar,
	type LifeState,
	Menu,
	type MenuItem,
	Plate,
	Press,
	type PrFact,
	PrRow,
	RegionActions,
	type RegionProps,
	StateDot,
	Switch,
	useContextView,
	useControls,
	useSelection,
} from "tend/kit";

import type {
	CallDraftRow,
	CallQuestionRow,
	Cta,
	FixingRow,
	FixReportView,
	Glance,
	MarketRow,
	PrsBoard,
	ReviewingRow,
	StepTone,
	StepView,
	Verb,
	YourCallRow,
	YoursRow,
} from "./controller";
import { filedOrder, needsYouOrder } from "./internal/filed-order";
import { prAge, prSearchRecords, stateOf } from "./presentation";
import { PrAuthor, PrFilters } from "./PrFilters";
import { matchesPrFilters, NO_PR_FILTERS, prFilterKey, prFiltersFromKey, type PrFilters as FilterValue } from "./pr-filters";
import {
	pullRequestStackScreen,
	SCREEN_PLATES,
	stackNodeCountWhere,
	type PullRequestStackNode,
	type ScreenPlate,
} from "./internal/pr-stack-screen";
import type { WorkerCard } from "./lib/worker-delegation";
import { lineFactsOf, MARKET_PRECEDENCE, obligationWord, SEVERITIES, type LaterGroup } from "./view-model";

/* Two readings of one context, both on the Stage 2 kit. The PAGE (h5, page
   1 Contexts; the redesign, rulings 1–17): five plates — Needs you ·
   Working · Yours · Volunteers · Later (the view-model files every row by
   `plate`), empty ones skipped, Later folded with its sub-counts inline; a
   two-line row each — `dot · #id · title · [›N] · landing bar · age` over
   `@author · word · press` — the word the Next sentence on Brian's rows and
   the fact on a market row, the press visible when the next move is his,
   the age warm from 24h and hot from 72h where he is waited on; stacks and
   lanes folded as children; the two switches as header pills with their
   facts beside the Filters pill. The DESK (rulings 18–22, 25): crumb · the
   row's state word · GitHub ↗ · split · ⋯; title · author · the Next card
   (or a market PR's lead card) · the step ledger CI / Review / Rebase /
   Land · the kept report · findings with one selection · the lane's
   conversation or the composer whose press is the verb. The view-model
   decides; this file is kit pieces over it. */

type AnyRow = YourCallRow | ReviewingRow | FixingRow | YoursRow | MarketRow;
type Stage = RegionProps["stage"];

const PLATE_LABEL: Readonly<Record<ScreenPlate, string>> = {
	needsYou: "Needs you",
	working: "Working",
	yours: "Yours",
	volunteers: "Volunteers",
	later: "Later",
};
/** The obligation's label, a Filters search term for a market row: the row
 *  no longer prints it (review 1.2), and the plate no longer names it. */
const GROUP_LABEL: Readonly<Record<MarketRow["group"], string>> = Object.fromEntries(MARKET_PRECEDENCE.map(({ id, label }) => [id, label])) as Record<MarketRow["group"], string>;
/** Later's folds in page order (ruling 5): waiting on others, with their
 *  author, drafts, muted. */
const LATER_ORDER: readonly LaterGroup[] = ["waiting", "with-author", "drafts", "muted"];
/* Folded until Brian opens it (ruling 5): Later — none of it is his to
   review or to land today. */
const FOLDED_BY_DEFAULT: readonly ScreenPlate[] = ["later"];

/** One control's identity: its kind and the PR it acts on — or, for a
 *  dismiss, the session it ends. */
const ctaKey = (cta: Cta, pr: number): string =>
	controlKey(cta.kind, cta.kind === "dismiss" ? cta.sessionId : String(pr));

/* ——— the plates' fold state, remembered per context (h5) ——— */

/* `.plates` held the five-plate page, `.plates.v2` the sectioned market and
   `.plates.v3` its Muted plate; each new plate set starts from its own
   default — Later folded on first sight rather than open under an older
   list that never knew it. */
const foldKey = (contextId: string): string => `tend.prs.${contextId}.plates.v4`;

const readFolds = (contextId: string): ReadonlySet<ScreenPlate> => {
	try {
		const raw = globalThis.localStorage?.getItem(foldKey(contextId));
		const parsed: unknown = raw === null || raw === undefined ? null : JSON.parse(raw);
		return new Set(
			Array.isArray(parsed) ? parsed.filter((id): id is ScreenPlate => (SCREEN_PLATES as readonly string[]).includes(String(id))) : FOLDED_BY_DEFAULT,
		);
	} catch {
		return new Set(FOLDED_BY_DEFAULT);
	}
};

const writeFolds = (contextId: string, folds: ReadonlySet<ScreenPlate>): void => {
	try {
		globalThis.localStorage?.setItem(foldKey(contextId), JSON.stringify([...folds]));
	} catch {
		/* No storage here: the fold lives for the render. */
	}
};

/* ——— what a line prints ——— */

const workingRow = (row: AnyRow): boolean => row.rowKind === "review" || row.rowKind === "fix";

/** Brian's rows carry the landing bar (ruling 12): his own PRs and the
 *  lanes on them. A market row carries none — its Rebase and Land are
 *  always hollow and would read as broken — nor does the draft of his
 *  review of one, nor the lane reviewing one. */
const barred = (row: AnyRow): boolean => row.rowKind !== "market" && row.rowKind !== "draft" && row.rowKind !== "review";

/** The word's colour is the glance's tone (ruling 7): red for work Brian
 *  owes, amber for a wait, green for a live lane or a ready PR, muted where
 *  the glance says nothing. */
const WORD_TONE: Readonly<Record<NonNullable<Glance["tone"]>, NonNullable<PrFact["tone"]>>> = { positive: "green", warning: "amber", critical: "red" };

/** Line two's facts: the row's word — the Next sentence on Brian's rows,
 *  the fact on a market row — split at its dots, all in the one tone. A
 *  green dot with no tone of its own (`ready to merge`, `with you`) reads
 *  green here: on the row the word IS the state. The CI glyph no longer
 *  leads it (the dot and the bar say CI now). */
const factsOf = (row: AnyRow): PrFact[] => {
	const tone = row.glance.tone !== null ? WORD_TONE[row.glance.tone] : row.glance.dot === "live" ? "green" : "muted";
	return lineFactsOf(row.glance.word, false).map((text) => ({ text, tone }));
};

/** The row's age as every PR surface prints it (ruling 11): minutes under
 *  an hour, hours to 24, days past it — `1d`, never `31h`. */
const ageOf = (row: AnyRow): string => prAge(row.head.waitingHours) ?? "";

/** The age's colour (ruling 11): on a row that waits on Brian — Needs you
 *  — warm from 24h and hot from 72h; plain everywhere else. */
const ageToneOf = (row: AnyRow): AgeTone => {
	const hours = row.head.waitingHours;
	if (row.plate !== "needsYou" || hours === null) return "plain";
	return hours >= 72 ? "hot" : hours >= 24 ? "warm" : "plain";
};

/** The dot before the id (ruling 6): the glance's temperature, else the
 *  plate's own state — the one mapping the sidebar and ⌘K read (`stateOf`). */
const PLATE_STATE: Readonly<Record<ScreenPlate, LifeState>> = { needsYou: "needs", working: "working", yours: "resting", volunteers: "resting", later: "resting" };
const dotOf = (row: AnyRow): LifeState => stateOf(row.glance.dot, PLATE_STATE[row.plate]);

/** Each press's glyph (Brian's rule: no text-only buttons): the eye to
 *  review, the merge to arm, the bolt to fix, the bell to mute or unwatch. */
const PRESS_ICON: Readonly<Record<Cta["kind"], IconName>> = {
	review: "eye",
	"re-review": "refresh",
	fix: "bolt",
	"fix-again": "bolt",
	"stop-fixing": "square",
	"stop-hand": "square",
	unwatch: "bell_off",
	merge: "merge",
	disarm: "merge",
	post: "send",
	discard: "x",
	answer: "chevron_d",
	skip: "chevron_r",
	dismiss: "x",
};

/** The presses that end something — drawn in red. */
const DANGER: ReadonlySet<Cta["kind"]> = new Set(["stop-fixing", "stop-hand", "unwatch", "discard"]);

/** The lane or hand a PR holds, folded under it as a child row — with the
 *  worker's own line in the hand face where a step carries one (ruling 26). */
type LaneChild = { readonly key: string; readonly name: string; readonly sessionId: string | null; readonly state: LifeState; readonly word: string; readonly hand: string | null };

const laneChildrenOf = (row: AnyRow): LaneChild[] => {
	if (row.rowKind === "fix") {
		return [{ key: `fix:${row.pr}`, name: "fix lane", sessionId: row.sessionId, state: "working", word: "working", hand: row.steps.find((step) => step.hand !== null)?.hand ?? null }];
	}
	if (row.rowKind === "review") {
		return [
			{
				key: `review:${row.pr}`,
				name: "review lane",
				sessionId: row.sessionId,
				state: row.live ? "working" : "returned",
				word: row.live ? "working" : "returned",
				hand: null,
			},
		];
	}
	if ((row.rowKind === "draft" || row.rowKind === "question") && row.sessionId !== null) {
		return [
			{ key: `lane:${row.pr}`, name: row.rowKind === "draft" ? "review lane" : "fix lane", sessionId: row.sessionId, state: "needs", word: "needs you", hand: null },
		];
	}
	if ((row.rowKind === "yours" || row.rowKind === "market" || row.rowKind === "draft" || row.rowKind === "question") && row.hand !== null) {
		return [{ key: `hand:${row.pr}`, name: "your hand", sessionId: row.hand.sessionId, state: "settled", word: "with you", hand: null }];
	}
	return [];
};

/* ——— the page ——— */

/** The child geometry the kit's Row wears (pl 34 / the 1.5px corner), one
 *  step deeper for a PR line's 42px height. */
function ChildFrame({ children }: { readonly children: ReactNode }) {
	return (
		<div className="relative pl-9 phone:pl-0">
			<span
				aria-hidden="true"
				className="absolute left-[26px] -top-1 h-[26px] w-3 rounded-bl-[6px] border-b-[1.5px] border-l-[1.5px] border-line-strong phone:hidden"
			/>
			{children}
		</div>
	);
}

function LaneRow({ child, stage }: { readonly child: LaneChild; readonly stage: Stage }) {
	const id = child.sessionId;
	return (
		<ChildFrame>
			<div
				className={cx(
					"group flex h-[38px] items-center gap-3 rounded-press border-b border-line pl-[10px] pr-2 hover:bg-hover phone:hidden",
					id !== null && "cursor-pointer",
					id !== null && stage.menuFor === id && "bg-hover",
				)}
				/* The hand stays while the row's ⋯ menu stands (ledger 270): a data
				   mark the hand reads, never an escaped class — a `\\:` in a JS string
				   reaches Tailwind doubled and compiles to a dead selector (ledger 273). */
				data-menu-open={id !== null && stage.menuFor === id ? "" : undefined}
				onClick={id === null ? undefined : () => stage.openSession?.(id, "replace")}
				/* Right-click is the ⋯ menu at the pointer (WK-03), the same as a
				   Workers row; the default prevented so WebKit's own never shows. */
				onContextMenu={id === null ? undefined : (event) => { event.preventDefault(); stage.sessionMenu?.(id, { x: event.clientX, y: event.clientY }); }}
			>
				<StateDot state={child.state} />
				<span className="text-row-title text-ink">{child.name}</span>
				<span className="text-note text-muted">{child.word}</span>
				{/* The worker's own line, in the hand (ruling 26) — never a computed
				    sentence. `pe-1` inside the clip box: the script's last glyph
				    overhangs its advance width and `truncate` cut it mid-word
				    (visual review 2, 1.1). */}
				{child.hand === null ? null : <span className="min-w-0 truncate pe-1 font-hand text-hand text-muted">{child.hand}</span>}
				<span className="flex-1" />
				{id === null ? null : (
					<span className="hidden gap-px group-hover:flex group-data-[menu-open]:flex" onClick={(event) => event.stopPropagation()}>
						<IconButton name="split" label="Open beside" size={13} box={24} onClick={() => stage.openSession?.(id, "beside")} />
						<IconButton
							name="dots"
							label="More"
							size={13}
							box={24}
							onClick={(event) => stage.sessionMenu?.(id, { x: event.clientX, y: event.clientY })}
						/>
					</span>
				)}
			</div>
		</ChildFrame>
	);
}

/** The fold chip after a title (ruling 13): a chevron and the count —
 *  `›1` — never a word; the spine under it says what is inside. */
function FoldChip({ count, open, onToggle }: { readonly count: number; readonly open: boolean; readonly onToggle: () => void }) {
	return (
		<button
			type="button"
			aria-expanded={open}
			aria-label={open ? `Fold ${count} inside` : `Unfold ${count} inside`}
			className="ml-2 inline-flex cursor-pointer items-center gap-[3px] border-0 bg-transparent p-0 font-mono text-fact text-muted phone:hidden"
			onClick={(event) => {
				event.stopPropagation();
				onToggle();
			}}
		>
			<Icon name={open ? "chevron_d" : "chevron_r"} size={11} />
			{count}
		</button>
	);
}

/** The market row's second press (PR-07): Mute — "not for me" — files the
 *  PR under Later's muted fold until its head moves; on a muted row the
 *  press is Unmute. In the hover slot beside the obligation's verb, never
 *  in its place: the verb stays what Brian owes. */
function MutePress({ row, controls, kind = "quiet" }: { readonly row: MarketRow; readonly controls: Controls; readonly kind?: "quiet" | "ghost" }) {
	const action = row.muted ? "unmute" : "mute";
	const key = controlKey(action, String(row.pr));
	const state = controls.state(key);
	return (
		<Press kind={kind} size="sm" icon="bell_off" busy={state.busy === true} title={state.failure} onClick={() => controls.run(key, action, { pr: row.pr })}>
			{row.muted ? "Unmute" : "Mute"}
		</Press>
	);
}

/** The presses that start a worker on the PR — the ones the composer's text
 *  rides as `instruction` (Brian, 2026-09-11: typed text must reach the
 *  worker, never be dropped for the predefined brief). */
const LAUNCHES: ReadonlySet<Cta["kind"]> = new Set(["fix", "fix-again", "review", "re-review"]);

/** The action's input with the composer's text as `instruction` when there
 *  is any and the press launches a worker; the bare input otherwise. */
const instructed = (cta: Cta, instruction: string | undefined): object => {
	const text = instruction?.trim() ?? "";
	return text === "" || !LAUNCHES.has(cta.kind) ? cta.input : { ...cta.input, instruction: text };
};

/** A press that carries the composer's words: they clear once the daemon
 *  answered, and stay — the refusal under them — when it refused (Y1.1;
 *  Brian's rule: typed words land somewhere or the composer keeps them,
 *  never dropped on a refusal). `answered` is the controls' success hook. */
const runWithWords = (controls: Controls, key: string, action: string, input: object, onSent: (() => void) | undefined): void =>
	controls.run(key, action, input, () => {
		onSent?.();
		return "";
	});

/** A press the daemon runs (a Cta), with its glyph; Stop fixing, Unwatch
 *  and Discard are the danger presses (page 2). On the desk the launch
 *  presses take the composer's text along (`instruction`) and say so. */
function CtaPress({ cta, pr, controls, kind, instruction, onRun }: { readonly cta: Cta; readonly pr: number; readonly controls: Controls; readonly kind?: "primary" | "quiet" | "ghost"; readonly instruction?: string; readonly onRun?: () => void }) {
	const key = ctaKey(cta, pr);
	const state = controls.state(key);
	return (
		<Press
			kind={kind ?? (DANGER.has(cta.kind) ? "danger" : "quiet")}
			size="sm"
			icon={PRESS_ICON[cta.kind]}
			busy={state.busy === true}
			{...(state.failure === undefined ? {} : { title: state.failure })}
			onClick={() => runWithWords(controls, key, cta.action, instructed(cta, instruction), onRun)}
		>
			{cta.label}
		</Press>
	);
}

/** The row's ⋯ (ruling 9): the presses the line does not show — the danger
 *  verbs and the rest of the row's — then GitHub and the number. The same
 *  verbs the hover slot carries, so touch loses nothing. */
const rowMenuOf = (row: AnyRow, lead: Cta | null, controls: Controls): MenuItem[] => [
	...row.ctas
		.filter((cta): cta is Cta => cta !== lead)
		.map((cta): MenuItem => ({ label: cta.label, danger: DANGER.has(cta.kind), onSelect: () => controls.run(ctaKey(cta, row.pr), cta.action, cta.input) })),
	{ label: "Open on GitHub", onSelect: () => void window.open(row.url, "_blank", "noreferrer") },
	{ label: "Copy PR number", onSelect: () => void navigator.clipboard?.writeText(`#${row.pr}`) },
];

function Line({
	node,
	depth,
	controls,
	stage,
	folds,
	onFold,
}: {
	readonly node: PullRequestStackNode<AnyRow>;
	readonly depth: number;
	readonly controls: Controls;
	readonly stage: Stage;
	readonly folds: ReadonlySet<number>;
	readonly onFold: (pr: number) => void;
}) {
	const row = node.row;
	const key = String(row.pr);
	const verb: Verb | null = row.glance.verb;
	const lanes = laneChildrenOf(row);
	const stacked = node.children.length;
	const inside = lanes.length;
	const open = !folds.has(row.pr);
	const [menu, setMenu] = useState(false);
	/* The press is on the row (idea 2, ruling 9): the row's one verb stands
	   at rest when the next move is Brian's; otherwise it waits under the
	   pointer with the maintenance verbs — Unwatch, Stop fixing in red. */
	const cta = verb !== null && verb.kind !== "open" ? verb : null;
	const lead = cta !== null && row.glance.verbVisible ? cta : null;
	/* The cluster under the pointer (ruling 9; visual review 2, 1.5): the
	   row's verb where it does not stand at rest, Watch on a green row of his
	   (the fix press the view-model named so) and the danger verbs — Stop
	   fixing, Unwatch — in red. The ⋯ carries the same and the rest (Off). */
	const hovered: Cta[] = [
		...(lead === null && cta !== null ? [cta] : []),
		...row.ctas.filter((each): each is Cta => each.kind !== cta?.kind && ((each.kind === "fix" && each.label === "Watch") || DANGER.has(each.kind))),
	];
	/* The fold chip sits after the title, never in the truncating facts line
	   nor under the hover verb (ledger 144 a). */
	const chip =
		stacked > 0 || inside > 0 ? (
			<FoldChip count={stacked > 0 ? node.contains : inside} open={open} onToggle={() => onFold(row.pr)} />
		) : undefined;
	const refusal = cta === null ? undefined : controls.state(ctaKey(cta, row.pr)).failure;
	const line = (
		<>
			<div
				className="relative"
				onClickCapture={(event) => {
					/* ⌘-click = a new tab (h5); a link inside the line stays a link. */
					if (!event.metaKey || (event.target instanceof Element && event.target.closest("a") !== null)) return;
					event.stopPropagation();
					event.preventDefault();
					stage.open(key, "tab");
				}}
			>
				<PrRow
					number={row.pr}
					title={row.title}
					state={dotOf(row)}
					age={ageOf(row)}
					ageTone={ageToneOf(row)}
					{...(row.head.factsAge === undefined ? {} : { ageTitle: `facts ${row.head.factsAge}m old` })}
					byline={<PrAuthor author={row.head.author} onSelect={() => stage.open(prFilterKey({ authors: [row.head.author], statuses: [] }))} />}
					facts={factsOf(row)}
					{...(chip === undefined ? {} : { chip })}
					{...(barred(row) ? { trailing: <LandingBar steps={row.steps.map((step) => step.tone)} /> } : {})}
					working={workingRow(row)}
					menuOpen={menu}
					{...(lead === null ? {} : { lead: <CtaPress cta={lead} pr={row.pr} controls={controls} /> })}
					verbs={
						<span className="inline-flex items-center gap-px" onClick={(event) => event.stopPropagation()}>
							{row.rowKind === "market" ? <MutePress row={row} controls={controls} kind="ghost" /> : null}
							<ExternalLink href={row.url} label={`#${row.pr} on GitHub`} className="inline-flex p-1 text-muted hover:text-ink">
								<Icon name="external" size={13} />
							</ExternalLink>
							<IconButton name="dots" label={`More on #${row.pr}`} size={13} box={24} active={menu} onClick={() => setMenu((held) => !held)} />
							{hovered.map((each) => <CtaPress key={each.kind} cta={each} pr={row.pr} controls={controls} />)}
						</span>
					}
					onOpen={() => stage.open(key)}
				/>
				{menu ? (
					<div className="absolute right-2 top-full z-[3]" onClick={(event) => { event.stopPropagation(); setMenu(false); }}>
						<Menu items={rowMenuOf(row, lead, controls)} label={`#${row.pr}`} />
					</div>
				) : null}
			</div>
			{refusal === undefined ? null : <div className="pl-[52px] text-note text-red">{refusal}</div>}
		</>
	);
	return (
		<div data-pr={row.pr}>
			{depth === 0 ? line : <ChildFrame>{line}</ChildFrame>}
			{open ? lanes.map((child) => <LaneRow key={child.key} child={child} stage={stage} />) : null}
			{open
				? node.children.map((child) => (
						<Line key={child.row.pr} node={child} depth={depth + 1} controls={controls} stage={stage} folds={folds} onFold={onFold} />
					))
				: null}
		</div>
	);
}

export const screenOf = (board: PrsBoard, query: string, filters: FilterValue = NO_PR_FILTERS) => {
	const keep = <T extends AnyRow>(rows: readonly T[], status: string): T[] => rows.filter((row) => matchesPrFilters({
		number: row.pr, title: row.title, author: row.head.author, status, summary: row.glance.word,
		/* The row's word no longer repeats its obligation (review 1.2); its
		   label stays a search term so "asked" still finds the asked rows. */
		...("group" in row ? { keywords: [GROUP_LABEL[row.group]] } : {}),
		fields: [
			{ label: "URL", value: row.url },
			{ label: "Project", value: "project" in row ? row.project ?? "No project" : "No project" },
			...("target" in row ? [{ label: row.target.kind === "branch" ? "Branch" : "Commit", value: row.target.kind === "branch" ? row.target.branch : row.target.sha }] : []),
		],
	}, filters, query));
	// Filter before forming stacks: an unmatched parent must never leak into an author's results.
	// The status facet is the plate; the view-model decided each row's (`plate`).
	const rows: readonly AnyRow[] = [...board.yourCall, ...board.reviewing, ...board.fixing, ...board.yours, ...board.market, ...board.draftPrs];
	const on = (plate: ScreenPlate): AnyRow[] => rows.filter((row) => row.plate === plate);
	/* Yours, Volunteers and Later hold digest rows only — the ones with a
	   project to file by. */
	const filed = (plate: ScreenPlate, fold: LaterGroup | null = null): (YoursRow | MarketRow)[] =>
		filedOrder(rows.filter((row): row is YoursRow | MarketRow => (row.rowKind === "yours" || row.rowKind === "market") && row.plate === plate && row.laterGroup === fold));
	return pullRequestStackScreen<AnyRow>({
		/* Others' asks before Brian's own, each by wait (ruling 3). */
		needsYou: needsYouOrder(keep(on("needsYou"), PLATE_LABEL.needsYou)),
		working: keep(on("working"), PLATE_LABEL.working),
		yours: keep(filed("yours"), PLATE_LABEL.yours),
		volunteers: keep(filed("volunteers"), PLATE_LABEL.volunteers),
		/* Later reads fold by fold (ruling 5); each fold keeps the board's order. */
		later: keep(LATER_ORDER.flatMap((group) => filed("later", group)), PLATE_LABEL.later),
	});
};

/** Later's inline sub-counts (ruling 4): each fold that holds a row, in
 *  page order, by the fold's own word; a fold with none does not print. */
const LATER_WORD: Readonly<Record<LaterGroup, string>> = { waiting: "waiting", "with-author": "with their author", drafts: "drafts", muted: "muted" };
export const laterFactsOf = (nodes: readonly PullRequestStackNode<AnyRow>[]): { readonly word: string; readonly count: number }[] => {
	const counts = new Map<LaterGroup, number>();
	const count = (node: PullRequestStackNode<AnyRow>): void => {
		const group = "laterGroup" in node.row ? node.row.laterGroup : null;
		if (group !== null) counts.set(group, (counts.get(group) ?? 0) + 1);
		node.children.forEach(count);
	};
	nodes.forEach(count);
	return LATER_ORDER.flatMap((group) => (counts.has(group) ? [{ word: LATER_WORD[group], count: counts.get(group)! }] : []));
};

/** Each switch's own fact, in the pill's voice (ruling 14): what Reviewing
 *  would start, what Fixing holds; a switch with nothing to say says only
 *  its state. */
const switchFactOf = (board: PrsBoard, name: "reviewing" | "fixing"): string | null => {
	const facts = board.switchFacts;
	if (name === "reviewing") return facts.reviewing.wouldStart.length === 0 ? null : `would start ${facts.reviewing.wouldStart.length}`;
	const parts = [
		facts.fixing.queued === 0 ? null : `${facts.fixing.queued} queued`,
		facts.fixing.running.length === 0 ? null : `${facts.fixing.running.length} running`,
	].filter((part): part is string => part !== null);
	return parts.length === 0 ? null : parts.join(" · ");
};

/** A switch as a header pill (ruling 14): the kit's Switch — each flip
 *  dispatches the context's own action — then its state word and its fact
 *  (`Reviewing · off · would start 3`, the three named in the tooltip).
 *  Replaces the status strip: the read age is the subtitle's, the budget
 *  and the pilot's refusal are banner sentences. */
function SwitchPill({ board, name, controls }: { readonly board: PrsBoard; readonly name: "reviewing" | "fixing"; readonly controls: Controls }) {
	const key = `switch:${name}`;
	const state = controls.state(key);
	const fact = switchFactOf(board, name);
	const on = board.switches[name];
	const named = name === "reviewing" ? board.switchFacts.reviewing.wouldStart : board.switchFacts.fixing.running;
	return (
		<span
			data-switch={name}
			title={named.length === 0 ? undefined : named.map((pr) => `#${pr}`).join(", ")}
			className="inline-flex h-7 items-center gap-2 whitespace-nowrap rounded-press border border-line px-2 text-note"
		>
			<Switch label={name === "reviewing" ? "Reviewing" : "Fixing"} labelClassName="text-note text-ink" on={on} busy={state.busy === true} onFlip={(flip) => controls.run(key, name, { on: flip })} />
			{/* The state word muted, the fact in ink, both in the UI face (the
			    artboard; visual review 2, 1.4): the pilot's plan is not a debug
			    string — mono and faint it was the least legible text in the header. */}
			<span data-switch-fact className="text-note text-muted">
				{on ? "on" : "off"}
				{fact === null ? null : <> · <span className="text-ink">{fact}</span></>}
			</span>
			{state.failure === undefined ? null : <span className="text-note text-red">{state.failure}</span>}
		</span>
	);
}

export default function PrsView({ draw, dispatch, stage, filters: initialFilters = NO_PR_FILTERS }: RegionProps<PrsBoard, WorkerCard> & { readonly filters?: FilterValue }) {
	const [filters, setFilters] = useState(initialFilters);
	const context = useContextView();
	const controls = useControls(dispatch);
	const [query, setQuery] = useState("");
	const [folded, setFolded] = useState<ReadonlySet<ScreenPlate>>(() => readFolds(context.id));
	const [rowFolds, setRowFolds] = useState<ReadonlySet<number>>(new Set());
	const screen = useMemo(() => (draw === null ? null : screenOf(draw, query, filters)), [draw, query, filters]);
	const refresh = controls.state("refresh");
	const filtering = query.trim() !== "" || filters.authors.length > 0 || filters.statuses.length > 0;
	const records = useMemo(() => draw === null ? [] : prSearchRecords(draw), [draw]);
	const togglePlate = (id: ScreenPlate) =>
		setFolded((held) => {
			const next = new Set(held);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			writeFolds(context.id, next);
			return next;
		});
	const toggleRow = (pr: number) =>
		setRowFolds((held) => {
			const next = new Set(held);
			if (next.has(pr)) next.delete(pr);
			else next.add(pr);
			return next;
		});
	return (
		<>
			{/* The header's right slot (rulings 14–16): the Filters pill, the two
			    switches as pills with their facts, the refresh glyph beside the
			    subtitle's read age. No Filters bar, no status strip under the header. */}
			{draw === null ? null : (
				<RegionActions>
					<PrFilters value={filters} query={query} records={records} stage={stage} onChange={(next, text) => { setFilters(next); setQuery(text); }} initiallyOpen={stage.key === "filters"} />
					<SwitchPill board={draw} name="reviewing" controls={controls} />
					<SwitchPill board={draw} name="fixing" controls={controls} />
					{/* The read's age is the subtitle's last clause (ruling 15); while the
					    board is drawn from the last-good cache (B2.a) the glyph goes amber
					    and says so, since the shell's subtitle is print alone. */}
					<IconButton
						name="refresh"
						label="Refresh"
						size={14}
						disabled={refresh.busy === true}
						{...(draw.readStale ? { className: "text-amber", title: `read ${draw.readAge ?? "?"} — the last good read; Refresh reads again` } : {})}
						onClick={() => controls.run("refresh", "refresh", {})}
					/>
				</RegionActions>
			)}
			{stage.key?.startsWith("filters") ? <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-note"><button type="button" className="cursor-pointer border-0 bg-transparent text-muted hover:text-ink" onClick={() => stage.close()}>Pull requests</button><span className="text-faint">/ Filtered view</span></div> : null}
			{draw === null || screen === null ? (
				<div aria-busy="true" className="flex flex-col gap-1 px-2 pt-3">
					{[260, 340, 300].map((width) => (
						<div key={width} className="flex h-[42px] items-center border-b border-line pl-[10px]">
							<span className="h-3 animate-pulse rounded-chip bg-hover" style={{ width }} />
						</div>
					))}
				</div>
			) : (
				<div className="px-2 pb-2 pt-[2px] phone:px-0 phone:pt-0">
					{refresh.failure === undefined ? null : (
						<Banner tone="lost" onRetry={() => controls.run("refresh", "refresh", {})}>
							{refresh.failure}
						</Banner>
					)}
					{/* h8 (ledger 279): a failed read is ONE banner row with Retry, the
					    sentence its tooltip — never a fact line under the plates. */}
					{draw.errors.length === 0 ? null : (
						<Banner tone="lost" title={draw.errors.join(" · ")} onRetry={() => controls.run("refresh", "refresh", {})}>
							{draw.errors.length === 1 ? "PR data failed" : `PR data failed · ${draw.errors.length}`}
						</Banner>
					)}
					{SCREEN_PLATES.map((id) => {
						const nodes = screen[id];
						/* An empty plate does not stand (review 1.1): "Needs you 0" as
						   the board's first line put a zero where the eye lands, and
						   Workers already hides its empty plates (`platesOf`). The
						   Filters pill carries the open count. */
						if (nodes.length === 0) return null;
						const open = filtering || !folded.has(id);
						return (
							<div key={id} data-plate={id}>
								<Plate
									label={PLATE_LABEL[id]}
									/* The count is the plate's own rows (ledger 315): a folder
									   files whole under its most urgent member, and its other
									   members are inside, not this plate's — `Needs you 5`, the
									   green #3131 under the red #3075 not among them. */
									count={stackNodeCountWhere(nodes, (row) => row.plate === id)}
									{...(id === "later" ? { facts: laterFactsOf(nodes) } : {})}
									open={open}
									onToggle={() => togglePlate(id)}
									className="sticky top-0 z-[1] bg-surface"
								/>
								{open
									? nodes.map((node) => (
											<Line key={node.row.pr} node={node} depth={0} controls={controls} stage={stage} folds={filtering ? new Set() : rowFolds} onFold={toggleRow} />
										))
									: null}
							</div>
						);
					})}
					{SCREEN_PLATES.every((id) => screen[id].length === 0) ? <EmptyState icon="git">{filtering ? "No pull requests match these filters" : "No pull requests"}</EmptyState> : null}
					{draw.status.length === 0 ? null : (
						<div role="status" aria-label="Pull request data status" className="px-[10px] pt-2 font-mono text-fact text-faint phone:hidden">
							{draw.status.join(" · ")}
						</div>
					)}
				</div>
			)}
		</>
	);
}

// ---------------------------------------------------------------------------
// the desk
// ---------------------------------------------------------------------------

const rowFor = (board: PrsBoard, pr: number): AnyRow | undefined =>
	[...board.yourCall, ...board.reviewing, ...board.fixing, ...board.yours, ...board.market, ...board.draftPrs].find(
		(row) => row.pr === pr,
	);

/* The desk talks to the machine's lane when one holds the PR, else to
   Brian's own hand on it. */
const sessionOf = (row: AnyRow): string | null => {
	if (row.rowKind === "yours" || row.rowKind === "market") return row.hand?.sessionId ?? null;
	return row.sessionId ?? (row.rowKind === "draft" || row.rowKind === "question" ? (row.hand?.sessionId ?? null) : null);
};

const handOf = (row: AnyRow): boolean =>
	(row.rowKind === "yours" || row.rowKind === "market" || row.rowKind === "draft" || row.rowKind === "question") && row.hand !== null;

/** The desk's state (dot + word) off the row, in the one language (h1;
 *  ruling 25): the row's word — `needs you` on a Needs-you row, whatever
 *  its dot; the lane's word while one works; `with you` under Brian's hand;
 *  else the row's own first fact, the plate's word where it has none.
 *  Never `yours` — a plate, not a state. */
const deskStateOf = (row: AnyRow): { readonly state: LifeState; readonly word: string } => {
	if (row.rowKind === "review" && row.phase !== "running") return { state: "queued", word: "starting" };
	if (row.rowKind === "fix" || (row.rowKind === "review" && row.live)) return { state: "working", word: workingWord(row) };
	if (row.plate === "needsYou") return { state: "needs", word: "needs you" };
	if (handOf(row)) return { state: "settled", word: "with you" };
	const fact = lineFactsOf(row.glance.word, false)[0];
	return { state: dotOf(row), word: row.rowKind === "review" ? "reviewed" : (fact ?? PLATE_LABEL[row.plate].toLowerCase()) };
};

const workingWord = (row: AnyRow): string => (row.rowKind === "fix" ? "fixing" : "reviewing");

/** The desk's presses: the one the Next card leads with — the row's visible
 *  verb (ruling 9) — and the rest in the header's ⋯ (ruling 19: no daemon
 *  verb in the header itself). A draft's presses are its foot; a question's
 *  is its answer. The auto-merge switch lives on the Land step. */
const headPresses = (row: AnyRow): Cta[] =>
	row.rowKind === "draft" || row.rowKind === "question"
		? []
		: row.rowKind === "yours"
			? row.ctas.filter((cta) => cta.kind !== "merge" && cta.kind !== "disarm")
			: row.ctas;

/** The primary press of the Next card: the row's visible verb (ruling 9),
 *  never a danger verb and never the door onto the desk itself. */
const leadPressOf = (row: AnyRow): Cta | null => {
	const verb = row.glance.verb;
	return verb !== null && verb.kind !== "open" && row.glance.verbVisible && !DANGER.has(verb.kind) ? verb : null;
};

/* The ledger's marks (ruling 20): a hollow step wears its gate's tone as a
   filled dot — bad red, warn amber, ok green — and stays the faint ring
   where GitHub said nothing; a fold that moved through the step is told
   apart from a gate that merely passed by its ring (defect 5), and one
   running now pulses in amber. */
const STEP_DOT: Readonly<Record<Exclude<StepView["state"], "hollow">, string>> = {
	done: "border-green bg-green shadow-[0_0_0_1.5px_var(--color-surface),0_0_0_2.5px_var(--color-green)]",
	running: "border-amber bg-amber animate-working",
};

const TONE_DOT: Readonly<Record<StepTone, string>> = {
	bad: "border-red bg-red",
	warn: "border-amber bg-amber",
	ok: "border-green bg-green",
	none: "border-line-strong bg-transparent",
};

const stepDot = (step: StepView): string => (step.state === "hollow" ? TONE_DOT[step.tone] : STEP_DOT[step.state]);

const STEP_FACT: Readonly<Record<NonNullable<StepView["facts"][number]["tone"]>, string>> = {
	positive: "text-green",
	warning: "text-amber",
	error: "text-red",
};

/* The Land step says its landing state once (defect 4): with the switch
   drawn, the `auto merge on / off` fact IS the switch's state and goes; the
   statement that stays is the landing's own (`ready to merge`, the queue). */
const AUTO_MERGE_WORD = /^auto merge (on|off)$/;

/** The step ledger (S1Desk): CI / Review / Rebase / Land, a 9px mark in the
 *  gate's tone, the facts beside each, the hand under the one moving. */
function Steps({ steps, land, landWord }: { readonly steps: readonly StepView[]; readonly land?: ReactNode; readonly landWord?: string }) {
	return (
		<div className="mt-[22px]">
			{steps.map((step) => {
				const facts = step.id === "land" && land !== undefined ? step.facts.filter((fact) => !AUTO_MERGE_WORD.test(fact.text)) : step.facts;
				return (
					<div key={step.id} data-step={step.id} data-state={step.state} data-tone={step.tone} className="flex items-baseline gap-3 border-b border-line py-[7px]">
						<span className={cx("relative top-px inline-block size-[9px] flex-none rounded-full border-[1.5px]", stepDot(step))} />
						<span className="w-16 flex-none text-row-title font-semibold text-ink">{step.label}</span>
						<span className="flex min-w-0 flex-1 flex-col gap-1">
							<span className="text-ui leading-[1.4] text-muted">
								{facts.map((fact, index) => (
									<span key={`${fact.text}:${index}`} className={fact.tone === undefined ? undefined : STEP_FACT[fact.tone]}>
										{index === 0 ? "" : " · "}
										{fact.text}
									</span>
								))}
								{step.id === "land" && facts.length === 0 && landWord !== undefined ? <span>{landWord}</span> : null}
								{step.id === "land" && land !== undefined ? <span className={cx("inline-flex align-middle", facts.length === 0 ? "" : "ml-[10px]")}>{land}</span> : null}
							</span>
							{step.hand === null ? null : <span className="font-hand text-hand text-muted">{step.hand}</span>}
						</span>
					</div>
				);
			})}
		</div>
	);
}

/** The desk's first card (ruling 18): eyebrow NEXT · the first failing
 *  gate as the action · the rest as a faint `then …` clause · the landing
 *  bar, enlarged · the one primary press. Brian's rows only; a market PR
 *  leads with its obligation instead (`LeadCard`). */
function NextCard({ next, then, steps, press }: { readonly next: string; readonly then: readonly string[]; readonly steps: readonly StepView[]; readonly press: ReactNode }) {
	return (
		<div data-next className="mt-5 grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 rounded-card border border-line-strong bg-surface px-[14px] py-3 shadow-card">
			<span className="text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint">Next</span>
			<span className="flex min-w-0 flex-col gap-1">
				<span className="text-pane-title font-medium text-ink">{next}</span>
				{then.length === 0 ? null : <span data-then className="truncate text-meta text-muted">{then.map((gate) => `then ${gate}`).join(" · ")}</span>}
			</span>
			<span className="inline-flex items-center gap-4">
				<LandingBar size="lg" steps={steps.map((step) => step.tone)} />
				{press}
			</span>
		</div>
	);
}

/** A market PR's first card (ruling 22): the obligation, how long it has
 *  waited, what stands at head — and the two presses, Review primary and
 *  Mute. No Next, no switch: it is not Brian's to move. */
function LeadCard({ row, controls, instruction, onRun }: { readonly row: MarketRow; readonly controls: Controls; readonly instruction?: string; readonly onRun?: () => void }) {
	const age = prAge(row.head.waitingHours);
	const obligation = obligationWord(row.group);
	/* The card's title is the obligation; the facts are the wait, the row's
	   word minus that title (the word leads with it under Needs you, ruling
	   8), and who else GitHub still asks — `@mariana also asked` (ruling 22;
	   ledger 311), zero cost: the Review step already prints the ask. */
	const others = row.alsoAsked;
	const facts = [
		age === undefined ? null : `${age} ago`,
		...lineFactsOf(row.glance.word, false).filter((fact) => fact !== obligation),
		others.length === 0 ? null : `${others.map((login) => `@${login}`).join(", ")} also asked`,
	].filter((fact): fact is string => fact !== null && fact.length > 0);
	const review = row.ctas.find((cta): cta is Extract<Cta, { kind: "review" | "re-review" }> => cta.kind === "review" || cta.kind === "re-review");
	return (
		<div data-lead className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-card border border-line-strong bg-surface px-[14px] py-3 shadow-card">
			<span className="flex min-w-0 flex-wrap items-baseline gap-[10px]">
				<span className="text-pane-title font-medium text-ink">{obligation}</span>
				{facts.length === 0 ? null : <span className="truncate text-meta text-muted">{facts.join(" · ")}</span>}
			</span>
			<span className="inline-flex items-center gap-[6px]">
				<MutePress row={row} controls={controls} />
				{review === undefined || row.hand !== null ? null : <CtaPress cta={review} pr={row.pr} controls={controls} kind="primary" {...(instruction === undefined ? {} : { instruction })} {...(onRun === undefined ? {} : { onRun })} />}
			</span>
		</div>
	);
}

const VERDICT_TONE: Readonly<Record<FixReportView["verdict"], "green" | "amber" | "red" | "neutral">> = {
	fixed: "green",
	"already-fixed": "green",
	skipped: "neutral",
	"needs-brian": "amber",
	blocked: "red",
	stopped: "neutral",
};

/** The verdict in the board's own words: the chip says `needs you`, never
 *  the wire's `needs-brian`. */
const VERDICT_WORD: Readonly<Record<FixReportView["verdict"], string>> = {
	fixed: "fixed",
	"already-fixed": "already fixed",
	skipped: "skipped",
	"needs-brian": "needs you",
	blocked: "blocked",
	stopped: "stopped",
};

/** The report card (PR-06, ruling 21): the last fix report, the first card
 *  after the ledger — Report · the verdict chip · the fold as its head,
 *  Dismiss at the right; the worker's summary as prose; each question a
 *  numbered row whose press seeds the composer under it; the head it was
 *  checked at in the foot. Kept past the lane; Dismiss is the one way it
 *  leaves before the PR merges. */
function ReportCard({
	report,
	pr,
	controls,
	onAsk,
}: {
	readonly report: FixReportView;
	readonly pr: number;
	readonly controls: Controls;
	readonly onAsk: (question: string) => void;
}) {
	const key = `dismiss-report:${pr}`;
	const state = controls.state(key);
	return (
		<section data-report={pr} aria-label={`Fix report for PR ${pr}`} className="mt-5 grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3">
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-row-title font-semibold text-ink">Report</span>
				<Chip tone={VERDICT_TONE[report.verdict]} mono={false}>
					{VERDICT_WORD[report.verdict]}
				</Chip>
				<span className="font-mono text-fact text-muted">{report.fold}</span>
				<span className="flex-1" />
				<Press kind="ghost" size="sm" icon="x" busy={state.busy === true} {...(state.failure === undefined ? {} : { title: state.failure })} onClick={() => controls.run(key, "dismiss-report", { pr })}>
					Dismiss
				</Press>
			</div>
			<p className="m-0 whitespace-pre-wrap text-prose leading-[1.45] text-ink">{report.summary}</p>
			{report.questions.length === 0 ? null : (
				/* The list is the card's own grid: no browser indent, no bullets
				   (defect 1) — the number is a cell of its own. */
				<ol aria-label="Questions from the worker" className="m-0 grid list-none p-0">
					{report.questions.map((question, index) => (
						<li key={index} data-question={index} className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-baseline gap-2 border-t border-line py-2">
							<span className="font-mono text-fact text-faint">{index + 1}</span>
							<span className="min-w-0 whitespace-pre-wrap text-prose text-ink">{question}</span>
							<Press kind="ghost" size="sm" icon="chevron_d" label={`Answer question ${index + 1}`} onClick={() => onAsk(question)}>
								Answer
							</Press>
						</li>
					))}
				</ol>
			)}
			<div className="flex flex-wrap items-center gap-x-2 font-mono text-fact text-muted">
				<span>
					{report.verified ? "verified at" : "reported at"} {report.sha.slice(0, 7)}
				</span>
				<span>· {clock(report.at)}</span>
				{state.failure === undefined ? null : <span className="text-red">{state.failure}</span>}
			</div>
		</section>
	);
}

/* Auto merge is live only when the board offers it — on needs a PR that is
   ready now, off a PR the queue does not yet own. The switch is the kit's
   `Switch`, the one the header pills flip Reviewing and Fixing with; the
   Land step's own fact is its statement, so the switch's word stays
   "Auto merge" (ruling 17). */
function AutoMergeSwitch({ row, controls }: { readonly row: YoursRow; readonly controls: Controls }) {
	const on = row.landing.kind === "armed" || row.landing.kind === "queued";
	const flip = row.ctas.find((cta) => cta.kind === (on ? "disarm" : "merge"));
	const key = `auto-merge:${row.pr}`;
	const state = controls.state(key);
	return (
		<>
			<Switch label="Auto merge" on={on} busy={state.busy === true} {...(flip === undefined ? {} : { onFlip: () => controls.run(key, flip.kind, { pr: row.pr }) })} />
			{state.failure === undefined ? null : <span className="ml-2 text-note text-red">{state.failure}</span>}
		</>
	);
}

const SEVERITY_TONE: Readonly<Record<CallDraftRow["draft"]["findings"][number]["severity"], "red" | "amber" | "neutral">> = {
	blocker: "red",
	concern: "amber",
	suggestion: "neutral",
	praise: "neutral",
};

type Finding = CallDraftRow["draft"]["findings"][number];
type FindingEdit = Pick<Finding, "severity" | "title" | "why_it_matters">;

const clock = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const where = (finding: Finding): string => (finding.file === "" ? "" : `${finding.file}${finding.lines === "" ? "" : `:${finding.lines}`}`);

/** The selection, as the message carries it: one line per selected finding. */
const selectionBlock = (pr: number, findings: readonly Finding[], keys: ReadonlySet<string>): string | null => {
	const lines = findings
		.map((finding, index) => ({ finding, index }))
		.filter(({ index }) => keys.has(String(index)))
		.map(
			({ finding, index }) =>
				`#${pr} finding ${index + 1} · index ${index} · ${finding.severity}${where(finding) === "" ? "" : ` · ${where(finding)}`} — ${finding.title}`,
		);
	return lines.length === 0 ? null : ["[tend selection]", ...lines].join("\n");
};

const FIELD = "rounded-card border border-line-strong bg-card px-2 py-1 font-sans text-note text-ink outline-none";

/** One finding of the draft: plain, selected (the accent wash + rail),
 *  editing, revised (the when and the agent's line), or dropped (struck,
 *  under the Dropped plate, with its way back). */
function FindingRow({
	finding,
	index,
	selected,
	editing,
	onPick,
	onEdit,
	onRestore,
}: {
	readonly finding: Finding;
	readonly index: number;
	readonly selected: boolean;
	readonly editing: FindingEdit | null;
	readonly onPick?: (gesture: { extend: boolean; range: boolean }) => void;
	readonly onEdit?: (edit: FindingEdit) => void;
	readonly onRestore?: () => void;
}) {
	const dropped = finding.dropped === true;
	return (
		<div
			role={onPick === undefined ? undefined : "option"}
			aria-selected={onPick === undefined ? undefined : selected}
			data-finding={index}
			data-state={dropped ? "dropped" : editing !== null ? "editing" : selected ? "selected" : finding.revisedAt === undefined ? "plain" : "revised"}
			onClick={onPick === undefined || editing !== null ? undefined : (event) => onPick({ extend: event.metaKey || event.ctrlKey, range: event.shiftKey })}
			className={cx(
				"relative grid gap-y-1 border-t border-line py-3",
				onPick !== undefined && "cursor-pointer",
				selected && "-mx-[10px] bg-accent-wash px-[10px] shadow-[inset_2.5px_0_0_var(--color-accent)]",
				dropped && "opacity-55",
			)}
		>
			<span className="flex flex-wrap items-center gap-2">
				{editing === null ? (
					<Chip tone={SEVERITY_TONE[finding.severity]} mono={false}>
						{finding.severity}
					</Chip>
				) : (
					<select aria-label={`Severity of finding ${index + 1}`} className={FIELD} value={editing.severity} onChange={(event) => onEdit?.({ ...editing, severity: event.target.value as Finding["severity"] })}>
						{SEVERITIES.map((severity) => (
							<option key={severity} value={severity}>
								{severity}
							</option>
						))}
					</select>
				)}
				{where(finding) === "" ? null : <span className="font-mono text-fact text-muted">{where(finding)}</span>}
				{dropped && onRestore !== undefined ? (
					<span className="ml-auto">
						<Press kind="ghost" size="sm" onClick={onRestore}>
							Restore
						</Press>
					</span>
				) : null}
			</span>
			{editing === null ? (
				<>
					<span className={cx("text-prose leading-[1.45] text-ink", dropped && "text-muted line-through")}>{finding.title}</span>
					<span className={cx("text-note text-muted", dropped && "line-through")}>{finding.why_it_matters}</span>
				</>
			) : (
				<>
					<input aria-label={`Title of finding ${index + 1}`} className={cx(FIELD, "text-prose")} value={editing.title} onInput={(event) => onEdit?.({ ...editing, title: (event.target as HTMLInputElement).value })} />
					<textarea aria-label={`Why finding ${index + 1} matters`} className={cx(FIELD, "min-h-[56px]")} value={editing.why_it_matters} onInput={(event) => onEdit?.({ ...editing, why_it_matters: (event.target as HTMLTextAreaElement).value })} />
				</>
			)}
			{finding.revisedAt === undefined ? null : (
				<span className="inline-flex items-center gap-2 font-mono text-fact text-muted">
					<span>revised · {clock(finding.revisedAt)}</span>
					{finding.note === undefined ? null : <span className="font-hand text-hand text-green">{finding.note}</span>}
				</span>
			)}
		</div>
	);
}

/** The draft as a document the two hands edit (h5): select findings → the
 *  island offers Drop · Edit; the Dropped plate folds what left; Post sends
 *  what stands. The conversation under it carries the selection. */
function DraftWork({
	row,
	controls,
	Conversation,
	conversationId,
}: {
	readonly row: CallDraftRow;
	readonly controls: Controls;
	readonly Conversation: DeskProps["Conversation"];
	readonly conversationId: string | null;
}) {
	const findings = row.draft.findings;
	const standing = findings.map((finding, index) => ({ finding, index })).filter(({ finding }) => finding.dropped !== true);
	const droppedRows = findings.map((finding, index) => ({ finding, index })).filter(({ finding }) => finding.dropped === true);
	const selection = useSelection(standing.map(({ index }) => String(index)));
	const [edits, setEdits] = useState<Record<number, FindingEdit> | null>(null);
	const [droppedOpen, setDroppedOpen] = useState(false);
	/* The first message to the hand, before there is a conversation. */
	const [note, setNote] = useState("");
	const patchKey = `draft-patch:${row.pr}`;
	const patch = (ops: object[]) => controls.run(patchKey, "draft-patch", { pr: row.pr, ops });
	const selectedIndexes = standing.map(({ index }) => index).filter((index) => selection.has(String(index)));
	const requestChanges = standing.some(({ finding }) => finding.severity === "blocker");
	const verdict = requestChanges ? "request changes" : "approve";
	const post = row.ctas.find((cta) => cta.kind === "post");
	const discard = row.ctas.find((cta) => cta.kind === "discard");
	const attach = () => selectionBlock(row.pr, findings, selection.keys);
	const startEditing = () =>
		setEdits(
			Object.fromEntries(
				selectedIndexes.map((index) => {
					const finding = findings[index]!;
					return [index, { severity: finding.severity, title: finding.title, why_it_matters: finding.why_it_matters }];
				}),
			),
		);
	const saveEdits = () => {
		if (edits === null) return;
		const ops = Object.entries(edits).flatMap(([key, edit]) => {
			const index = Number(key);
			const finding = findings[index]!;
			const op: Record<string, unknown> = { finding: index };
			if (edit.severity !== finding.severity) op.severity = edit.severity;
			if (edit.title !== finding.title) op.title = edit.title;
			if (edit.why_it_matters !== finding.why_it_matters) op.why_it_matters = edit.why_it_matters;
			return Object.keys(op).length === 1 ? [] : [op];
		});
		if (ops.length > 0) patch(ops);
		setEdits(null);
	};
	const patching = controls.state(patchKey);
	return (
		<section
			className="mt-[22px] flex min-h-0 flex-1 flex-col gap-3"
			onKeyDown={(event) => {
				if (!event.defaultPrevented && edits === null) selection.onKeyDown(event);
			}}
		>
			<div className="flex items-center gap-2">
				<Plate label="Findings" count={row.standing} className="mt-0 w-auto px-0" />
				<span className="flex-1" />
				<Chip tone={requestChanges ? "red" : "green"} mono={false}>
					{verdict}
				</Chip>
			</div>
			<div role="listbox" aria-multiselectable="true" aria-label={`Findings of the draft for PR ${row.pr}`} tabIndex={0} className="grid outline-none">
				{standing.map(({ finding, index }) => (
					<FindingRow
						key={index}
						finding={finding}
						index={index}
						selected={selection.has(String(index))}
						editing={edits?.[index] ?? null}
						onPick={(gesture) => selection.pick(String(index), gesture)}
						onEdit={(edit) => setEdits((current) => (current === null ? null : { ...current, [index]: edit }))}
					/>
				))}
				{droppedRows.length === 0 ? null : (
					<Plate label="Dropped" count={droppedRows.length} open={droppedOpen} onToggle={() => setDroppedOpen((held) => !held)} />
				)}
				{droppedOpen
					? droppedRows.map(({ finding, index }) => (
							<FindingRow key={index} finding={finding} index={index} selected={false} editing={null} onRestore={() => patch([{ finding: index, dropped: false }])} />
						))
					: null}
			</div>
			{selectedIndexes.length === 0 ? null : (
				<div className="flex justify-center">
					<Island>
						<span className="text-note text-muted">{selectedIndexes.length} selected</span>
						<IslandRule />
						{edits === null ? (
							<>
								<IslandVerb danger onPress={() => patch(selectedIndexes.map((index) => ({ finding: index, dropped: true })))}>
									Drop
								</IslandVerb>
								<IslandVerb onPress={startEditing}>Edit</IslandVerb>
							</>
						) : (
							<>
								<IslandVerb onPress={saveEdits}>Save</IslandVerb>
								<IslandVerb onPress={() => setEdits(null)}>Cancel</IslandVerb>
							</>
						)}
					</Island>
				</div>
			)}
			{patching.failure === undefined ? null : <div className="text-note text-red">{patching.failure}</div>}
			<div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
				{post === undefined ? null : (
					<Press
						kind="primary"
						size="sm"
						icon="send"
						disabled={row.standing === 0 || controls.state(ctaKey(post, row.pr)).busy === true}
						onClick={() => controls.run(ctaKey(post, row.pr), post.action, post.input)}
					>
						Post {row.standing} finding{row.standing === 1 ? "" : "s"} · {verdict}
					</Press>
				)}
				{post === undefined || controls.state(ctaKey(post, row.pr)).failure === undefined ? null : (
					<span className="text-note text-red">{controls.state(ctaKey(post, row.pr)).failure}</span>
				)}
				{discard === undefined ? null : <CtaPress cta={discard} pr={row.pr} controls={controls} />}
			</div>
			{conversationId === null ? (
				<FirstMessage pr={row.pr} controls={controls} draft={note} onDraft={setNote} launch={null} verb="Fix" />
			) : (
				<div className="flex min-h-0 flex-1 flex-col">
					<Conversation key={conversationId} sessionId={conversationId} attach={attach} />
				</div>
			)}
		</section>
	);
}

/** Keep each decision separate while sending one complete answer to the fresh fold. */
function QuestionWork({ row, controls }: { readonly row: CallQuestionRow; readonly controls: Controls }) {
	const [heldQuestions, setHeldQuestions] = useState<string[] | null>(null);
	const questions = heldQuestions ?? row.questions ?? [];
	const prompts = questions.length > 0 ? questions : ["What should the worker do next?"];
	const [answers, setAnswers] = useState<Record<number, string>>({});
	const key = `answer:${row.pr}`;
	const skip = row.ctas.find((cta) => cta.kind === "skip");
	const state = controls.state(key);
	const complete = prompts.every((_, index) => (answers[index] ?? "").trim() !== "");
	const answer = prompts.map((question, index) => questions.length > 0 ? `${index + 1}. ${question}\n${(answers[index] ?? "").trim()}` : (answers[index] ?? "").trim()).join("\n\n");
	return (
		<section className="mt-[22px] grid gap-4" aria-label="Questions for you">
			<h2 className="text-pane-title font-semibold text-ink">{questions.length > 0 ? `${questions.length} question${questions.length === 1 ? "" : "s"} for you` : "Your input is needed"}</h2>
			{row.questionsGenerated && heldQuestions === null ? <p className="text-note text-muted">Questions generated from the saved worker report. Check the report below for context.</p> : null}
			<p className="text-note text-muted">Answer below to resume the worker. Your answers are sent together.</p>
			{questions.length > 0 ? (
				<details className="text-note text-muted"><summary className="cursor-pointer">Worker report</summary><p className="mt-2 whitespace-pre-wrap font-sans">{row.question}</p></details>
			) : (
				<div className="rounded-card border border-line p-3 text-prose">
					<p className="mb-2 font-semibold">The worker left a report without separate questions. Tend will try to extract them automatically.</p>
					<p className="whitespace-pre-wrap font-sans">{row.question}</p>
				</div>
			)}
			{prompts.map((question, index) => (
				<label key={index} className="grid gap-2 rounded-card border border-line-strong bg-card p-4">
					<span className="text-note text-muted">Question {index + 1} of {prompts.length}</span>
					<span className="whitespace-pre-wrap text-prose font-semibold text-ink">{question}</span>
					<textarea
						aria-label={`Answer question ${index + 1} for PR ${row.pr}`}
						placeholder="Write your answer…"
						className="min-h-[90px] rounded-card border border-line-strong bg-card px-[10px] py-2 font-sans text-prose text-ink"
						value={answers[index] ?? ""}
						disabled={state.busy === true}
						onInput={(event) => {
							const value = (event.target as HTMLTextAreaElement).value;
							setHeldQuestions(questions);
							setAnswers((prior) => ({ ...prior, [index]: value }));
						}}
					/>
				</label>
			))}
			{state.failure === undefined ? null : <div role="alert" className="text-note text-red">{state.failure}</div>}
			<div className="flex flex-wrap items-center gap-2">
				<Press kind="primary" size="sm" disabled={!complete || answer.length > 4000 || state.busy === true} onClick={() => controls.run(key, "answer", { pr: row.pr, answer })}>
					{state.busy === true ? "Sending…" : "Send answers and resume"}
				</Press>
				{skip === undefined ? null : <CtaPress cta={skip} pr={row.pr} controls={controls} />}
			</div>
			{answer.length > 4000 ? <p className="text-note text-red">Shorten your answers to fit the 4,000 character limit, including the questions.</p> : null}
		</section>
	);
}

const branchOf = (row: AnyRow): string | null => {
	if (row.rowKind === "yours") return row.target.branch;
	if (row.rowKind === "question" || row.rowKind === "disagreement" || row.rowKind === "stop") return row.branch;
	return null;
};

export function Desk(props: DeskProps<PrsBoard, WorkerCard>) {
	const filters = prFiltersFromKey(props.staged);
	return filters === null ? <PrDesk {...props} /> : <PrsView {...props} filters={filters} />;
}

function PrDesk({ draw, dispatch, staged, stage, Conversation }: DeskProps<PrsBoard, WorkerCard>) {
	const controls = useControls(dispatch);
	const onBoard = useContextView().sessions;
	const pr = Number(staged);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	const [menu, setMenu] = useState(false);
	/* The conversation's fold under the report card (PR-06), and the report
	   question Brian picked to answer through the composer — both this PR's. */
	const [talkOpen, setTalkOpen] = useState(false);
	const [asked, setAsked] = useState<{ readonly index: number; readonly text: string } | null>(null);
	/* The composer's text, held by the desk so the Next card's press and the
	   composer's own press read the same words: what Brian typed rides the
	   launch as `instruction` (see `instructed`). */
	const [draft, setDraft] = useState("");
	/* The desk asks for its own PR's facts once, as it opens: `refresh` takes
	   the PR as its row hint (team.context.ts `refreshInput`), so the next
	   observation reads this PR sooner without running a whole tick. */
	useEffect(() => {
		if (Number.isFinite(pr)) void dispatchRef.current("refresh", { pr }).catch(() => {});
		setTalkOpen(false);
		setAsked(null);
		setDraft("");
	}, [pr]);
	const row = useMemo(() => (draw === null ? undefined : rowFor(draw, pr)), [draw, pr]);
	if (draw === null) return null;
	if (row === undefined) return <EmptyState icon="git">PR #{staged} is not on the board</EmptyState>;
	const watchCta = row.ctas.find((cta) => cta.action === "watch");
	const watchStarting = watchCta !== undefined && controls.state(ctaKey(watchCta, row.pr)).busy === true;
	const conversationId = sessionOf(row);
	const { state, word } = deskStateOf(row);
	/* The header carries no daemon verb (ruling 19): the Next card leads
	   with the row's one press, the rest wait in the ⋯ — Unwatch and Stop
	   fixing in red. */
	const primary = leadPressOf(row);
	const menuItems: MenuItem[] = [
		...headPresses(row)
			.filter((cta) => cta !== primary)
			.map((cta): MenuItem => ({ label: cta.label, danger: DANGER.has(cta.kind), onSelect: () => controls.run(ctaKey(cta, row.pr), cta.action, cta.input) })),
		{ label: "Copy PR number", onSelect: () => void navigator.clipboard?.writeText(`#${row.pr}`) },
		{ label: "Close", onSelect: () => stage.close() },
	];
	const branch = branchOf(row);
	/* Brian's rows lead with the Next card (ruling 18) and, when a worker
	   reported on the PR, keep its report (PR-06). A question row's report
	   IS its answer form (QuestionWork), so the card does not repeat it there. */
	const next = "next" in row ? row.next : null;
	const nextThen = "nextThen" in row ? row.nextThen : [];
	const report = "fixReport" in row && row.rowKind !== "question" ? row.fixReport : null;
	/* The conversation the desk talks to: the lane's or Brian's hand, else
	   the transcript of the worker that wrote the kept report while it is
	   still on the board. With a report standing it folds under the card
	   (ruling 21) — the outcome first, the wall of tool calls on request —
	   and the composer stands regardless, since what Brian types there is
	   the launch's instruction. A live fix is the exception: its transcript
	   is the work, the report a prior fold's. */
	const talk = conversationId ?? (report !== null && onBoard.some((session) => session.id === report.sessionId) ? report.sessionId : null);
	const folded = report !== null && row.rowKind !== "fix" && talk !== null;
	const askedBlock = (): string | null =>
		asked === null ? null : `[tend selection]\n#${row.pr} question ${asked.index + 1} — ${asked.text}`;
	const ask = (question: string) => {
		setAsked({ index: report?.questions.indexOf(question) ?? 0, text: question });
		/* A report question Brian picked arrives as the draft's first lines (PR-06). */
		setDraft(`> ${question}\n\n`);
		setTalkOpen(true);
	};
	/* The press the composer's text launches with: the row's own Fix · Fix
	   again · Review · Re-review, whether or not it stands visible on the
	   card; without one the composer launches by the row's kind (B4). */
	const launch = row.ctas.find((cta): cta is Cta => LAUNCHES.has(cta.kind)) ?? null;
	const sent = () => setDraft("");
	const askedLead =
		asked === null ? null : (
			<div data-asked className="flex items-center gap-2 pb-1 font-mono text-fact text-muted">
				<span>answering question {asked.index + 1}</span>
				<IconButton name="x" label="Drop the question" size={12} box={20} onClick={() => setAsked(null)} />
			</div>
		);
	return (
		<div data-desk={row.pr} aria-busy={watchStarting || undefined} className="flex min-h-0 flex-1 flex-col">
			<div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3">
				<span className="flex items-center gap-2 text-note text-muted">
					<span className="font-semibold text-ink">Pull requests</span>
					<span className="text-faint">›</span>
					<span className="font-mono">#{row.pr}</span>
				</span>
				<span className="flex-1" />
				<span className="inline-flex items-center gap-[6px] whitespace-nowrap text-note text-muted">
					<StateDot state={state} />
					{word}
				</span>
				<ExternalLink href={row.url} label={`#${row.pr} on GitHub`} className="inline-flex items-center gap-1 px-2 py-1 text-note text-muted hover:text-ink">
					<Icon name="external" size={14} /> GitHub
				</ExternalLink>
				<IconButton name="split" label="Open beside" size={16} onClick={() => stage.open(String(row.pr), "beside")} />
				<IconButton name="dots" label="More" size={16} active={menu} onClick={() => setMenu((held) => !held)} />
				{menu ? (
					<div className="absolute right-2 top-11 z-[3]" onClick={() => setMenu(false)}>
						<Menu items={menuItems} />
					</div>
				) : null}
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className="mx-auto flex min-h-full w-[800px] max-w-full flex-col px-5 pb-5 pt-[26px]">
					{/* No chip row (ruling 20): the ledger's marks carry the tones
					    three lines down. */}
					<h1 className="m-0 text-[21px] font-semibold leading-[1.3] text-ink">
						<span className="mr-2 font-mono text-[15px] font-normal text-faint">#{row.pr}</span>
						{row.title}
					</h1>
					<div className="mt-[6px] flex min-w-0 items-center gap-[6px] whitespace-nowrap text-note text-muted">
						<span className="text-faint">Author</span>
						<PrAuthor author={row.head.author} onSelect={() => stage.open(prFilterKey({ authors: [row.head.author], statuses: [] }))} />
						{row.head.waitingHours === null ? null : <span>· {ageOf(row)}</span>}
						{branch === null ? null : <span className="min-w-0 truncate font-mono">· {branch} → main</span>}
						{row.stack !== null && row.stack !== undefined && row.stack.prs.length > 1 && row.stack.parentPr === null ? (
							<span>· #{row.stack.prs.filter((pr) => pr !== row.pr).join(", #")} stacked on it</span>
						) : null}
					</div>
					{watchStarting ? (
						<div data-watch-starting={row.pr} className="pt-8 text-center text-note text-muted">
							{watchCta?.label}…
						</div>
					) : (
						<>
							{row.rowKind === "question" ? <QuestionWork key={`${row.pr}:${row.question}`} row={row} controls={controls} /> : null}
							{row.rowKind === "market" ? (
								<LeadCard row={row} controls={controls} instruction={draft} onRun={sent} />
							) : next === null ? null : (
								<NextCard next={next} then={nextThen} steps={row.steps} press={primary === null ? null : <CtaPress cta={primary} pr={row.pr} controls={controls} kind="primary" instruction={draft} onRun={sent} />} />
							)}
							<Steps
								steps={row.rowKind === "question" ? row.steps.map((step) => ({ ...step, hand: null })) : row.steps}
								{...(row.rowKind === "yours" ? { land: <AutoMergeSwitch row={row} controls={controls} /> } : {})}
								{...(row.rowKind === "market" ? { landWord: "theirs to land" } : {})}
							/>
							{/* The one fact this desk reads on its own (build brief 14): the
							    PR's size, once per head, under the ledger. */}
							{row.rowKind === "market" && row.size !== null ? (
								<div data-size className="mt-5 flex flex-wrap items-baseline gap-[14px] font-mono text-fact text-muted">
									<span>{row.size.files} file{row.size.files === 1 ? "" : "s"}</span>
									<span>
										<span className="text-green">+{row.size.additions}</span> <span className="text-red">−{row.size.deletions}</span>
									</span>
									<span>{row.size.commits} commit{row.size.commits === 1 ? "" : "s"}</span>
								</div>
							) : null}
							{report === null ? null : <ReportCard report={report} pr={row.pr} controls={controls} onAsk={ask} />}
							{row.rowKind === "draft" ? <DraftWork row={row} controls={controls} Conversation={Conversation} conversationId={conversationId} /> : null}
							{folded ? <Plate label="Conversation" open={talkOpen} onToggle={() => setTalkOpen((held) => !held)} className="mt-[22px] px-0" /> : null}
							{row.rowKind === "review" && talk === null ? (
								<div role="status" className="mt-[22px] text-note text-muted">
									{row.phase === "running" ? "Connecting to the reviewer…" : "Starting the reviewer…"}
								</div>
							) : row.rowKind === "draft" || row.rowKind === "question" ? null : talk === null || (folded && !talkOpen) ? (
								<FirstMessage pr={row.pr} controls={controls} draft={draft} onDraft={setDraft} launch={launch} verb={row.rowKind === "market" ? "Review" : "Fix"} />
							) : (
								<div className="mt-[22px] flex min-h-0 flex-1 flex-col">
									<Conversation key={talk} sessionId={talk} attach={askedBlock} {...(askedLead === null ? {} : { composerLead: askedLead })} />
								</div>
							)}
						</>
					)}
				</div>
			</div>
		</div>
	);
}

/** The conversation's place before there is one (S1Desk): the composer
 *  card whose primary press is the verb — the placeholder says what you
 *  write, the press says what happens. The words ride the verb (B4; Brian,
 *  2026-09-11: typed text must reach the worker, never be dropped for the
 *  predefined brief): the row's launch press — Fix · Fix again · Review ·
 *  Re-review — with the text as `instruction`; a row without one still
 *  launches by its kind (`watch` on his, `review` on the market's). A lane
 *  already live hears the words instead of relaunching — the shell's
 *  Conversation stands here then. Enter sends, ⇧Enter breaks the line. */
function FirstMessage({ pr, controls, draft, onDraft, launch, verb }: { readonly pr: number; readonly controls: Controls; readonly draft: string; readonly onDraft: (draft: string) => void; readonly launch: Cta | null; readonly verb: string }) {
	const action = launch === null ? (verb === "Review" ? "review" : "watch") : launch.action;
	const key = launch === null ? `${action}:${pr}` : ctaKey(launch, pr);
	const state = controls.state(key);
	const busy = state.busy === true;
	const send = () => {
		const message = draft.trim();
		if (message === "" || busy) return;
		runWithWords(controls, key, action, launch === null ? { pr, instruction: message } : instructed(launch, message), () => onDraft(""));
	};
	return (
		<div className="mt-auto flex flex-col gap-[6px] pt-[22px]" data-first-message={pr}>
			<div className="rounded-pane border border-line-strong bg-surface shadow-card" aria-busy={busy || undefined}>
				<textarea
					className="block w-full resize-none border-0 bg-transparent px-[14px] pb-1 pt-3 font-sans text-pane-title font-normal text-ink outline-none placeholder:text-faint"
					rows={Math.min(6, Math.max(1, draft.split("\n").length))}
					value={draft}
					disabled={busy}
					placeholder={`Say what you want done on #${pr}`}
					onInput={(event) => onDraft((event.target as HTMLTextAreaElement).value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.shiftKey) {
							event.preventDefault();
							send();
						}
					}}
				/>
				<div className="flex items-center gap-1 px-2 pb-2 pt-1">
					<IconButton name="paperclip" label="Attach" size={15} disabled reason="Attachments come with the conversation" />
					<span className="flex-1" />
					<Press kind="primary" size="sm" icon={launch === null ? "bolt" : PRESS_ICON[launch.kind]} busy={busy} disabled={busy || draft.trim() === ""} onClick={send}>
						{launch === null ? verb : launch.label}
					</Press>
				</div>
			</div>
			{state.failure === undefined ? null : <div className="text-note text-red">{state.failure}</div>}
		</div>
	);
}

export { presentPullRequests as present } from "./presentation";
