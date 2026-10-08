import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import {
	Banner,
	CarryGhost,
	type CarryZone,
	Chip,
	controlKey,
	type Controls,
	cx,
	type DeskProps,
	DropLine,
	EmptyState,
	Icon,
	IconButton,
	Plate,
	Press,
	RegionActions,
	type RegionProps,
	Segmented,
	StateDot,
	useCarry,
	useStationView,
	useControls,
	useScreen,
} from "tend/kit";

import { backlogCommandCenter, type Folds } from "./command-center";
import { TicketDesk } from "./desk";
import { ColumnHeaders, Line, PhoneLine, type Keys } from "./line";
import { countOf, flatten, nodesOf, pageOf, PLATES, type Node } from "./page";
import { filterChipsOf, MODES, PLATE_LABEL, projectOfFilterKey, RAIL, readAgeWord, STATUS_OF_PLATE, ticketName, type BacklogDrawLike, type DrawnRow, type FilterChip } from "./presentation";
import { bandOfDrop, stepOf, type Banded } from "./priority";
import { intentOf, writesOfDrop } from "./sorting";
import { dispatchOn, openingBeside, useHands, type Hands } from "./verbs";
import type { Plate as PlateId } from "./view";


const FOLDED_BY_DEFAULT: readonly PlateId[] = ["later", "notNow"];


const foldKey = (stationId: string): string => `tend.backlog.${stationId}.plates.v1`;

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
	}
};


function FilterReadout({ draw }: { readonly draw: BacklogDrawLike }) {
	const readout = filterChipsOf(draw.filter);
	const chip = (entry: FilterChip, index: number) => (
		<Chip key={`${entry.facet}:${index}`} mono={false} className="gap-1" data-facet={entry.facet}>
			{entry.facet === "assignee" ? <Icon name="users" size={11} /> : null}
			{entry.text}
			{entry.faint === undefined ? null : <span className="text-faint">{entry.faint}</span>}
		</Chip>
	);
	return (
		<span aria-label="Applied filters" data-filter-readout="" className="flex flex-wrap items-center gap-1 px-[18px] pt-2 text-note text-muted phone:px-4">
			{readout.groups.map((group, index) => (
				<span key={index} className="inline-flex items-center gap-1">
					{index > 0 ? <span className="text-faint">or</span> : null}
					{group.map(chip)}
				</span>
			))}
			{readout.hidden > 0 ? <Chip mono={false}>+{readout.hidden}</Chip> : null}
			<span data-filter-standing="" className={cx("font-mono text-fact", readout.standing === "edited" ? "text-amber" : "text-faint")}>{readout.standing}</span>
			{readout.listed === null ? null : <span data-filter-cost="" className="font-mono text-fact text-faint">{readout.listed}</span>}
		</span>
	);
}

function ModeRail({ draw, name, controls }: { readonly draw: BacklogDrawLike; readonly name: "speccing" | "starting"; readonly controls: Controls }) {
	const key = `switch:${name}`;
	const state = controls.state(key);
	const rail = RAIL[name];
	return (
		<span data-switch={name} className="inline-flex h-7 items-center gap-2 whitespace-nowrap text-note">
			<span data-rail-name="" className="inline-flex items-center gap-[6px] text-eyebrow uppercase text-muted">
				<Icon name={rail.icon} size={14} />
				{rail.word}
			</span>
			<Segmented label={rail.label} value={draw.switches[name]} options={MODES} onChange={(mode) => controls.run(key, "setSwitch", { name, mode })} />
			{state.failure === undefined ? null : <span className="text-note text-red">{state.failure}</span>}
		</span>
	);
}

