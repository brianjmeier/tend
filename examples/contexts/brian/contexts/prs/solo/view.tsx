import { useEffect, useMemo, useState } from "react";
import {
	Banner,
	Chip,
	EmptyState,
	ExternalLink,
	Icon,
	IconButton,
	Loader,
	Plate,
	Press,
	PrRow,
	RegionActions,
	Row,
	type ContextPresenter,
	type DeskProps,
	type LifeState,
	type RegionProps,
} from "tend/kit";

import type { WorkerCard } from "./lib/worker-delegation";
import type { WorkerSummary } from "./lib/worker-delegation";
import type { SoloPrBoard, SoloPrWorkResult } from "./controller";

import { PrAuthor, PrFilters } from "../PrFilters";
import { matchesPrFilters, NO_PR_FILTERS, prFilterKey, prFiltersFromKey, prSearchCatalog, type PrFilters as FilterValue } from "../pr-filters";

type SoloProps = RegionProps<SoloPrBoard, WorkerCard>;
const recordsOf = (board: SoloPrBoard) => board.prs.map((pr) => ({ number: pr.number, title: pr.title, author: pr.author ?? "", status: pr.isDraft ? "Drafts" : "Open", summary: `CI ${pr.checks.state}`, fields: [{ label: "URL", value: pr.url }, { label: "Branch", value: pr.headRefName }, { label: "Base branch", value: pr.baseRefName }] }));

const record = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

/** The router uses this before handing a draw to the Personal PR view. */
export const isSoloPrsDraw = (draw: unknown): draw is SoloPrBoard =>
	record(draw) &&
		draw.kind === "solo" &&
		typeof draw.repository === "string" &&
		Array.isArray(draw.prs) &&
		record(draw.workers) &&
		Array.isArray(draw.workers.workers) &&
		record(draw.profile) &&
		draw.profile.id === "personal" &&
		typeof draw.profile.label === "string";

const life = (worker: WorkerSummary): LifeState => {
	switch (worker.state) {
		case "running": return "working";
		case "pending": return "queued";
		case "failed": return "broken";
		case "returned": return "returned";
		case "resting": return "resting";
		default: return "gone";
	}
};

const prWorkState = (lane: WorkerSummary | undefined, preparing: boolean) => {
	const pending = preparing && lane === undefined;
	return { pending, active: preparing || lane?.state === "pending" || lane?.state === "running", sessionId: lane?.sessionId ?? null };
};

const visibleLane = (worker: WorkerSummary): boolean =>
	worker.state !== "archived" && worker.state !== "departed";

const rootLane = (draw: SoloPrBoard, pr: number): WorkerSummary | undefined =>
	draw.workers.workers.find(
		(worker) =>
			worker.role === "frontline" &&
			visibleLane(worker) &&
			worker.origin.kind === "context" &&
			worker.origin.goal === `${draw.repository}#${pr}`,
	);

/** The root lane's live collaborators, including nested specialists. */
export const childLanesFor = (draw: SoloPrBoard, lane: WorkerSummary): WorkerSummary[] =>
	draw.workers.workers.filter(
		(worker) => worker.slot !== lane.slot && worker.root === lane.slot && visibleLane(worker),
	);

const laneWord = (worker: WorkerSummary): string =>
	worker.state === "pending" ? "Preparing" : worker.state;

const orphanLanes = (draw: SoloPrBoard): WorkerSummary[] => {
	const open = new Set(draw.prs.map((pr) => pr.number));
	return draw.workers.workers.filter(
		(worker) =>
			worker.role === "frontline" &&
			visibleLane(worker) &&
			worker.origin.kind === "context" &&
			worker.origin.goal.startsWith(`${draw.repository}#`) &&
			!open.has(Number(worker.origin.goal.slice(draw.repository.length + 1))),
	);
};

const laneLabel = (worker: WorkerSummary): string =>
	worker.origin.kind === "context"
		? `PR ${worker.origin.goal.slice(worker.origin.goal.lastIndexOf("#"))}`
		: worker.goal;

