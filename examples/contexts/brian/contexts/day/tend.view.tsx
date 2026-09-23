import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ContextMenu, controlKey, type Controls, cx, HourRail, IconButton, type MenuEntry, Press, RAIL_HOUR_PX, Refusal, type RegionProps, RegionActions, Row, type RowProps, Segmented, TimeBand, useControls } from "tend/kit";

import { cutByDrag, cutByPlus, emptyTimeAt, hasLength, NO_SPAN, onTheRail, type Span, underThePointer } from "./cutting";
import { workersLaneOf } from "./page";
import { SCOPE_KINDS, type ScopeKind } from "./north";
import { AFK_MODES, crumbOf, LEGEND, presentDay, type DayDrawLike, type DrawnBlock, type DrawnChild, type DrawnMenuItem, type DrawnNorth, type DrawnPress, type DrawnWorker } from "./presentation";
import { planningClockOf } from "./time";

/* The PAGE: the norths under the title with + at their foot for a scope that has none, then two lanes over one hour rail. Brian's lane is a clock — each block a band positioned by its span; the workers' lane is a list — rows stacked in the comparator's order (`page.ts`), each wearing its own span, the work never placed on the clock gathered at the foot. The two share the now-line and nothing else. The header's slot holds the AFK rail and ↻; the legend closes the page. A block is cut by hand in my lane: `+` drafts an hour at the first empty time from now, a drag across empty time drafts the span it crossed (`cutting.ts`), and the draft asks for nothing but a name before ↵ hands it to the daemon. The daemon decides every word; this file is kit pieces over the draw. */

const LANES = "grid gap-x-3 grid-cols-2";
const BOX = "overflow-hidden rounded-card border border-line bg-card shadow-card";

type Pressed = { readonly id: string; readonly menu: readonly DrawnMenuItem[]; readonly at: { readonly x: number; readonly y: number } };
/** A pointer held down on empty time: the instant it went down on, the empty time around it, where it went down on the screen, and whether it has moved far enough to be a drag. */
type Drag = { readonly from: number; readonly empty: Span; readonly y: number; readonly isDragging: boolean };

const NO_DRAG: Drag = { from: 0, empty: NO_SPAN, y: 0, isDragging: false };
const DRAG_SLOP_PX = 4;
const OUTSIDE_EMPTY_TIME = "[data-block], [data-draft], button, input";

/** The eyebrow, its count in mono, the facts apart. */
function LaneHead({ lane, word, counts, verbs }: { readonly lane: string; readonly word: string; readonly counts: readonly string[]; readonly verbs?: ReactNode }) {
	const [count, ...facts] = counts;
	return (
		<div data-lane-head={lane} className="flex h-7 items-center gap-2 px-[10px]">
			<span data-eyebrow="" className="text-eyebrow font-semibold uppercase tracking-[0.05em] text-muted">{word}</span>
			<span data-count="" className="font-mono text-fact text-muted">{count}</span>
			{facts.length === 0 ? null : <span data-facts="" className="truncate font-mono text-fact text-faint">{facts.join(" · ")}</span>}
			{verbs === undefined ? null : <span className="ml-auto flex items-center">{verbs}</span>}
		</div>
	);
}

/** The block being cut: its span on the rail and the one field it asks for, its name. ↵ cuts it; ↵ with no name does nothing; esc or leaving the field takes it away. */
function Draft({ span, label, onCut, onCancel }: { readonly span: Span; readonly label: string; readonly onCut: (name: string) => void; readonly onCancel: () => void }) {
	const [name, setName] = useState("");
	return (
		<TimeBand span={span} data-draft="" className="z-20 border-line-strong">
			<div className="flex min-h-7 items-center gap-2 px-[10px] py-1">
				<span data-span="" className="shrink-0 font-mono text-fact text-muted">{label}</span>
				<input
					aria-label="Name the block"
					autoFocus
					placeholder="A ticket, a project or a line of text"
					className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-row-title font-medium text-ink outline-none placeholder:text-faint"
					value={name}
					onInput={(event) => setName((event.target as HTMLInputElement).value)}
					onKeyDownCapture={(event) => {
						if (event.key === "Enter") {
							event.preventDefault();
							if (name.trim() !== "") onCut(name.trim());
						}
						if (event.key === "Escape") {
							event.preventDefault();
							event.stopPropagation();
							onCancel();
						}
					}}
					onBlur={onCancel}
				/>
			</div>
		</TimeBand>
	);
}

