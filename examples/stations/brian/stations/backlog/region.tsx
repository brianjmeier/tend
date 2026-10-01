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
import { RefinementDesk } from "./refinement-desk";
import { ColumnHeaders, Line, PhoneLine, type Keys } from "./line";
import { countOf, flatten, pageOf, PLATES } from "./page";
import { filterChipsOf, MODES, PLATE_LABEL, RAIL, readAgeWord, REFINEMENT_DESK, STATUS_OF_PLATE, ticketName, type BacklogDrawLike, type DrawnRow, type FilterChip } from "./presentation";
import { bandOfDrop, stepOf, type Banded } from "./priority";
import { intentOf, writesOfDrop } from "./sorting";
import { dispatchOn, openingBeside, useHands, type Hands } from "./verbs";
import type { Plate as PlateId } from "./view";

/* The PAGE: four plates — Now · Next · Later · Not now — each row filed by
   the source's status (`plate`), Later and Not now folded with their
   counts inline; one line per ticket (`line.tsx`). Sorting is a write
   (`sorting.ts`): a drop into another plate is a status, a drop inside one
   the priority band it lands in (the ghost says so); ⌘↑ ⌘↓ step the band,
   1 2 3 0 file the row, ↑↓ rove. The desk of one ticket is `desk.tsx`.
   The view decides; this file is kit pieces over it. */

const FOLDED_BY_DEFAULT: readonly PlateId[] = ["later", "notNow"];

/* ——— the plates' fold state, remembered per station ——— */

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
		/* No storage here: the fold lives for the render. */
	}
};

/* ——— the header: the filters press and its readout, the rails, Refresh ——— */

/** The chips readout beside the Filters press: the clauses' chips with `or` between them, the assignee chip wearing the users glyph, a cycle's number faint, the rest folded to `+N`, the standing and the cost. */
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
		<span aria-label="Applied filters" data-filter-readout="" className="flex min-w-0 max-w-[520px] items-center gap-1 overflow-hidden whitespace-nowrap text-note text-muted tablet:max-w-[300px] phone:max-w-full phone:flex-wrap">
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

/* Each lane's mode is a rail: the lane's glyph and its word in the eyebrow voice, then off · on — on, the lane starts by itself and its worker decides whether the work lands or holds. */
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

/* New ticket opens a spec conversation beside the page: an agent asks, drafts the title and the spec, and files both once Brian agrees. */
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

/** A set with the member toggled: in if it was out, out if it was in. */
const toggled = <T,>(held: ReadonlySet<T>, member: T): Set<T> => {
	const next = new Set(held);
	if (next.has(member)) next.delete(member);
	else next.add(member);
	return next;
};

export default function BacklogView({ draw, dispatch, stage, filtersOpen = false }: RegionProps<BacklogDrawLike> & { readonly filtersOpen?: boolean }) {
	const station = useStationView();
	const screen = useScreen();
	const controls = useControls(dispatch);
	const [folded, setFolded] = useState<ReadonlySet<PlateId>>(() => readFolds(station.id));
	const [rowFolds, setRowFolds] = useState<ReadonlySet<string>>(new Set());
	const [focused, setFocused] = useState<string | null>(null);
	const rows = draw?.rows ?? [];
	const drawn = useMemo(() => (draw === null ? null : pageOf([...draw.rows])), [draw]);
	/* A tick that hands no draw keeps the page it drew last: the skeleton stands only before the first. */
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

	/* Sorting is a write: one zone per plate; a drop into another plate is the plate's status (Not now a mute), into a band inside one the band. */
	const zones: readonly CarryZone[] = useMemo(
		() => (screenOf === null ? [] : PLATES.map((plate) => ({ zone: plate, label: PLATE_LABEL[plate], keys: flatten(screenOf[plate]).map((row) => row.id) }))),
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

	/* The row keys: ↑↓ rove, Esc leaves, ↵ opens, ⌘↵ beside, 1 2 3 file, 0 mutes or unmutes, ⌘↑ ⌘↓ step the band — one dispatch per keydown, none while the grip holds a row, no bare letters. */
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

	/* The Backlog's own ⌘K: the Filters press, `/` on the page and the catalog's `Filter…` row open it. */
	const dispose = useRef<(() => void) | undefined>(undefined);
	const folds: Folds = { later: folded.has("later"), notNow: folded.has("notNow") };
	const openCenter = () => {
		if (draw === null) return;
		dispose.current?.();
		dispose.current = stage.openCommandCenter?.(backlogCommandCenter({
			draw, highlighted: focused === null ? null : rowById(focused) ?? null, folds,
			dispatch: (action, input) => controls.run(controlKey(action, String((input as { id?: string }).id ?? "page")), action, input),
			open: (id, how) => stage.open(id, how),
			openPr: hands.openPr, openOutside: hands.openOutside, copy: hands.copy,
			fold: togglePlate,
		}));
	};
	useEffect(() => {
		if (filtersOpen) openCenter();
		return () => dispose.current?.();
		// An authored "filters" destination opens the mode once, at mount.
	}, []);

	return (
		<>
			{draw === null ? null : (
				<RegionActions>
					<div className="flex min-w-0 items-center gap-2 phone:flex-wrap">
						<button type="button" aria-haspopup="dialog" aria-label="Filters" disabled={stage.openCommandCenter === undefined}
							className="inline-flex h-7 flex-none cursor-pointer appearance-none items-center gap-1 whitespace-nowrap rounded-press border border-solid border-line bg-transparent px-2 text-note text-muted hover:bg-hover hover:text-ink focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40"
							onClick={openCenter}><Icon name="search" size={13} /> Filters</button>
						<FilterReadout draw={draw} />
					</div>
					<NewTicket controls={controls} hands={hands} />
					<IconButton name="map" label="By project" title="The backlog by project — the refinement prep, when one stands" size={14} onClick={() => stage.open(REFINEMENT_DESK)} />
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
						const nodes = screenOf[id];
						/* An empty plate is not drawn — except while a row is in the hand, when it stands as a place to drop it. */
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
								{open ? nodes.map((node) => (screen.kind === "phone"
									? <PhoneLine key={node.row.id} node={node} depth={0} stage={stage} />
									: <Line key={node.row.id} node={node} depth={0} controls={controls} stage={stage} hands={hands} folds={rowFolds} onFold={toggleRow} keys={keys} carrying={{ carry, zone: id }} />
								)) : null}
								{open && carry.insertAtEnd(id) ? <DropLine /> : null}
							</div>
						);
					})}
					{PLATES.every((id) => screenOf[id].length === 0) ? <EmptyState icon="list">No tickets under this filter</EmptyState> : null}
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
	if (props.staged === "filters") return <BacklogView {...props} filtersOpen />;
	if (props.staged === REFINEMENT_DESK) return <RefinementDesk draw={props.draw} stage={props.stage} />;
	return <TicketDesk {...props} />;
}

export { intentOf } from "./sorting";
export { presentBacklog as present } from "./presentation";