/** The row's lead (ruling 10; every press carries a glyph): Review & fix
 *  starts the lane, Open opens the one already on it, and while the lane
 *  is being prepared the press waits with the leaf. */
const soloLead = (active: boolean, openLane: (() => void) | undefined, run: () => void) => {
	if (!active) return <Press kind="quiet" size="sm" icon="bolt" onClick={run}>Review & fix</Press>;
	if (openLane === undefined) return <Press kind="quiet" size="sm" icon="external" busy disabled>Preparing</Press>;
	return <Press kind="quiet" size="sm" icon="external" onClick={openLane}>Open</Press>;
};

export default function SoloPrsView({ draw, dispatch, stage, filters: initialFilters = NO_PR_FILTERS }: SoloProps & { readonly filters?: FilterValue }) {
	const [filters, setFilters] = useState(initialFilters);
	const [query, setQuery] = useState("");
	const [preparing, setPreparing] = useState<ReadonlySet<number>>(new Set());
	const [failure, setFailure] = useState<{ message: string; retry?: () => void } | null>(null);
	const [refreshFailure, setRefreshFailure] = useState<string | null>(null);
	const board = draw !== null && isSoloPrsDraw(draw) ? draw : null;
	const lanes = useMemo(
		() => new Set(board?.workers.workers.map((worker) => worker.origin.kind === "context" ? worker.origin.goal : "") ?? []),
		[board],
	);
	useEffect(() => {
		if (board === null) return;
		setPreparing((held) => {
			const next = new Set([...held].filter((pr) => !lanes.has(`${board.repository}#${pr}`)));
			return next.size === held.size ? held : next;
		});
	}, [board, lanes]);

	if (board === null) {
		return <div aria-busy="true" className="flex items-center gap-2 px-3 py-4 text-note text-muted"><Loader size="sm" label="Loading pull requests" /> Loading pull requests</div>;
	}

	const records = recordsOf(board);
	const visible = new Set(records.filter((row) => matchesPrFilters(row, filters, query)).map((row) => row.number));
	const runWork = (pr: number) => {
		setFailure(null);
		setPreparing((held) => new Set(held).add(pr));
		void dispatch("work", { pr })
			.then((result) => {
				const launched = result as SoloPrWorkResult;
				if (launched.sessionId !== undefined) {
					setPreparing((held) => {
						const next = new Set(held);
						next.delete(pr);
						return next;
					});
					stage.openSession?.(launched.sessionId, "replace");
				}
			})
			.catch((error: unknown) => {
				setPreparing((held) => {
					const next = new Set(held);
					next.delete(pr);
					return next;
				});
				setFailure({
					message: error instanceof Error ? error.message : String(error),
					retry: () => runWork(pr),
				});
			});
	};
	const refresh = () => {
		setRefreshFailure(null);
		void dispatch("refresh", {}).catch((error: unknown) =>
			setRefreshFailure(error instanceof Error ? error.message : String(error)),
		);
	};
	const dismiss = (slot: string) => {
		setFailure(null);
		void dispatch("dismiss", { slot }).catch((error: unknown) =>
			setFailure({ message: error instanceof Error ? error.message : String(error) }),
		);
	};

	return (
		<>
			<RegionActions>
				<Chip tone="accent">Personal</Chip>
				<Chip mono>{board.repository}</Chip>
				<IconButton name="refresh" label="Refresh" size={14} onClick={refresh} />
			</RegionActions>
			<div className="border-b border-line px-3 py-2"><PrFilters value={filters} query={query} records={records} stage={stage} onChange={(next, text) => { setFilters(next); setQuery(text); }} initiallyOpen={stage.key === "filters"} /></div>
			<div className="px-2 pb-2 pt-[2px]">
				{board.error === undefined ? null : <Banner tone="lost" onRetry={refresh}>{board.error}</Banner>}
				{refreshFailure === null ? null : <Banner tone="lost" onRetry={refresh}>{refreshFailure}</Banner>}
				{failure === null ? null : <Banner tone="lost" {...(failure.retry === undefined ? {} : { onRetry: failure.retry })}>{failure.message}</Banner>}
				<Plate label="Open pull requests" count={visible.size} className="sticky top-0 z-[1] bg-surface" />
				{board.prs.filter((pr) => visible.has(pr.number)).map((pr) => {
					const lane = rootLane(board, pr.number);
					const { pending, active } = prWorkState(lane, preparing.has(pr.number));
					const openLane = lane?.sessionId === null || lane?.sessionId === undefined
						? undefined
						: () => stage.openSession?.(lane.sessionId!, "replace");
					const children = lane === undefined ? [] : childLanesFor(board, lane);
					return (
						<div key={pr.number}>
							<PrRow
								number={pr.number}
								title={pr.title}
								age=""
								byline={<PrAuthor author={pr.author ?? ""} onSelect={() => stage.open(prFilterKey({ authors: [pr.author ?? ""], statuses: [] }))} />}
								facts={[
									{ text: `CI ${pr.checks.state}`, tone: pr.checks.state === "failing" ? "amber" : "muted" },
									...(lane === undefined ? [] : [{ text: laneWord(lane), tone: lane.state === "running" ? "green" as const : "muted" as const }]),
								]}
								working={lane?.state === "running"}
								onOpen={() => stage.open(String(pr.number))}
								lead={soloLead(active, openLane, () => runWork(pr.number))}
								chip={
									<span className="ml-2 inline-flex" onClick={(event) => event.stopPropagation()}>
										<ExternalLink href={pr.url} label={`#${pr.number} on GitHub`} className="inline-flex items-center gap-1 text-note text-muted hover:text-ink"><Icon name="external" size={14} /> GitHub</ExternalLink>
									</span>
								}
								verbs={
									active || lane?.sessionId === null || lane?.sessionId === undefined ? undefined :
										<Press kind="quiet" size="sm" onClick={() => stage.openSession?.(lane.sessionId!, "replace")}>Open</Press>
								}
							/>
							{pending ? <div aria-busy="true" className="flex items-center gap-2 px-3 py-1 text-note text-muted"><Loader size="sm" label="Preparing" /> Preparing</div> : null}
							{lane?.outcome === undefined ? null : <div className="px-3 pb-2 text-note text-muted">{lane.outcome.summary}</div>}
							{lane?.failure === undefined ? null : <div className="flex items-center justify-between gap-2 px-3 pb-2"><Banner tone="lost">{lane.failure.message}</Banner><Press kind="danger" size="sm" onClick={() => dismiss(lane.slot)}>Dismiss</Press></div>}
							{children.map((child) => (
								<Row
									key={child.slot}
									name={child.goal}
									state={life(child)}
									word={laneWord(child)}
									age=""
									child
									{...(child.sessionId === null ? {} : { onOpen: () => stage.openSession?.(child.sessionId!, "replace") })}
								/>
							))}
						</div>
					);
				})}
				{visible.size === 0 ? <EmptyState icon="git">{board.prs.length === 0 ? "No open pull requests" : "No pull requests match these filters"}</EmptyState> : null}
				{orphanLanes(board).length === 0 ? null : <>
					<Plate label="Other PR sessions" count={orphanLanes(board).length} className="sticky top-0 z-[1] bg-surface" />
					{orphanLanes(board).map((lane) => (
						<Row
							key={lane.slot}
							name={laneLabel(lane)}
							state={life(lane)}
							word={laneWord(lane)}
							age=""
							{...(lane.outcome === undefined ? {} : { hand: lane.outcome.summary })}
							{...(lane.sessionId === null ? {} : { onOpen: () => stage.openSession?.(lane.sessionId!, "replace") })}
							verbs={lane.state !== "failed" ? undefined : <Press kind="danger" size="sm" onClick={() => dismiss(lane.slot)}>Dismiss</Press>}
						/>
					))}
				</>}
			</div>
		</>
	);
}

