import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Banner, controlKey, type Controls, cx, type DeskProps, EmptyState, Icon, IconButton, type IconName, LandingLegend, Plate, Press, RegionActions, type RegionProps, type RegionStage, Segmented, Suggestion, useIntents, useStationView } from "tend/kit";

import { ATTENTION_LABEL, ATTENTION_ORDER, type Attention } from "./lib/inbox";
import { flatten, pageOf, type Node } from "./page";
import { matchesPrFilters, NO_PR_FILTERS, prFiltersFromKey, type PrFilters as FilterValue } from "./pr-filters";
import { PrFilters } from "./PrFilters";
import { MODES, PLATE_WORD, prSearchRecords, readAgeWord, SWITCH_LABEL } from "./presentation";
import { PrDesk } from "./desk";
import { COLUMNS, Line } from "./line";
import { asDrawn, projectionOf, rowKey } from "./intents";
import type { WorkerCard } from "./lib/worker-delegation";
import type { PrsDraw, Row } from "./view";


const FOLDED_BY_DEFAULT: readonly Attention[] = ["idle"];


const foldKey = (stationId: string): string => `tend.prs.${stationId}.tiers.v1`;

const toggled = <T,>(held: ReadonlySet<T>, member: T): ReadonlySet<T> => {
	const next = new Set(held);
	if (next.has(member)) next.delete(member);
	else next.add(member);
	return next;
};

const readFolds = (stationId: string): ReadonlySet<Attention> => {
	try {
		const raw = globalThis.localStorage?.getItem(foldKey(stationId));
		const parsed: unknown = raw === null || raw === undefined ? null : JSON.parse(raw);
		return new Set(Array.isArray(parsed) ? parsed.filter((id): id is Attention => (ATTENTION_ORDER as readonly string[]).includes(String(id))) : FOLDED_BY_DEFAULT);
	} catch {
		return new Set(FOLDED_BY_DEFAULT);
	}
};

const writeFolds = (stationId: string, folds: ReadonlySet<Attention>): void => {
	try {
		globalThis.localStorage?.setItem(foldKey(stationId), JSON.stringify([...folds]));
	} catch {
	}
};

const keep = (rows: readonly Row[], filters: FilterValue, query: string): Row[] =>
	rows.filter((row) => matchesPrFilters({
		number: row.number, title: row.title, author: row.author, status: PLATE_WORD[row.plate], summary: row.headline,
		...(row.project === null ? {} : { project: row.project.name }),
		keywords: row.plate === "needsYou" && !row.isMine ? ["Asked you"] : [],
		fields: [{ label: "URL", value: row.url }, { label: "Branch", value: row.branch }],
	}, filters, query));

export const screenOf = (draw: PrsDraw, query: string, filters: FilterValue = NO_PR_FILTERS) => pageOf(keep(draw.rows, filters, query), draw.projects);

const carriesBars = (nodes: readonly Node[]): boolean => flatten(nodes).some((row) => row.isMine);

const RAIL: Readonly<Record<"reviewing" | "fixing", { readonly word: string; readonly icon: IconName }>> = {
	reviewing: { word: "Review", icon: "eye" },
	fixing: { word: "Fix", icon: "bolt" },
};
function ModeRail({ draw, name, controls }: { readonly draw: PrsDraw; readonly name: "reviewing" | "fixing"; readonly controls: Controls }) {
	const key = `switch:${name}`;
	const state = controls.state(key);
	const rail = RAIL[name];
	return (
		<span data-switch={name} className="inline-flex h-7 items-center gap-2 whitespace-nowrap text-note">
			<span data-rail-name="" className="inline-flex items-center gap-[6px] text-eyebrow uppercase text-muted">
				<Icon name={rail.icon} size={14} />
				{rail.word}
			</span>
			<Segmented label={SWITCH_LABEL[name]} value={draw.switches[name]} options={MODES} onChange={(mode) => controls.run(key, name, { mode })} />
			{state.failure === undefined ? null : <span className="text-note text-red">{state.failure}</span>}
		</span>
	);
}