function NewTicket({ controls, hands }: { readonly controls: Controls; readonly hands: Hands }) {
	const state = controls.state("newTicket");
	return (
		<span data-new-ticket="" className="inline-flex items-center gap-2 whitespace-nowrap">
			<Press kind="quiet" size="sm" icon="plus" busy={state.busy === true} title="Spec a new ticket with an agent, beside the page" onClick={() => controls.run("newTicket", "newTicket", {}, openingBeside(hands))}>
				New ticket
			</Press>
			{state.failure === undefined ? null : <span role="alert" className="text-note text-red">{state.failure}</span>}
		</span>
	);
}

const readStandingOf = (ms: number | null): string => (ms === null ? "not read yet" : `read ${readAgeWord(ms)}`);

const hasOwnKey = (event: ReactKeyboardEvent<HTMLElement>): boolean => event.target === event.currentTarget;

const toggled = <T,>(held: ReadonlySet<T>, member: T): Set<T> => {
	const next = new Set(held);
	if (next.has(member)) next.delete(member);
	else next.add(member);
	return next;
};

export default function BacklogView({ draw, dispatch, stage, filtersOpen = false, project = null }: RegionProps<BacklogDrawLike> & { readonly filtersOpen?: boolean; readonly project?: string | null }) {
	const station = useStationView();
	const screen = useScreen();
	const controls = useControls(dispatch);
	const [folded, setFolded] = useState<ReadonlySet<PlateId>>(() => readFolds(station.id));
	const [rowFolds, setRowFolds] = useState<ReadonlySet<string>>(new Set());
	const [focused, setFocused] = useState<string | null>(null);
	const rows = draw?.rows ?? [];
	const drawn = useMemo(() => (draw === null ? null : pageOf([...draw.rows], draw.projects)), [draw]);
	const lastDrawn = useRef(drawn);
	if (drawn !== null) lastDrawn.current = drawn;
	const screenOf = lastDrawn.current;
	const refresh = controls.state("refresh");
	const hands = useHands(stage);
	const rowById = (id: string): DrawnRow | undefined => rows.find((row) => row.id === id);
	const togglePlate = (id: PlateId) =>
		setFolded((held) => {
			const next = toggled(held, id);
			writeFolds(station.id, next);
			return next;
		});
	const toggleRow = (id: string) => setRowFolds((held) => toggled(held, id));

	const zones: readonly CarryZone[] = useMemo(
		() => (screenOf === null ? [] : PLATES.map((plate) => ({ zone: plate, label: PLATE_LABEL[plate], keys: flatten(nodesOf(screenOf[plate])).map((row) => row.id) }))),
		[screenOf],
	);
	const placesOf = (zone: PlateId, carried: string): Banded[] => (zones.find((candidate) => candidate.zone === zone)?.keys ?? []).filter((key) => key !== carried).map((key) => rowById(key)).filter((row): row is DrawnRow => row !== undefined);
	const carry = useCarry({
		zones,
		enabled: screen.kind !== "phone",
		onDrop: ({ key, from, to, before }) => {
			const row = rowById(key);
			if (row === undefined) return;
			const target = to as PlateId;
			const band = target === "notNow" ? null : bandOfDrop(placesOf(target, key), before, row.priority);
			const dispatch = dispatchOn(controls, key);
			for (const write of writesOfDrop(row, from as PlateId, target, band)) dispatch(write.action, write.input);
		},
	});
	const inHand = carry.carried;
	const carried = inHand === null ? undefined : rowById(inHand.key);
	const intent = (() => {
		if (inHand === null || carried === undefined || carry.target === null) return "";
		const zone = carry.target.zone as PlateId;
		const places = placesOf(zone, carried.id);
		return intentOf(carried, inHand.from as PlateId, zone, places, places[carry.target.index]?.id ?? null);
	})();

	const roving = (from: HTMLElement, by: 1 | -1) => {
		const all = [...(from.closest("[data-backlog-page]")?.querySelectorAll<HTMLElement>("[data-ticket-row]") ?? [])];
		const at = all.indexOf(from);
		const next = all[at + by];
		if (next !== undefined) next.focus();
	};
	const keys: Keys = {
		focused,
		onFocus: setFocused,
		onKeyDown: (row, event) => {
			if (!hasOwnKey(event) || carry.carried !== null) return;
			const dispatch = dispatchOn(controls, row.id);
			const stepped = (direction: "up" | "down") => {
				const next = stepOf(row.priority, direction);
				if (next !== null) dispatch("update", { id: row.id, patch: { priority: next } });
			};
			const filed = (plate: keyof typeof STATUS_OF_PLATE) => {
				const status = STATUS_OF_PLATE[plate];
				if (row.status !== status) dispatch("update", { id: row.id, patch: { status } });
			};
			const muting = row.isMuted ? "unmute" : "notNow";
			const handled: Readonly<Record<string, () => void>> = {
				ArrowDown: () => (event.metaKey ? stepped("down") : roving(event.currentTarget, 1)),
				ArrowUp: () => (event.metaKey ? stepped("up") : roving(event.currentTarget, -1)),
				Escape: () => { event.currentTarget.blur(); setFocused(null); },
				Enter: () => stage.open(row.id, event.metaKey ? "beside" : undefined),
				"1": () => filed("now"),
				"2": () => filed("next"),
				"3": () => filed("later"),
				"0": () => dispatch(muting, { id: row.id }),
			};
			const act = handled[event.key];
			if (act === undefined) return;
			event.preventDefault();
			event.stopPropagation();
			act();
		},
	};

	const dispose = useRef<(() => void) | undefined>(undefined);
	const folds: Folds = { later: folded.has("later"), notNow: folded.has("notNow") };
	const openCenter = (scope?: "filters") => {
		if (draw === null) return;
		dispose.current?.();
		dispose.current = stage.openCommandCenter?.(backlogCommandCenter({
			draw, ...(scope === undefined ? {} : { scope }), ...(scope === "filters" && project !== null ? { facet: "project" as const, query: project } : {}), highlighted: focused === null ? null : rowById(focused) ?? null, folds,
			dispatch: (action, input) => controls.run(controlKey(action, String((input as { id?: string }).id ?? "page")), action, input),
			open: (id, how) => stage.open(id, how),
			openPr: hands.openPr, openOutside: hands.openOutside, copy: hands.copy,
			fold: togglePlate,
		}));
	};
	useEffect(() => {
		if (filtersOpen) openCenter("filters");
		return () => dispose.current?.();
	}, []);

	return (
		<>
			{draw === null ? null : (
				<RegionActions>
					<button type="button" aria-haspopup="dialog" aria-label="Filters" disabled={stage.openCommandCenter === undefined}
						className="inline-flex h-7 flex-none cursor-pointer appearance-none items-center gap-1 whitespace-nowrap rounded-press border border-solid border-line bg-transparent px-2 text-note text-muted hover:bg-hover hover:text-ink focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40"
						onClick={() => openCenter("filters")}><Icon name="search" size={13} /> Filters</button>
					<NewTicket controls={controls} hands={hands} />
					<ModeRail draw={draw} name="speccing" controls={controls} />
					<ModeRail draw={draw} name="starting" controls={controls} />
					<IconButton
						name="refresh"
						label="Refresh"
						size={14}
						disabled={refresh.busy === true}
						title={draw.restingUntil === null || draw.restingUntil === undefined ? readStandingOf(draw.readAge) : `${readStandingOf(draw.readAge)} — resting until ${new Date(draw.restingUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
						{...(draw.restingUntil === null || draw.restingUntil === undefined ? {} : { className: "text-amber" })}
						onClick={() => controls.run("refresh", "refresh", {})}
					/>
				</RegionActions>
			)}
			{draw === null ? null : <FilterReadout draw={draw} />}
			{screenOf === null ? (
				<div aria-busy="true" className="flex flex-col gap-1 px-2 pt-3">
					{[260, 340, 300].map((width) => (
						<div key={width} className="flex h-[42px] items-center border-b border-line pl-[10px]">
							<span className="h-3 animate-pulse rounded-chip bg-hover" style={{ width }} />
						</div>
					))}
				</div>
			) : (
				<div
					data-backlog-page=""
					className="@container/backlog px-2 pb-2 pt-[2px] phone:px-0 phone:pt-0"
					onKeyDown={(event) => {
						if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]") !== null)) return;
						event.preventDefault();
						openCenter();
					}}
				>
					{refresh.failure === undefined ? null : (
						<Banner tone="lost" onRetry={() => controls.run("refresh", "refresh", {})}>
							{refresh.failure}
						</Banner>
					)}
					{PLATES.map((id) => {
						const nodes = nodesOf(screenOf[id]);
						if (nodes.length === 0 && inHand === null) return null;
						const open = !folded.has(id) || (id === "now" && rows.some((row) => row.pending));
						const specless = countOf(nodes, (row) => !row.isSpecced);
						return (
							<div key={id} data-plate={id} {...(screen.kind === "phone" ? {} : { ...carry.zoneProps(id) })}>
								<div className="sticky top-0 z-[1] flex flex-col bg-surface">
									<Plate
										label={PLATE_LABEL[id]}
										count={countOf(nodes)}
										{...(id === "later" || id === "notNow" ? { facts: [{ word: "specced", count: countOf(nodes) - specless }, { word: "no spec", count: specless }] } : {})}
										open={open}
										onToggle={() => togglePlate(id)}
										dropping={carry.target?.zone === id}
										className="min-w-0 flex-1"
									/>
									{open && screen.kind !== "phone" ? <ColumnHeaders /> : null}
								</div>
								{open ? screenOf[id].tiers.flatMap((tier) => tier.cells).flatMap((cell) => {
									const lines = (nodes: readonly Node[], headed: string | null) => nodes.map((node) => (screen.kind === "phone"
										? <PhoneLine key={node.row.id} node={node} depth={0} stage={stage} />
										: <Line key={node.row.id} node={node} depth={0} controls={controls} stage={stage} hands={hands} folds={rowFolds} onFold={toggleRow} keys={keys} carrying={{ carry, zone: id }} headed={headed} />
									));
									const members = cell.rows.map((filed) => filed.item);
									if (!cell.headed || cell.project === null) return lines(members, null);
									return [
										<div key={`${cell.rows[0]!.attention}:${cell.project.id}`} data-project={cell.project.id}>
											<div className="px-[10px] pb-1 pt-2 text-eyebrow uppercase text-muted">{cell.project.name}</div>
											{lines(members, cell.project.id)}
										</div>,
									];
								}) : null}
								{open && carry.insertAtEnd(id) ? <DropLine /> : null}
							</div>
						);
					})}
					{PLATES.every((id) => screenOf[id].flat.length === 0) ? <EmptyState icon="list">No tickets under this filter</EmptyState> : null}
					{screen.kind === "phone" ? null : (
						<p className="mt-3 px-3 font-mono text-fact text-faint phone:hidden">↑↓ move · 1 now 2 next 3 later 0 not now · ↵ open ⌘↵ open beside · ⌘↑ ⌘↓ priority</p>
					)}
					{carried === undefined ? null : (
						<CarryGhost at={carry.at} intent={intent}>
							<StateDot state={carried.state} />
							{ticketName(carried)}
						</CarryGhost>
					)}
					{carry.announcement === "" ? null : (
						<div role="status" aria-live="polite" className="sr-only">
							{carry.announcement}{intent === "" ? "" : ` — ${intent}`}
						</div>
					)}
				</div>
			)}
		</>
	);
}

export function Desk(props: DeskProps<BacklogDrawLike>) {
	if (props.staged === "filters" || props.staged.startsWith("filters?")) return <BacklogView {...props} filtersOpen project={projectOfFilterKey(props.staged)} />;
	return <TicketDesk {...props} />;
}

export { intentOf } from "./sorting";
export { presentBacklog as present } from "./presentation";