export const presentSoloPrs: ContextPresenter = ({ draw }) => {
	if (!isSoloPrsDraw(draw)) return {};
	const lanes = orphanLanes(draw);
	return {
		subtitle: `${draw.profile.label} · ${draw.repository}`,
		search: [
			...prSearchCatalog(recordsOf(draw), draw.repository),
			{ label: "Other PR sessions", rows: lanes.filter((lane) => lane.sessionId !== null).map((lane) => ({ id: `session:${lane.slot}`, title: laneLabel(lane), state: life(lane), target: { session: lane.sessionId! } })) },
		],
		navigation: {
			label: "Pull requests",
			rows: [
				...draw.prs.flatMap((pr) => {
					const lane = rootLane(draw, pr.number);
					return lane?.sessionId === null || lane?.sessionId === undefined
						? []
						: [{ id: `pr:${pr.number}`, title: `#${pr.number} ${pr.title}`, state: life(lane), target: { session: lane.sessionId } }];
				}),
				...lanes.filter((lane) => lane.sessionId !== null).map((lane) => ({ id: `session:${lane.slot}`, title: laneLabel(lane), state: life(lane), target: { session: lane.sessionId! } })),
			],
		},
		menu: [{ id: "refresh", label: "Refresh", action: "refresh", input: {} }],
	};
};


