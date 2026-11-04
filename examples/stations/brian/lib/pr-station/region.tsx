import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Banner, controlKey, type Controls, cx, type DeskProps, EMPTY_FILTER, EMPTY_STORED_FILTER, EmptyState, filterCommandCenter, FilterReadout, FiltersButton, FOCUS_RING, Icon, IconButton, type LifeState, matchFilter, narrowsItems, Press, RegionActions, type RegionProps, sessionOfKey, StateDot, Suggestion, Switch, useIntents, usePageFilter, useStationView } from "tend/kit";
import { projectCellKey } from "../projects";

import { toggled, useFolds } from "../folds";
import { ATTENTION_LABEL, type Attention, LIFE_OF_ATTENTION } from "../inbox";
import { isProjectCellOpen, projectFoldOf } from "../projects/group";
import { pageOf } from "./page";
import { prFiltersFromKey, type PrFilters as FilterValue, type PrSearchRecord } from "./pr-filters";
import { filterOfPrFilters, prsFilter } from "./pr-filter-adapter";
import { usePageFilterStore } from "../filter-kit";
import { LeadSlot } from "../lead-slot";
import { prSearchRecords, readAgeWord } from "./presentation";
import { PrDesk } from "./desk";
import { SessionBoardDesk } from "../session-board-desk";
import { ReviewerRuleLine, useReviewerRuleOpening } from "./reviewer-rule-view";
import { CELL, GRID, Line, ROW } from "./line";
import { asDrawn, projectionOf, rowKey } from "./intents";
import type { WorkerCard } from "../worker-delegation";
import type { Mode } from "./memory";
import type { PrsDraw, Row } from "./view";


const FOLDED_BY_DEFAULT: readonly Attention[] = ["idle"];
const NO_FOLDS: ReadonlySet<never> = new Set();

const recordOf = (row: Row): PrSearchRecord => ({
	number: row.number, title: row.title, author: row.author, status: row.plateLabel, summary: row.headline,
	...(row.project === null ? {} : { project: row.project.name }),
	keywords: row.state === "needs" && !row.isMine ? ["Asked you"] : [],
	fields: [{ label: "URL", value: row.url }, { label: "Branch", value: row.branch }],
});

const MATCHING = prsFilter([]);

type PrFiltering = { readonly keep: (rows: readonly Row[]) => Row[]; readonly active: boolean; readonly controls: ReactNode };
type PrsProps = RegionProps<PrsDraw, WorkerCard> & { readonly filters?: FilterValue };

export const screenOf = (draw: PrsDraw, text: string) =>
	pageOf(draw.rows.filter((row) => matchFilter(MATCHING, { ...EMPTY_FILTER, text }, recordOf(row))), draw.projects);

const RAIL: Readonly<Record<"reviewing" | "fixing", string>> = { reviewing: "Auto-review", fixing: "Auto-fix" };
function ModeRail({ draw, controls }: { readonly draw: PrsDraw; readonly controls: Controls }) {
	const { name, mode: drawnMode } = draw.switch;
	const key = `switch:${name}`;
	const state = controls.state(key);
	const [asked, setAsked] = useState<Mode | null>(null);
	useEffect(() => {
		if (asked === drawnMode || state.failure !== undefined) setAsked(null);
	}, [asked, drawnMode, state.failure]);
	return (
		<span data-switch={name} className="inline-flex h-7 items-center gap-2 whitespace-nowrap text-note">
			<Switch
				label={RAIL[name]}
				labelClassName="text-note text-muted"
				on={(asked ?? drawnMode) === "on"}
				onFlip={(on) => {
					const mode: Mode = on ? "on" : "off";
					setAsked(mode);
					controls.run(key, name, { mode });
				}}
			/>
			{state.failure === undefined ? null : <span className="text-note text-red">{state.failure}</span>}
		</span>
	);
}

const HEADER = cx(ROW, "mb-1 h-7 cursor-pointer items-center rounded-press border-0 bg-transparent p-0 text-left text-meta font-medium text-muted hover:bg-hover", FOCUS_RING);

function GroupHeader({ label, count, open, onToggle, first, dot }: { readonly label: string; readonly count: number; readonly open: boolean; readonly onToggle: () => void; readonly first: boolean; readonly dot: LifeState | null }) {
	return (
		<button type="button" aria-expanded={open} className={cx(HEADER, first ? "mt-0" : "mt-3")} onClick={onToggle}>
			<span className={cx(CELL.dot, "text-faint")}><Icon name={open ? "chevron_d" : "chevron_r"} size={12} /></span>
			{dot === null ? null : <span className={cx(CELL.num, "flex justify-self-end")}><StateDot state={dot} /></span>}
			<span className={cx(dot === null ? CELL.below : CELL.label, "flex min-w-0 items-center gap-2")}>
				<span className="truncate">{label}</span>
				<span className="font-mono text-fact font-normal text-faint">{count}</span>
			</span>
		</button>
	);
}

