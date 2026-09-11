import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
	Banner,
	Chip,
	CiMark,
	controlKey,
	type Controls,
	cx,
	type DeskProps,
	EmptyState,
	ExternalLink,
	Icon,
	IconButton,
	Island,
	IslandRule,
	IslandVerb,
	type LifeState,
	Menu,
	type MenuItem,
	Plate,
	Press,
	type PrFact,
	PrRow,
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
import { prSearchRecords } from "./presentation";
import { PrAuthor, PrFilters } from "./PrFilters";
import { matchesPrFilters, NO_PR_FILTERS, prFilterKey, prFiltersFromKey, type PrFilters as FilterValue } from "./pr-filters";
import {
	pullRequestStackScreen,
	SCREEN_PLATES,
	stackNodeCount,
	type PullRequestStackNode,
	type ScreenPlate,
} from "./internal/pr-stack-screen";
import type { WorkerCard } from "./lib/worker-delegation";
import { ageWord, lineFactsOf, MARKET_PRECEDENCE, SEVERITIES, type LaterGroup } from "./view-model";

/* Two readings of one context, both on the Stage 2 kit. The PAGE (h5, page
   1 Contexts): five plates — Needs you · Working · Yours · Volunteers ·
   Later (redesign ruling 1; the view-model files every row by `plate`),
   one PR line each — #id · title · ≤3 facts · verb on hover · age — stacks
   and lanes folded as children; under the header the two switches with
   their facts. The redesign's page (rulings 4–18: the two-line row, the
   landing bar, the visible press, header pills, the Later sub-counts) is
   drawn by R3 over this data. The DESK (S1Desk's structure on S2 tokens): crumb · state ·
   GitHub ↗ · the row's presses; fact chips · title · author · the step
   ledger CI / Review / Rebase / Land · findings with one selection · the
   lane's conversation or the composer whose press is the verb. The
   view-model decides; this file is kit pieces over it. */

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

/** ≤3 facts (h5): the CI mark as an icon, the state's word, one Tend word;
 *  amber only when it is why the PR sits in Needs you, green for a live
 *  Tend verb, muted otherwise. */
const factsOf = (row: AnyRow): PrFact[] => {
	const facts: PrFact[] = [];
	const ci = row.rowKind === "yours" || row.rowKind === "market" ? row.ci : null;
	const marked = ci !== null && ci.state !== "running";
	if (marked) facts.push({ text: <CiMark ok={ci.state === "passing"} /> });
	/* The glance word spells the CI mark as a glyph; the icon says it, so the
	   glyph goes. The compound sentence splits into facts (ledger 130); the
	   landing fact prints once — the word may carry it. */
	const word = marked ? row.glance.word.replace(/^[✓✕◐] /, "") : row.glance.word;
	const tone = row.region === "your-call" ? "amber" : workingRow(row) ? "green" : "muted";
	for (const fact of lineFactsOf(word, marked)) facts.push({ text: fact, tone });
	if (row.rowKind === "yours") {
		const landing = row.landing.kind;
		const said = (fact: string) => word.includes(fact);
		if (landing === "queued" && !said("queue")) facts.push({ text: "queued", tone: "muted" });
		else if (landing === "armed" && !said("auto merge on")) facts.push({ text: "auto merge on", tone: "muted" });
		else if (landing === "ejected" && !said("dropped")) facts.push({ text: "dropped from the queue", tone: "muted" });
	}
	/* ≤3 facts after the CI mark (h5). */
	return facts.slice(0, marked ? 4 : 3);
};

const ageOf = (row: AnyRow): string =>
	row.head.waitingHours === null ? "" : ageWord(row.head.waitingHours).replace(" ago", "");

/** The lane or hand a PR holds, folded under it as a child row. */
type LaneChild = { readonly key: string; readonly name: string; readonly sessionId: string | null; readonly state: LifeState; readonly word: string };