const northKeyOf = (north: DrawnNorth): string => `${north.scope.kind}:${north.scope.id}`;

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
		<div data-north={northKeyOf(north)} className="border-b border-line px-[10px] py-[6px]">
			<div className="flex min-h-7 items-center gap-[10px]">
				<span data-eyebrow="" className="shrink-0 text-eyebrow font-semibold uppercase tracking-[0.05em] text-muted">{`North · ${north.scope.name}`}</span>
				{isEditing ? (
					<input
						aria-label={`The north for ${north.scope.name}`}
						autoFocus
						className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-row-title font-medium text-ink outline-none"
						value={draft}
						onInput={(event) => setDraft((event.target as HTMLInputElement).value)}
						onKeyDownCapture={(event) => {
							if (event.key === "Enter") {
								event.preventDefault();
								agree(draft);
							}
							if (event.key === "Escape") {
								event.preventDefault();
								event.stopPropagation();
								setDraft(null);
							}
						}}
						onBlur={() => setDraft(null)}
					/>
				) : (
					<span data-north-line="" className="min-w-0 truncate text-row-title font-medium text-ink" title={north.line}>{north.line}</span>
				)}
				{isEditing ? null : <span data-agreed="" className="shrink-0 font-mono text-fact text-muted">{north.agreedLabel}</span>}
				<span className="ml-auto flex shrink-0 items-center">
					<IconButton name="pencil" label="Edit the north" size={13} box={24} busy={state.busy === true} onClick={() => setDraft(north.line)} />
				</span>
			</div>
			<Refusal text={state.failure} />
		</div>
	);
}

type Adding = { readonly kind: ScopeKind; readonly name: string; readonly id: string; readonly line: string };

const EMPTY_NORTH: Adding = { kind: "project", name: "", id: "", line: "" };
const KIND_OPTIONS = SCOPE_KINDS.map((kind) => ({ value: kind, label: kind }));
const FIELD = "min-w-0 border-0 bg-transparent p-0 font-sans text-row-title text-ink outline-none placeholder:text-faint";

/** The first north for a scope, drawn as an empty north line in place: the scope's kind, its name and id, then the line. ↵ agrees it when all three are written; esc or leaving the line abandons it. */
function NorthDraft({ onAgree, onAbandon }: { readonly onAgree: (adding: Adding) => void; readonly onAbandon: () => void }) {
	const [adding, setAdding] = useState<Adding>(EMPTY_NORTH);
	const written: Adding = { kind: adding.kind, name: adding.name.trim(), id: adding.id.trim(), line: adding.line.trim() };
	const isWritten = written.name !== "" && written.id !== "" && written.line !== "";
	const field = (key: "name" | "id" | "line") => ({
		value: adding[key],
		onInput: (event: { readonly target: EventTarget }) => setAdding({ ...adding, [key]: (event.target as HTMLInputElement).value }),
	});
	return (
		<div
			data-north-draft=""
			className="border-b border-line px-[10px] py-[6px]"
			onKeyDownCapture={(event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					if (isWritten) onAgree(written);
				}
				if (event.key === "Escape") {
					event.preventDefault();
					event.stopPropagation();
					onAbandon();
				}
			}}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) onAbandon();
			}}
		>
			<div className="flex min-h-7 flex-wrap items-center gap-[10px]">
				<span data-eyebrow="" className="shrink-0 text-eyebrow font-semibold uppercase tracking-[0.05em] text-muted">North</span>
				<Segmented label="The scope's kind" value={adding.kind} options={KIND_OPTIONS} onChange={(kind) => setAdding({ ...adding, kind })} />
				<input aria-label="The scope's name" autoFocus placeholder="Its name" className={cx(FIELD, "w-40 font-medium")} {...field("name")} />
				<input aria-label="The scope's id" placeholder="its id" className={cx(FIELD, "w-40 font-mono text-fact")} {...field("id")} />
			</div>
			<div className="flex min-h-7 items-center">
				<input aria-label="The north" placeholder="What the day is for, in one line" className={cx(FIELD, "flex-1 font-medium")} {...field("line")} />
			</div>
		</div>
	);
}

/** The foot of the norths: + while nothing is being added, the empty north line while it is, and what the daemon refused. */
function AddNorth({ controls }: { readonly controls: Controls }) {
	const [isAdding, setIsAdding] = useState(false);
	const key = controlKey("agreeNorth", "new");
	const state = controls.state(key);
	const agree = (adding: Adding) => {
		setIsAdding(false);
		controls.run(key, "agreeNorth", { scope: { kind: adding.kind, id: adding.id, name: adding.name }, line: adding.line, steer: [] });
	};
	return (
		<>
			{isAdding ? (
				<NorthDraft onAgree={agree} onAbandon={() => setIsAdding(false)} />
			) : (
				<div className="flex h-7 items-center px-1">
					<IconButton name="plus" label="Add a north" size={13} box={24} busy={state.busy === true} onClick={() => setIsAdding(true)} />
				</div>
			)}
			<Refusal text={state.failure} />
		</>
	);
}