function Lead({ controls, stage }: { readonly controls: Controls; readonly stage: RegionStage }) {
	const state = controls.state("lead");
	const opening = (answer: object): string => {
		const { sessionId } = answer as { sessionId?: unknown };
		if (typeof sessionId === "string") stage.openSession?.(sessionId, "beside");
		return "";
	};
	return (
		<span data-lead="" className="inline-flex items-center gap-2 whitespace-nowrap">
			<Press kind="quiet" size="sm" icon="sparkles" busy={state.busy === true} title="Talk through every PR with one agent, beside the page" onClick={() => controls.run("lead", "lead", {}, opening)}>
				PRs lead
			</Press>
			{state.failure === undefined ? null : <span role="alert" className="text-note text-red">{state.failure}</span>}
		</span>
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

export default function PrsView({ draw, dispatch, stage, filters: initialFilters = NO_PR_FILTERS }: RegionProps<PrsDraw, WorkerCard> & { readonly filters?: FilterValue }) {
	const [filters, setFilters] = useState(initialFilters);
	const station = useStationView();
	const drawn = draw?.rows ?? [];
	const intents = useIntents({ identity: `${station.id}:${draw?.repository}`, rows: drawn, keyOf: rowKey, dispatch, projectionOf: projectionOf(drawn) });
	const shown = asDrawn(intents.rows);
	const controls = intents.controls;
	const [query, setQuery] = useState("");
	const [folded, setFolded] = useState<ReadonlySet<Attention>>(() => readFolds(station.id));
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
	const screen = useMemo(() => (draw === null ? null : screenOf({ ...draw, rows: shown }, query, filters)), [draw, query, filters, shown]);
	const refresh = controls.state("refresh");
	const filtering = query.trim() !== "" || filters.authors.length > 0 || filters.statuses.length > 0 || (filters.projects?.length ?? 0) > 0;
	const records = useMemo(() => (draw === null ? [] : prSearchRecords(draw.rows, draw.projects)), [draw]);
	const toggleTier = (id: Attention) =>
		setFolded((held) => {
			const next = toggled(held, id);
			writeFolds(station.id, next);
			return next;
		});
	const toggleRow = (pr: number) => setRowFolds((held) => toggled(held, pr));
	return (
		<>
			{draw === null ? null : (
				<RegionActions>
					<PrFilters value={filters} query={query} records={records} stage={stage} onChange={(next, text) => { setFilters(next); setQuery(text); }} initiallyOpen={stage.key === "filters"} />
					<ModeRail draw={draw} name="reviewing" controls={controls} />
					<ModeRail draw={draw} name="fixing" controls={controls} />
					<Lead controls={controls} stage={stage} />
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
				<div className="@container/prs px-2 pb-2 pt-[2px] phone:px-0 phone:pt-0">
					{refresh.failure === undefined ? null : (
						<Banner tone="lost" onRetry={() => controls.run("refresh", "refresh", {})}>
							{refresh.failure}
						</Banner>
					)}
					{screen.tiers.map(({ attention: id, count, cells }) => {
						const nodes = cells.flatMap((cell) => cell.rows.map((filed) => filed.item));
						const open = filtering || !folded.has(id) || (id === "running" && shown.some((row) => row.pending));
						return (
							<div key={id} data-tier={id}>
								<div className="sticky top-0 z-[1] flex bg-surface">
									<Plate
										label={ATTENTION_LABEL[id]}
										count={count}
										open={open}
										onToggle={() => toggleTier(id)}
										className="min-w-0 flex-1"
									/>
									{open && carriesBars(nodes) ? (
										<div className="pointer-events-none absolute inset-x-0 bottom-0 @max-[1100px]/prs:hidden">
											<div className={cx(COLUMNS, "h-7 items-center")}>
												<span className="col-start-5 inline-flex h-7 items-center"><LandingLegend /></span>
											</div>
										</div>
									) : null}
								</div>
								{open ? cells.map((cell) => {
									const lines = cell.rows.map(({ item: node }) => <Line key={node.row.number} node={node} depth={0} project={cell.headed ? null : cell.project} controls={controls} stage={stage} folds={filtering ? new Set() : rowFolds} onFold={toggleRow} />);
									return cell.headed && cell.project !== null ? (
										<div key={cell.project.id} data-project={cell.project.id}>
											<div className="px-[10px] pb-1 pt-2 text-eyebrow uppercase text-muted">{cell.project.name}</div>
											{lines}
										</div>
									) : <Fragment key={cell.project?.id ?? ""}>{lines}</Fragment>;
								}) : null}
							</div>
						);
					})}
					{screen.tiers.length === 0 ? <EmptyState icon="git">{filtering ? "No pull requests match these filters" : "No pull requests"}</EmptyState> : null}
				</div>
			)}
		</>
	);
}

export function Desk(props: DeskProps<PrsDraw, WorkerCard>) {
	const filters = prFiltersFromKey(props.staged);
	return filters === null ? <PrDesk {...props} /> : <PrsView {...props} filters={filters} />;
}

export { presentPullRequests as present } from "./presentation";