const laneChildrenOf = (row: AnyRow): LaneChild[] => {
	if (row.rowKind === "fix") {
		return [{ key: `fix:${row.pr}`, name: "fix lane", sessionId: row.sessionId, state: "working", word: "working" }];
	}
	if (row.rowKind === "review") {
		return [
			{
				key: `review:${row.pr}`,
				name: "review lane",
				sessionId: row.sessionId,
				state: row.live ? "working" : "returned",
				word: row.live ? "working" : "returned",
			},
		];
	}
	if ((row.rowKind === "draft" || row.rowKind === "question") && row.sessionId !== null) {
		return [
			{ key: `lane:${row.pr}`, name: row.rowKind === "draft" ? "review lane" : "fix lane", sessionId: row.sessionId, state: "needs", word: "needs you" },
		];
	}
	if ((row.rowKind === "yours" || row.rowKind === "market" || row.rowKind === "draft" || row.rowKind === "question") && row.hand !== null) {
		return [{ key: `hand:${row.pr}`, name: "your hand", sessionId: row.hand.sessionId, state: "settled", word: "with you" }];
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

/** The fold chip in a line's facts: chevron · 'N stacked' / 'N inside'. */
function FoldChip({ count, word, open, onToggle }: { readonly count: number; readonly word: string; readonly open: boolean; readonly onToggle: () => void }) {
	return (
		<button
			type="button"
			aria-expanded={open}
			className="ml-2 inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-mono text-fact text-muted phone:hidden"
			onClick={(event) => {
				event.stopPropagation();
				onToggle();
			}}
		>
			<Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
			{count} {word}
		</button>
	);
}

/** The market row's second press (PR-07): Mute — "not for me" — files the
 *  PR under Muted until its head moves; on a muted row the press is Unmute.
 *  Lives in the hover slot beside the obligation's verb, never in its place:
 *  the verb stays what Brian owes. */
function MutePress({ row, controls }: { readonly row: MarketRow; readonly controls: Controls }) {
	const action = row.muted ? "unmute" : "mute";
	const key = controlKey(action, String(row.pr));
	const state = controls.state(key);
	return (
		<Press kind="quiet" size="sm" icon="archive" busy={state.busy === true} title={state.failure} onClick={() => controls.run(key, action, { pr: row.pr })}>
			{row.muted ? "Unmute" : "Mute"}
		</Press>
	);
}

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
	const facts = factsOf(row);
	/* The fold chip sits after the title, never in the truncating facts line
	   nor under the hover verb (ledger 144 a). */
	const chip =
		stacked > 0 || inside > 0 ? (
			<FoldChip
				count={stacked > 0 ? node.contains : inside}
				word={stacked > 0 ? "stacked" : "inside"}
				open={open}
				onToggle={() => onFold(row.pr)}
			/>
		) : undefined;
	const refusal = verb !== null && verb.kind !== "open" ? controls.state(ctaKey(verb, row.pr)).failure : undefined;
	const line = (
		<>
			<div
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
					age={ageOf(row)}
					byline={<PrAuthor author={row.head.author} onSelect={() => stage.open(prFilterKey({ authors: [row.head.author], statuses: [] }))} />}
					facts={facts}
					{...(chip === undefined ? {} : { chip })}
					working={workingRow(row)}
					verb={verb === null ? "Open" : verb.label}
					verbs={
						<span className="inline-flex items-center gap-1" onClick={(event) => event.stopPropagation()}>
							{row.rowKind === "market" ? <MutePress row={row} controls={controls} /> : null}
							<ExternalLink href={row.url} label={`#${row.pr} on GitHub`} className="inline-flex p-1 text-muted hover:text-ink">
								<Icon name="external" size={13} />
							</ExternalLink>
						</span>
					}
					onOpen={() => stage.open(key)}
					onVerb={() => {
						if (verb === null || verb.kind === "open") stage.open(key);
						else controls.run(ctaKey(verb, row.pr), verb.action, verb.input);
					}}
				/>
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
		needsYou: needsYouOrder(keep(on("needsYou"), "Needs you")),
		working: keep(on("working"), "Working"),
		yours: keep(filed("yours"), "Yours"),
		volunteers: keep(filed("volunteers"), "Volunteers"),
		/* Later reads fold by fold (ruling 5); each fold keeps the board's order. */
		later: keep(LATER_ORDER.flatMap((group) => filed("later", group)), "Later"),
	});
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

/** Reviewing and Fixing as the switches they are — each flip dispatches the
 *  context's own action — each with its fact beside it (ruling 14). Drawn
 *  under the header until R3 moves them into the header's right slot as
 *  pills; the status strip's other facts are gone (the read age is the
 *  subtitle's, the budget and the pilot's refusal are banner sentences). */
function StatusStrip({ board, controls }: { readonly board: PrsBoard; readonly controls: Controls }) {
	const flip = (name: "reviewing" | "fixing") => {
		const key = `switch:${name}`;
		const state = controls.state(key);
		const fact = switchFactOf(board, name);
		return (
			<span className="inline-flex items-center gap-2" data-switch={name}>
				<Switch label={name === "reviewing" ? "Reviewing" : "Fixing"} on={board.switches[name]} busy={state.busy === true} onFlip={(on) => controls.run(key, name, { on })} />
				{fact === null ? null : <span title={name === "reviewing" ? board.switchFacts.reviewing.wouldStart.map((pr) => `#${pr}`).join(", ") : undefined}>{fact}</span>}
				{state.failure === undefined ? null : <span className="text-note text-red">{state.failure}</span>}
			</span>
		);
	};
	return (
		<div role="status" aria-label="Pull request status" data-strip className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-3 py-[6px] font-mono text-fact text-faint">
			{flip("reviewing")}
			{flip("fixing")}
		</div>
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
			{stage.key?.startsWith("filters") ? <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-note"><button type="button" className="cursor-pointer border-0 bg-transparent text-muted hover:text-ink" onClick={() => stage.close()}>Pull requests</button><span className="text-faint">/ Filtered view</span></div> : null}
			<div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
				{draw === null ? null : <PrFilters value={filters} query={query} records={records} stage={stage} onChange={(next, text) => { setFilters(next); setQuery(text); }} initiallyOpen={stage.key === "filters"} />}
				<span className="flex-1" />
				<IconButton
					name="refresh"
					label="Refresh"
					size={14}
					disabled={refresh.busy === true}
					onClick={() => controls.run("refresh", "refresh", {})}
				/>
			</div>
			{draw === null ? null : <StatusStrip board={draw} controls={controls} />}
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
						   Filters bar carries the open count. */
						if (nodes.length === 0) return null;
						const open = filtering || !folded.has(id);
						return (
							<div key={id} data-plate={id}>
								<Plate label={PLATE_LABEL[id]} count={stackNodeCount(nodes)} open={open} onToggle={() => togglePlate(id)} className="sticky top-0 z-[1] bg-surface" />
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

/** The desk's state (dot + word) off the row, in the one language (h1). */
const deskStateOf = (row: AnyRow): { readonly state: LifeState; readonly word: string } => {
	if (row.rowKind === "review" && row.phase !== "running") return { state: "queued", word: "starting" };
	if (row.rowKind === "fix" || (row.rowKind === "review" && row.live)) return { state: "working", word: workingWord(row) };
	if (row.region === "your-call") return { state: "needs", word: "needs you" };
	if (handOf(row)) return { state: "settled", word: "with you" };
	return { state: "resting", word: row.rowKind === "review" ? "reviewed" : row.region };
};

const workingWord = (row: AnyRow): string => (row.rowKind === "fix" ? "fixing" : "reviewing");

/** A press the daemon runs (a Cta) as a quiet sm press; Stop fixing is the
 *  danger press (page 2). */
function CtaPress({ cta, pr, controls }: { readonly cta: Cta; readonly pr: number; readonly controls: Controls }) {
	const key = ctaKey(cta, pr);
	const state = controls.state(key);
	return (
		<Press
			kind={cta.kind === "stop-fixing" || cta.kind === "stop-hand" || cta.kind === "discard" ? "danger" : "quiet"}
			size="sm"
			disabled={state.busy === true}
			{...(state.failure === undefined ? {} : { title: state.failure })}
			onClick={() => controls.run(key, cta.action, cta.input)}
		>
			{state.busy === true ? `${cta.label}…` : cta.label}
		</Press>
	);
}

/** The desk's own presses: Stop fixing on a running fix, Dismiss on a
 *  returned review, Watch / Unwatch / Review / Watch again otherwise. A
 *  draft's presses are its foot; a question's is its answer. The auto-merge
 *  switch lives on the Land step. */
const headPresses = (row: AnyRow): Cta[] =>
	row.rowKind === "draft" || row.rowKind === "question"
		? []
		: row.rowKind === "yours"
			? row.ctas.filter((cta) => cta.kind !== "merge" && cta.kind !== "disarm")
			: row.ctas;

/* A fold moving through the step is the mark's first word: done is the kit's
   settled green, running its pulsing working mark in amber. */
const STEP_DOT: Readonly<Record<Exclude<StepView["state"], "hollow">, string>> = {
	done: "border-green bg-green",
	running: "border-amber bg-amber animate-working",
};

/* A hollow step wears its gate's temperature in the kit's tone colours — the
   row dot's own (StateDot: needs = amber, broken = red, settled = green) —
   so four identical circles never stand over a red CI, a conflict and three
   approvals (PR-05). None stays the faint hollow ring. */
const TONE_DOT: Readonly<Record<StepTone, string>> = {
	bad: "border-red bg-red",
	warn: "border-amber bg-amber",
	ok: "border-green bg-green",
	none: "border-faint bg-transparent",
};

const stepDot = (step: StepView): string => (step.state === "hollow" ? TONE_DOT[step.tone] : STEP_DOT[step.state]);

const STEP_FACT: Readonly<Record<NonNullable<StepView["facts"][number]["tone"]>, string>> = {
	positive: "text-green",
	warning: "text-amber",
	error: "text-red",
};

/** The step ledger (S1Desk): CI / Review / Rebase / Land, a 9px dot hollow
 *  / half / full, the facts beside each, the hand under the one moving. */
function Steps({ steps, land }: { readonly steps: readonly StepView[]; readonly land?: ReactNode }) {
	return (
		<div className="mt-[22px]">
			{steps.map((step) => (
				<div key={step.id} data-step={step.id} data-state={step.state} data-tone={step.tone} className="flex items-baseline gap-3 border-b border-line py-[7px]">
					<span className={cx("relative top-px inline-block size-[9px] flex-none rounded-full border-[1.5px]", stepDot(step))} />
					<span className="w-16 flex-none text-row-title font-semibold text-ink">{step.label}</span>
					<span className="flex min-w-0 flex-1 flex-col gap-1">
						<span className="text-ui leading-[1.4] text-muted">
							{step.facts.map((fact, index) => (
								<span key={`${fact.text}:${index}`} className={fact.tone === undefined ? undefined : STEP_FACT[fact.tone]}>
									{index === 0 ? "" : " · "}
									{fact.text}
								</span>
							))}
							{step.id === "land" && land !== undefined ? <span className="ml-[10px] inline-flex align-middle">{land}</span> : null}
						</span>
						{step.hand === null ? null : <span className="font-hand text-hand text-muted">{step.hand}</span>}
					</span>
				</div>
			))}
		</div>
	);
}

/** The desk's one line above the ledger (PR-05): what to do next, from the
 *  first failing gate — the ledger under it is the evidence. Brian's rows
 *  only; a market PR is not his to move. */
function NextLine({ next }: { readonly next: string | null }) {
	return next === null ? null : (
		<div data-next className="mt-[22px] flex items-baseline gap-2 text-ui text-ink">
			<span className="text-faint">Next</span>
			<span>{next}</span>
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

/** The report card (PR-06): the last fix report, the first card after the
 *  ledger — the verdict and the fold as its head, the worker's summary as
 *  prose, each question a row whose press seeds the composer under it, and
 *  the head it was checked at in the foot. Kept past the lane; Dismiss is
 *  the one way it leaves before the PR merges. */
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
		<section data-report={pr} aria-label={`Fix report for PR ${pr}`} className="mt-[22px] grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3">
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-row-title font-semibold text-ink">Report</span>
				<Chip tone={VERDICT_TONE[report.verdict]} mono={false}>
					{report.verdict}
				</Chip>
				<span className="font-mono text-fact text-muted">{report.fold}</span>
				<span className="flex-1" />
				<Press kind="ghost" size="sm" icon="x" disabled={state.busy === true} {...(state.failure === undefined ? {} : { title: state.failure })} onClick={() => controls.run(key, "dismiss-report", { pr })}>
					{state.busy === true ? "Dismiss…" : "Dismiss"}
				</Press>
			</div>
			<p className="whitespace-pre-wrap text-prose leading-[1.45] text-ink">{report.summary}</p>
			{report.questions.length === 0 ? null : (
				<ol aria-label="Questions from the worker" className="grid">
					{report.questions.map((question, index) => (
						<li key={index} data-question={index} className="flex items-baseline gap-2 border-t border-line py-2">
							<span className="w-4 flex-none font-mono text-fact text-faint">{index + 1}</span>
							<span className="min-w-0 flex-1 whitespace-pre-wrap text-prose text-ink">{question}</span>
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
   `Switch`, the one the status strip flips Reviewing and Fixing with. */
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
				<FirstMessage pr={row.pr} controls={controls} verb="Fix" />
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

/** The desk's fact chips (S1Desk): yours · changes requested · conflict ·
 *  N stacked — from the row's facts, never a sentence. */
const deskChips = (row: AnyRow): { readonly text: string; readonly tone: "neutral" | "amber" | "red" }[] => {
	const chips: { readonly text: string; readonly tone: "neutral" | "amber" | "red" }[] = [];
	if (row.rowKind === "yours") chips.push({ text: "yours", tone: "neutral" });
	if (row.rowKind === "draft" || row.rowKind === "question") chips.push({ text: row.rowKind === "draft" ? "draft review" : (row.questions?.length ? `${row.questions.length} question${row.questions.length === 1 ? "" : "s"}` : "needs your input"), tone: "amber" });
	for (const step of row.steps) {
		for (const fact of step.facts) {
			/* The Review step's fact reads 'changes requested · @who' (ledger 145). */
			if (fact.text === "CR requested changes") chips.push({ text: fact.text, tone: "amber" });
			if (/^changes requested\b/i.test(fact.text)) chips.push({ text: "changes requested", tone: "amber" });
			if (/conflict/i.test(fact.text)) chips.push({ text: "conflict", tone: "red" });
		}
	}
	if (row.stack !== null && row.stack !== undefined && row.stack.prs.length > 1) chips.push({ text: `${row.stack.prs.length - 1} related PR${row.stack.prs.length === 2 ? "" : "s"}`, tone: "neutral" });
	return chips.filter((chip, index, all) => all.findIndex((other) => other.text === chip.text) === index);
};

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
	const pr = Number(staged);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	const [menu, setMenu] = useState(false);
	/* The conversation's fold under the report card (PR-06), and the report
	   question Brian picked to answer through the composer — both this PR's. */
	const [talkOpen, setTalkOpen] = useState(false);
	const [asked, setAsked] = useState<{ readonly index: number; readonly text: string } | null>(null);
	/* The desk asks for its own PR's facts once, as it opens: `refresh` takes
	   the PR as its row hint (team.context.ts `refreshInput`), so the next
	   observation reads this PR sooner without running a whole tick. */
	useEffect(() => {
		if (Number.isFinite(pr)) void dispatchRef.current("refresh", { pr }).catch(() => {});
		setTalkOpen(false);
		setAsked(null);
	}, [pr]);
	const row = useMemo(() => (draw === null ? undefined : rowFor(draw, pr)), [draw, pr]);
	if (draw === null) return null;
	if (row === undefined) return <EmptyState icon="git">PR #{staged} is not on the board</EmptyState>;
	const watchCta = row.ctas.find((cta) => cta.action === "watch");
	const watchStarting = watchCta !== undefined && controls.state(ctaKey(watchCta, row.pr)).busy === true;
	const conversationId = sessionOf(row);
	const { state, word } = deskStateOf(row);
	const presses = headPresses(row);
	const [primary, ...more] = presses;
	const menuItems: MenuItem[] = [
		...more.map((cta): MenuItem => ({ label: cta.label, danger: cta.kind === "stop-fixing" || cta.kind === "stop-hand", onSelect: () => controls.run(ctaKey(cta, row.pr), cta.action, cta.input) })),
		{ label: "Copy PR number", onSelect: () => void navigator.clipboard?.writeText(`#${row.pr}`) },
		{ label: "Close", onSelect: () => stage.close() },
	];
	const branch = branchOf(row);
	/* Brian's rows carry a Next line (PR-05) and, when a worker reported on
	   the PR, its report (PR-06). A question row's report IS its answer form
	   (QuestionWork), so the card does not repeat it there. */
	const next = "next" in row ? row.next : null;
	const report = "fixReport" in row && row.rowKind !== "question" ? row.fixReport : null;
	/* With a report standing, the conversation folds under it — the outcome
	   first, the wall of tool calls on request. A live fix is the exception:
	   its transcript is the work, the report a prior fold's. */
	const folded = report !== null && row.rowKind !== "fix";
	const askedBlock = (): string | null =>
		asked === null ? null : `[tend selection]\n#${row.pr} question ${asked.index + 1} — ${asked.text}`;
	const ask = (question: string) => {
		setAsked({ index: report?.questions.indexOf(question) ?? 0, text: question });
		setTalkOpen(true);
	};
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
				{watchStarting || primary === undefined ? null : <CtaPress cta={primary} pr={row.pr} controls={controls} />}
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
					<div className="flex items-center gap-2">
						{deskChips(row).map((chip) => (
							<Chip key={chip.text} tone={chip.tone} mono={false}>
								{chip.text}
							</Chip>
						))}
					</div>
					<h1 className="mb-1 mt-[10px] text-[21px] font-semibold leading-[1.3] text-ink">
						<span className="mr-2 font-mono text-[15px] font-normal text-faint">#{row.pr}</span>
						{row.title}
					</h1>
					<div className="flex items-center gap-2 text-note text-muted">
						<span className="text-faint">Author</span>
						<PrAuthor author={row.head.author} onSelect={() => stage.open(prFilterKey({ authors: [row.head.author], statuses: [] }))} />
						<span>
							{row.head.waitingHours === null ? "" : ` · ${ageOf(row)}`}
							{branch === null ? "" : ` · ${branch} → main`}
						</span>
					</div>
					{watchStarting ? (
						<div data-watch-starting={row.pr} className="pt-8 text-center text-note text-muted">
							{watchCta?.label}…
						</div>
					) : (
						<>
							{row.rowKind === "question" ? <QuestionWork key={`${row.pr}:${row.question}`} row={row} controls={controls} /> : null}
							<NextLine next={next} />
							<Steps steps={row.rowKind === "question" ? row.steps.map((step) => ({ ...step, hand: null })) : row.steps} {...(row.rowKind === "yours" ? { land: <AutoMergeSwitch row={row} controls={controls} /> } : {})} />
							{report === null ? null : <ReportCard report={report} pr={row.pr} controls={controls} onAsk={ask} />}
							{row.rowKind === "draft" ? <DraftWork row={row} controls={controls} Conversation={Conversation} conversationId={conversationId} /> : null}
							{folded ? <Plate label="Conversation" open={talkOpen} onToggle={() => setTalkOpen((held) => !held)} className="mt-[22px] px-0" /> : null}
							{folded && !talkOpen ? null : row.rowKind === "review" && conversationId === null ? (
								<div role="status" className="mt-[22px] text-note text-muted">
									{row.phase === "running" ? "Connecting to the reviewer…" : "Starting the reviewer…"}
								</div>
							) : row.rowKind === "draft" || row.rowKind === "question" ? null : conversationId === null ? (
								<FirstMessage key={asked?.index ?? "blank"} pr={row.pr} controls={controls} verb={row.rowKind === "market" ? "Review" : "Fix"} {...(asked === null ? {} : { seed: `> ${asked.text}\n\n` })} />
							) : (
								<div className="mt-[22px] flex min-h-0 flex-1 flex-col">
									<Conversation key={conversationId} sessionId={conversationId} attach={askedBlock} {...(askedLead === null ? {} : { composerLead: askedLead })} />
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
 *  write, the press says what happens. The words ride the verb (B4): Fix
 *  hands them to the lane as Brian's instruction (`watch`), Review to the
 *  reviewer as its focus (`review`); a lane already live hears them instead
 *  of relaunching. Enter sends, ⇧Enter breaks the line. */
function FirstMessage({ pr, controls, verb, seed = "" }: { readonly pr: number; readonly controls: Controls; readonly verb: string; readonly seed?: string }) {
	/* A report question Brian picked arrives as the draft's first lines (PR-06). */
	const [draft, setDraft] = useState(seed);
	const action = verb === "Review" ? "review" : "watch";
	const key = `${action}:${pr}`;
	const state = controls.state(key);
	const busy = state.busy === true;
	const send = () => {
		const message = draft.trim();
		if (message === "" || busy) return;
		controls.run(key, action, { pr, instruction: message });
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
					onInput={(event) => setDraft((event.target as HTMLTextAreaElement).value)}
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
					<Press kind="primary" size="sm" icon="bolt" disabled={busy || draft.trim() === ""} onClick={send}>
						{busy ? `${verb}…` : verb}
					</Press>
				</div>
			</div>
			{state.failure === undefined ? null : <div className="text-note text-red">{state.failure}</div>}
		</div>
	);
}

export { presentPullRequests as present } from "./presentation";