/** The lead press: a bare glyph styled like ⋯, the word in its tooltip. */
const leadOf = (id: string, press: DrawnPress | null, controls: Controls): ReactNode | undefined => {
	if (press === null) return undefined;
	const key = controlKey(press.action, id);
	return <IconButton name={press.icon} label={press.label} size={13} box={24} busy={controls.state(key).busy === true} onClick={() => controls.run(key, press.action, { id })} />;
};

const spanCell = (label: string): ReactNode => (label === "" ? undefined : <span data-span="" className="font-mono text-fact text-muted">{label}</span>);

type More = (id: string, menu: readonly DrawnMenuItem[]) => RowProps["onMore"];

const childOf = (child: DrawnChild): RowProps => ({ name: child.title, state: child.state, word: child.word, age: child.age, chips: [child.id] });

/* A block's children stand under it as rows one level deep — always open, no fold: the design draws every ticket and every worker. */
const rowOf = (row: DrawnBlock | DrawnWorker, controls: Controls, more: More): RowProps => ({
	name: row.title,
	state: row.state,
	word: row.word,
	age: row.age,
	chips: [...row.chips],
	hand: row.headline,
	trailing: spanCell(row.spanLabel),
	lead: leadOf(row.id, row.press, controls),
	...(row.menu.length === 0 ? {} : { atRest: "more", onMore: more(row.id, row.menu) }),
});

function Block({ block, controls, more }: { readonly block: DrawnBlock; readonly controls: Controls; readonly more: More }) {
	return (
		<>
			<Row {...rowOf(block, controls, more)} />
			{block.children.map((child) => <Row key={child.id} {...childOf(child)} depth={1} />)}
		</>
	);
}

function Worker({ worker, controls, more, depth = 0 }: { readonly worker: DrawnWorker; readonly controls: Controls; readonly more: More; readonly depth?: number }) {
	return (
		<>
			<Row {...rowOf(worker, controls, more)} depth={depth} />
			{worker.children.map((child) => <Worker key={child.id} worker={child} controls={controls} more={more} depth={depth + 1} />)}
		</>
	);
}

