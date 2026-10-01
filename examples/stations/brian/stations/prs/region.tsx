import { useEffect, useMemo, useRef, useState } from "react";
import { Banner, controlKey, type Controls, cx, type DeskProps, EmptyState, Icon, IconButton, type IconName, LandingLegend, Plate, RegionActions, type RegionProps, Segmented, Suggestion, useIntents, useStationView } from "tend/kit";

import { countOf, flatten, laterCountsOf, pageOf, PLATES, type Node } from "./page";
import { matchesPrFilters, NO_PR_FILTERS, prFiltersFromKey, type PrFilters as FilterValue } from "./pr-filters";
import { PrFilters } from "./PrFilters";
import { MODES, PLATE_LABEL, prSearchRecords, readAgeWord, SWITCH_LABEL } from "./presentation";
import { PrDesk } from "./desk";
import { COLUMNS, Line } from "./line";
import { asDrawn, projectionOf, rowKey } from "./intents";
import type { WorkerCard } from "./lib/worker-delegation";
import type { LaterGroup, Plate as PlateId, PrsDraw, Row } from "./view";

/* The PAGE: the plates — Needs you · Working · Landed · Yours · Your drafts ·
   Volunteers · Later · Muted — each row filed by the view (`plate`), empty
   plates skipped, Later folded with its sub-counts inline; Landed holds the
   rows whose worker pushed or posted at this head, the reason on the row
   (land or hold, 2026-09-15); ONE line of 40px per row (PR lane density,
   2026-09-14) — `dot · #id · title · [N stacked] · Next · gate bar · age ·
   acts` — every column but the title fixed, so nothing moves between rows
   or under the pointer. Next is the gate's name in the legend's mono voice
   then the reason in ink (`Rebase  conflict with main`); the acts are the
   Draft switch pinned left, the lead press (84px, glyph pinned, word
   centred) and ⋯ pinned right. Under 1100px the words take two lines and
   the bar goes with its legend; under 640px the Draft switch goes too.
   Stacks fold as children (`line.tsx`); the desk is `desk.tsx`. The view
   decides; this file is kit pieces over it. */

const LATER_WORD: Readonly<Record<LaterGroup, string>> = { waiting: "waiting", "with-author": "with their author", drafts: "drafts", muted: "muted" };
const FOLDED_BY_DEFAULT: readonly PlateId[] = ["later", "muted"];

/* ——— the plates' fold state, remembered per station ——— */

const foldKey = (stationId: string): string => `tend.prs.${stationId}.plates.v5`;

const toggled = <T,>(held: ReadonlySet<T>, member: T): ReadonlySet<T> => {
	const next = new Set(held);
	if (next.has(member)) next.delete(member);
	else next.add(member);
	return next;
};

const readFolds = (stationId: string): ReadonlySet<PlateId> => {
	try {
		const raw = globalThis.localStorage?.getItem(foldKey(stationId));
		const parsed: unknown = raw === null || raw === undefined ? null : JSON.parse(raw);
		return new Set(Array.isArray(parsed) ? parsed.filter((id): id is PlateId => (PLATES as readonly string[]).includes(String(id))) : FOLDED_BY_DEFAULT);
	} catch {
		return new Set(FOLDED_BY_DEFAULT);
	}
};

const writeFolds = (stationId: string, folds: ReadonlySet<PlateId>): void => {
	try {
		globalThis.localStorage?.setItem(foldKey(stationId), JSON.stringify([...folds]));
	} catch {
		/* No storage here: the fold lives for the render. */
	}
};

const keep = (rows: readonly Row[], filters: FilterValue, query: string): Row[] =>
	rows.filter((row) => matchesPrFilters({
		number: row.number, title: row.title, author: row.author, status: PLATE_LABEL[row.plate], summary: row.headline,
		keywords: row.plate === "needsYou" && !row.isMine ? ["Asked you"] : [],
		fields: [{ label: "URL", value: row.url }, { label: "Branch", value: row.branch }],
	}, filters, query));

/** The page: the rows that match, filed onto their plates. Filtering happens before stacking: an unmatched root never leaks into a filtered view. */
export const screenOf = (draw: PrsDraw, query: string, filters: FilterValue = NO_PR_FILTERS) => pageOf(keep(draw.rows, filters, query));