type StackSuggestion = { readonly base: number; readonly stacked: readonly number[] };
const stackedOn = (base: number, rows: readonly Row[], seen: ReadonlySet<number> = new Set([base])): Row[] =>
	rows.filter((row) => row.parent === base && !seen.has(row.number)).flatMap((child) => [child, ...stackedOn(child.number, rows, new Set(seen).add(child.number))]);
const readyStackedOn = (base: number, rows: readonly Row[]): number[] =>
	stackedOn(base, rows).filter((row) => row.isMine && !row.isDraft).map((row) => row.number);
const draftedStackOf = (before: readonly Row[], now: readonly Row[]): StackSuggestion | null => {
	const wasDraft = new Map(before.map((row) => [row.number, row.isDraft]));
	const drafted = now.filter((row) => row.isMine && row.isDraft && wasDraft.get(row.number) === false);
	return drafted.map((row) => ({ base: row.number, stacked: readyStackedOn(row.number, now) })).find((found) => found.stacked.length > 0) ?? null;
};
const stillDrafted = (offer: StackSuggestion | null, rows: readonly Row[]): StackSuggestion | null =>
	offer !== null && rows.some((row) => row.number === offer.base && row.isDraft) ? offer : null;
const stackedWord = (count: number): string => (count === 1 ? "the PR" : `the ${count} PRs`);

const readWord = (ms: number | null): string => (ms === null ? "not read yet" : `read ${readAgeWord(ms)}`);

export default function PrsView(props: PrsProps) {
	const { draw, stage } = props;
	const store = usePageFilterStore(stage);
	const override = props.filters === undefined ? null : filterOfPrFilters(props.filters);
	const filter = usePageFilter(store, useStationView().id, { seed: EMPTY_STORED_FILTER, override });
	const records = useMemo(() => (draw === null ? [] : prSearchRecords(draw.rows, draw.projects)), [draw]);
	const adapter = useMemo(() => prsFilter(records), [records]);
	const current = filter.stored.current;
	const kept = useCallback((rows: readonly Row[]) => rows.filter((row) => matchFilter(adapter, current, recordOf(row))), [adapter, current]);
	const modeOf = () => filterCommandCenter(adapter, filter.stored, filter.change);
	const latestMode = useRef(modeOf);
	latestMode.current = modeOf;
	const dispose = useRef<(() => void) | undefined>(undefined);
	const open = () => {
		dispose.current?.();
		dispose.current = stage.openCommandCenter?.(latestMode.current());
	};
	const { registerCommandCenter } = stage;
	useEffect(() => registerCommandCenter?.(() => latestMode.current()), [registerCommandCenter]);
	useEffect(() => {
		if (stage.key === "filters" && filter.ready) open();
	}, [filter.ready]);
	useEffect(() => () => dispose.current?.(), []);
	const controls = <span className="flex min-w-0 flex-wrap items-center gap-2">
		<FiltersButton adapter={adapter} stored={filter.stored} onOpen={open} disabled={stage.openCommandCenter === undefined} />
		<FilterReadout adapter={adapter} filter={filter} />
	</span>;
	return <PrsPage {...props} filtering={{ keep: kept, active: narrowsItems(current), controls }} />;
}