export default function DayView({ draw, dispatch }: RegionProps<DayDrawLike>) {
	const controls = useControls(dispatch);
	const [pressed, setPressed] = useState<Pressed | null>(null);
	const more = (id: string, menu: readonly DrawnMenuItem[]): RowProps["onMore"] => (event) => setPressed({ id, menu, at: { x: event.clientX, y: event.clientY } });
	const menuOf = (held: Pressed): MenuEntry[] => held.menu.map((item) => ({ label: item.label, danger: item.danger === true, onSelect: () => controls.run(controlKey(item.action, held.id), item.action, { id: held.id }) }));
	const refresh = controls.state("refresh");
	const cutting = controls.state("cut");
	const [draft, setDraft] = useState<Span>(NO_SPAN);
	const [drag, setDrag] = useState<Drag>(NO_DRAG);
	const lane = useRef<HTMLDivElement>(null);
	const rail = draw === null ? NO_SPAN : draw.day.rail;
	const offsetOf = (clientY: number): number => clientY - (lane.current?.getBoundingClientRect().top ?? 0);
	const instantAt = (clientY: number, round: boolean): number => (round ? onTheRail(offsetOf(clientY), rail, RAIL_HOUR_PX) : underThePointer(offsetOf(clientY), rail, RAIL_HOUR_PX));

	useEffect(() => {
		if (!hasLength(drag.empty)) return;
		const move = (event: PointerEvent) => {
			if (!drag.isDragging && Math.abs(event.clientY - drag.y) < DRAG_SLOP_PX) return;
			if (!drag.isDragging) setDrag({ ...drag, isDragging: true });
			setDraft(cutByDrag(drag.from, instantAt(event.clientY, true), drag.empty));
		};
		const up = () => setDrag(NO_DRAG);
		window.addEventListener("pointermove", move);
		window.addEventListener("pointerup", up);
		window.addEventListener("pointercancel", up);
		return () => {
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", up);
			window.removeEventListener("pointercancel", up);
		};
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

	const { lanes } = crumbOf(draw);
	const workers = workersLaneOf(draw.workers, draw.day.now);
	const emptyFrom = Math.max(draw.day.now, draw.day.rail.start);
	const spans = draw.blocks.map((block) => block.span);
	const plus = cutByPlus(spans, draw.day.rail, draw.day.now);
	const clock = planningClockOf({ zone: draw.zone });
	const isDrafting = hasLength(draft);
	const cut = (name: string) => {
		controls.run("cut", "cut", { start: draft.start, end: draft.end, name });
		setDraft(NO_SPAN);
	};
	const pressEmptyTime = (event: ReactPointerEvent<HTMLDivElement>) => {
		if (event.button !== 0 || (event.target as Element).closest(OUTSIDE_EMPTY_TIME) !== null) return;
		const empty = emptyTimeAt(instantAt(event.clientY, false), spans, draw.day.rail);
		if (!hasLength(empty)) return;
		setDrag({ from: instantAt(event.clientY, true), empty, y: event.clientY, isDragging: false });
	};

	return (
		<>
			<RegionActions>
				<span data-afk-rail="" aria-disabled="true" className="pointer-events-none inline-flex h-7 items-center gap-2 whitespace-nowrap text-note">
					<span className="text-eyebrow font-semibold uppercase tracking-[0.05em] text-muted">AFK</span>
					<Segmented label="AFK" value={draw.afk} options={AFK_MODES} onChange={() => {}} />
				</span>
				<IconButton name="refresh" label="Refresh" size={14} disabled={refresh.busy === true} onClick={() => controls.run("refresh", "refresh", {})} />
			</RegionActions>
			<div data-day-page="" className="px-2 pb-2 pt-[2px]">
				<div data-norths="" className="mb-2">
					{draw.norths.map((north) => <NorthLine key={northKeyOf(north)} north={north} controls={controls} />)}
					<AddNorth controls={controls} />
				</div>
				<div className="grid gap-x-3" style={{ gridTemplateColumns: "48px minmax(0, 1fr)" }}>
					<span />
					<div className={LANES}>
						<LaneHead lane="you" word="You" counts={lanes.you} verbs={<IconButton name="plus" label="Cut a block" size={14} box={24} busy={cutting.busy === true} disabled={!hasLength(plus)} reason="No empty time left in the day" onClick={() => setDraft(plus)} />} />
						<LaneHead lane="workers" word="Workers" counts={lanes.workers} />
					</div>
				</div>
				<Refusal text={cutting.failure} />
				<HourRail bounds={draw.day.rail} hours={draw.day.hours} now={draw.day.now} nowLabel={draw.day.nowLabel}>
					<div className={cx(LANES, "h-full")}>
						<div ref={lane} data-lane="you" className="relative select-none" onPointerDown={pressEmptyTime}>
							{draw.blocks.map((block) => (
								<TimeBand key={block.id} span={block.span} data-block={block.id} className="min-h-fit">
									<Block block={block} controls={controls} more={more} />
								</TimeBand>
							))}
							{isDrafting ? <Draft span={draft} label={`${clock.timeOf(draft.start)} – ${clock.timeOf(draft.end)}`} onCut={cut} onCancel={() => setDraft(NO_SPAN)} /> : null}
							{draw.blocks.length > 0 || isDrafting ? null : (
								<TimeBand span={{ start: emptyFrom, end: draw.day.rail.end }} data-empty-span="" className="grid place-content-center border-dashed bg-transparent shadow-none">
									<Press kind="ghost" icon="list" disabled title="Pulling from Backlog is not built yet">Pull from Backlog</Press>
								</TimeBand>
							)}
						</div>
						<div data-lane="workers" className="flex flex-col gap-2">
							{workers.positioned.map((worker) => (
								<div key={worker.id} data-worker={worker.id} className={BOX}>
									<Worker worker={worker} controls={controls} more={more} />
								</div>
							))}
							{workers.foot.length === 0 ? null : (
								<div data-foot-group="" className={BOX}>
									<Row name="Beside the plan" state="resting" word={`${workers.foot.length} running`} age="" />
									{workers.foot.map((worker) => <Worker key={worker.id} worker={worker} controls={controls} more={more} depth={1} />)}
								</div>
							)}
						</div>
					</div>
				</HourRail>
				<p data-legend="" className="mt-3 px-3 font-mono text-fact text-faint phone:hidden">{LEGEND}</p>
			</div>
			{pressed === null ? null : <ContextMenu items={menuOf(pressed)} at={pressed.at} label={`More on ${pressed.id}`} onClose={() => setPressed(null)} />}
		</>
	);
}

export const present = presentDay;