const laterFactsOf = (nodes: readonly Node[]) => laterCountsOf(nodes).map(({ group, count }) => ({ word: LATER_WORD[group], count }));

/* The legend, once per plate whose rows carry a bar (R14): each gate's name
   over its own segment, in the bar column of the lines' own grid laid over
   the plate's head — and gone with the bars under 1100px. */
const carriesBars = (nodes: readonly Node[]): boolean => flatten(nodes).some((row) => row.isMine);

/* Each lane's mode is a rail: the lane's glyph and its word in the eyebrow
   voice, no pill border, no wash — so the name cannot read as a third
   option beside off · on (R11). On, the lane starts by itself and its
   worker decides whether the work lands or holds. */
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

/* Drafting the base of a stack offers to draft the PRs stacked on it (2026-09-16): the stack is one thing, whatever plates its members sit on, so the forest here is the store's edges over every row, never the page's. The other direction — drafting a child — offers nothing. */
type StackSuggestion = { readonly base: number; readonly stacked: readonly number[] };
/** Every PR stacked on the base, each followed by its own, in the stack's order; a base met twice is a loop and stops. */
const stackedOn = (base: number, rows: readonly Row[], seen: ReadonlySet<number> = new Set([base])): Row[] =>
	rows.filter((row) => row.parent === base && !seen.has(row.number)).flatMap((child) => [child, ...stackedOn(child.number, rows, new Set(seen).add(child.number))]);
/** The PRs of mine still ready for review stacked on the base, in the stack's own order. */
const readyStackedOn = (base: number, rows: readonly Row[]): number[] =>
	stackedOn(base, rows).filter((row) => row.isMine && !row.isDraft).map((row) => row.number);
/** A PR of mine that turned draft between two draws — the switch's flip, or GitHub's word — with PRs still ready stacked on it. */
const draftedStackOf = (before: readonly Row[], now: readonly Row[]): StackSuggestion | null => {
	const wasDraft = new Map(before.map((row) => [row.number, row.isDraft]));
	const drafted = now.filter((row) => row.isMine && row.isDraft && wasDraft.get(row.number) === false);
	return drafted.map((row) => ({ base: row.number, stacked: readyStackedOn(row.number, now) })).find((found) => found.stacked.length > 0) ?? null;
};
/** The offer stands while its base still reads draft: GitHub refusing the flip reverts the row, and the offer goes with it. */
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
	const [folded, setFolded] = useState<ReadonlySet<PlateId>>(() => readFolds(station.id));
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
	const filtering = query.trim() !== "" || filters.authors.length > 0 || filters.statuses.length > 0;
	const records = useMemo(() => (draw === null ? [] : prSearchRecords(draw.rows)), [draw]);
	const togglePlate = (id: PlateId) =>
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
					{PLATES.map((id) => {
						const nodes = screen[id];
						if (nodes.length === 0) return null;
						const open = filtering || !folded.has(id) || (id === "working" && shown.some((row) => row.pending));
						return (
							<div key={id} data-plate={id}>
								<div className="sticky top-0 z-[1] flex bg-surface">
									<Plate
										label={PLATE_LABEL[id]}
										count={countOf(nodes, id)}
										{...(id === "later" ? { facts: laterFactsOf(nodes) } : {})}
										open={open}
										onToggle={() => togglePlate(id)}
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
								{open && id === "muted" ? <p className="px-3 py-2 text-note text-muted">Muted PRs pause automatic work and stay out of the main list. Yours stay muted until you unmute; others return when their head changes. Pending reviews and questions still appear in Needs you.</p> : null}
								{open ? nodes.map((node) => <Line key={node.row.number} node={node} depth={0} controls={controls} stage={stage} folds={filtering ? new Set() : rowFolds} onFold={toggleRow} />) : null}
							</div>
						);
					})}
					{PLATES.every((id) => screen[id].length === 0) ? <EmptyState icon="git">{filtering ? "No pull requests match these filters" : "No pull requests"}</EmptyState> : null}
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