function PrsPage({ draw, sessions, dispatch, stage, filtering }: PrsProps & { readonly filtering: PrFiltering }) {
	const station = useStationView();
	const drawn = draw?.rows ?? [];
	const intents = useIntents({ identity: `${station.id}:${draw?.repository}`, rows: drawn, keyOf: rowKey, dispatch, projectionOf: projectionOf(drawn) });
	const shown = asDrawn(intents.rows);
	const controls = intents.controls;
	useReviewerRuleOpening(stage, draw?.projects ?? [], controls);
	const [folded, toggleTier] = useFolds(`tend.prs.${station.id}.tiers.v1`, FOLDED_BY_DEFAULT);
	const [projectFolds, toggleProject] = useFolds<string>(`tend.prs.${station.id}.projects.v1`);
	const [rowFolds, setRowFolds] = useState<ReadonlySet<number>>(new Set());
	const drawnRows = useRef(shown);
	const [suggestion, setSuggestion] = useState<StackSuggestion | null>(null);
	useEffect(() => {
		const found = draftedStackOf(drawnRows.current, shown);
		drawnRows.current = shown;
		setSuggestion((held) => found ?? stillDrafted(held, shown));
	}, [shown]);
	const draftStack = (stack: StackSuggestion) => {
		stack.stacked.forEach((number) => controls.run(controlKey("set-draft", String(number)), "set-draft", { pr: number, draft: true }));
	};
	const screen = useMemo(() => (draw === null ? null : pageOf(filtering.keep(shown), draw.projects)), [draw, filtering.keep, shown]);
	const refresh = controls.state("refresh");
	const isFiltering = filtering.active;
	const toggleRow = (pr: number) => setRowFolds((held) => toggled(held, pr));
	if (draw !== null && draw.unreadable !== null) return <EmptyState icon="git">{draw.unreadable}</EmptyState>;
	return (
		<>
			{draw === null ? null : (
				<RegionActions>
					{filtering.controls}
					<span data-modes="" className="inline-flex flex-wrap items-center gap-x-6 gap-y-1">
						<ModeRail draw={draw} controls={controls} />
					</span>
					<IconButton
						name="refresh"
						label="Refresh"
						size={14}
						title={draw.restingUntil === null ? readWord(draw.readAge) : `${readWord(draw.readAge)} — GitHub asked us to rest until ${new Date(draw.restingUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
						{...(draw.restingUntil === null ? {} : { className: "text-amber" })}
						onClick={() => controls.run("refresh", "refresh", {})}
					/>
				</RegionActions>
			)}
			{suggestion === null ? null : (
				<Suggestion action={{ label: "Draft all", icon: "git", onPress: () => draftStack(suggestion) }} onDismiss={() => setSuggestion(null)}>
					Draft {stackedWord(suggestion.stacked.length)} stacked on #{suggestion.base} too?
				</Suggestion>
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
				<div data-pr-grid="" className={cx("@container/prs px-2 pb-2 pt-[2px] phone:px-0 phone:pt-0", GRID)}>
					<div className="col-span-full">
						<LeadSlot dispatch={dispatch} stage={stage} sessions={sessions} refKind={draw.lead.ref} label={draw.lead.name} />
						{draw.switch.name === "fixing" ? <ReviewerRuleLine rule={draw.reviewerRule ?? null} controls={controls} /> : null}
						{refresh.failure === undefined ? null : (
							<Banner tone="lost" onRetry={() => controls.run("refresh", "refresh", {})}>
								{refresh.failure}
							</Banner>
						)}
					</div>
					{screen.tiers.length === 0 ? null : (
						<div data-columns="" aria-hidden="true" className={cx(ROW, "sticky top-0 z-[2] h-7 items-center overflow-hidden whitespace-nowrap bg-surface text-fact text-faint @max-[1100px]/prs:hidden")}>
							<span className={CELL.title}>Pull request</span>
							<span className={CELL.status}>Status</span>
							<span className={cx(CELL.age, "text-right")}>Age</span>
						</div>
					)}
					{screen.tiers.map(({ attention: id, count, cells }, place) => {
						const open = isFiltering || !folded.has(id) || (id === "running" && shown.some((row) => row.pending));
						const folds = isFiltering ? NO_FOLDS : projectFolds;
						return (
							<div key={id} data-tier={id} className={ROW}>
								<div className={cx(ROW, "sticky top-7 z-[1] bg-surface @max-[1100px]/prs:top-0")}>
									<GroupHeader label={ATTENTION_LABEL[id]} count={count} open={open} onToggle={() => toggleTier(id)} first={place === 0} dot={null} />
								</div>
								{open ? cells.map((cell, at) => {
									const lines = cell.rows.map(({ item: node }) => <Line key={node.row.number} node={node} depth={0} project={cell.headed ? null : cell.project} controls={controls} stage={stage} folds={isFiltering ? NO_FOLDS : rowFolds} onFold={toggleRow} />);
									const fold = projectFoldOf(id, cell);
									if (fold === null || !cell.headed) return <Fragment key={projectCellKey(cell, at)}>{lines}</Fragment>;
									const isOpen = isProjectCellOpen(id, cell, folds);
									return (
										<div key={projectCellKey(cell, at)} data-project={cell.project.id} className={ROW}>
											<GroupHeader label={cell.project.name} count={cell.rows.length} open={isOpen} onToggle={() => toggleProject(fold)} first={false} dot={LIFE_OF_ATTENTION[cell.rows[0]!.attention]} />
											{isOpen ? lines : null}
										</div>
									);
								}) : null}
							</div>
						);
					})}
					{screen.tiers.length === 0 ? <div className="col-span-full"><EmptyState icon="git">{isFiltering ? "No pull requests match these filters" : "No pull requests"}</EmptyState></div> : null}
				</div>
			)}
		</>
	);
}

function SessionDesk({ id, Conversation, Boards, rememberDesk, stage }: { readonly id: string; readonly Conversation: DeskProps["Conversation"]; readonly Boards: DeskProps["Boards"]; readonly rememberDesk: DeskProps["rememberDesk"]; readonly stage: DeskProps["stage"] }) {
	const board = useStationView();
	const session = board.sessions.find((candidate) => candidate.id === id);
	if (session === undefined) {
		return (
			<EmptyState icon="users" verb={<Press kind="quiet" size="sm" onClick={() => stage.close()}>Back to the board</Press>}>
				This worker is no longer on the board
			</EmptyState>
		);
	}
	return <SessionBoardDesk session={session} label={session.displayName} head={null} Conversation={Conversation} Boards={Boards} rememberDesk={rememberDesk} />;
}

export function Desk(props: DeskProps<PrsDraw, WorkerCard>) {
	const staged = sessionOfKey(props.staged);
	if (staged !== null) return <SessionDesk id={staged} Conversation={props.Conversation} Boards={props.Boards} rememberDesk={props.rememberDesk} stage={props.stage} />;
	const filters = prFiltersFromKey(props.staged);
	return filters === null ? <PrDesk {...props} /> : <PrsView {...props} filters={filters} />;
}

export { presentPullRequests as present } from "./presentation";