/** Selecting a search result reads the PR; work starts only from its explicit button. */
export function Desk(props: DeskProps<SoloPrBoard, WorkerCard>) {
	const { draw, staged, stage, dispatch } = props;
	const [failure, setFailure] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const filters = prFiltersFromKey(staged);
	const lane = draw === null ? undefined : rootLane(draw, Number(staged));
	useEffect(() => {
		if (lane?.state === "pending" || lane?.state === "running") setBusy(false);
	}, [lane?.state]);
	if (filters !== null) return <SoloPrsView {...props} filters={filters} />;
	if (draw === null) return null;
	const pr = draw.prs.find((row) => String(row.number) === staged);
	if (pr === undefined) return <EmptyState icon="git">This pull request is no longer on the board</EmptyState>;
	const workState = prWorkState(lane, busy);
	return <div className="mx-auto w-full max-w-[800px] px-5 py-6">
		<button type="button" className="mb-5 cursor-pointer border-0 bg-transparent text-note text-muted hover:text-ink" onClick={() => stage.close()}>← Pull requests</button>
		<h1 className="mb-3 text-[21px] font-semibold text-ink">#{pr.number} {pr.title}</h1>
		<div className="mb-5 flex items-center gap-2 text-note text-muted"><span>Author</span><PrAuthor author={pr.author ?? ""} onSelect={() => stage.open(prFilterKey({ authors: [pr.author ?? ""], statuses: [] }))} /></div>
		<dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-3 text-note text-muted">
			<dt>Status</dt><dd>{pr.isDraft ? "Draft" : pr.state.toLowerCase()}</dd>
			<dt>CI</dt><dd>{pr.checks.state}</dd>
			<dt>Branch</dt><dd>{pr.headRefName} → {pr.baseRefName}</dd>
		</dl>
		<div className="mt-6 flex items-center gap-3">
			<ExternalLink href={pr.url} label={`#${pr.number} on GitHub`}>GitHub ↗</ExternalLink>
			{workState.active ? <Press disabled={workState.sessionId === null} onClick={() => {
				if (workState.sessionId !== null) stage.openSession?.(workState.sessionId, "replace");
			}}>{workState.sessionId === null ? "Preparing" : "Open work"}</Press> : <Press onClick={() => {
				setBusy(true); setFailure(null);
				void dispatch("work", { pr: pr.number }).then((result) => {
					const work = result as SoloPrWorkResult;
					if (work.sessionId) { stage.openSession?.(work.sessionId, "replace"); setBusy(false); }
				}).catch((error: unknown) => { setFailure(error instanceof Error ? error.message : String(error)); setBusy(false); });
			}}>Review & fix</Press>}
			{!workState.active && workState.sessionId !== null ? <Press kind="quiet" onClick={() => stage.openSession?.(workState.sessionId!, "replace")}>Open work</Press> : null}
		</div>
		{failure === null ? null : <Banner tone="lost">{failure}</Banner>}
	</div>;
}
