import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { type Carry, cx, type Controls, DropLine, Grip, Icon, IconButton, Link, Loader, Menu, StateDot, Tip, useDismiss } from "tend/kit";

import { dotClassOf, PriorityGlyph, RefChip } from "./marks";
import type { Node } from "./page";
import { ageOf, prRefOf, type DrawnRow } from "./presentation";
import { HIT_32, hoverVerbsOf, leadOf, leadPressOf, rowMenuOf, verbKey, type Hands, type Stage } from "./verbs";
import type { Plate as PlateId, Tone } from "./view";

/* ONE line of 40px per ticket — `grip · dot · priority glyph · id↗ · title #PR · project · status · age · lead · ⋯` — every column but the title fixed, so nothing moves between rows or under the pointer; sub-issues indent inside the title cell, their root wearing an `N inside` fold. The phone draws two lines and no acts. */

const FACT_TONE: Readonly<Record<Tone, string>> = { bad: "text-red", warn: "text-amber", ok: "text-green", none: "text-muted" };
/** The wait on another party as a fact, where the row has one. */
const waitFactOf = (row: DrawnRow): string[] => (row.wait === null || row.wait === undefined ? [] : [row.wait]);
/** The status column's whole text, for the tooltip where the fixed track cuts it. */
const statusTitleOf = (row: DrawnRow): string => [row.headline, ...waitFactOf(row)].join(" · ");
/** The headline: the first fact in its tone, the rest muted, a wait on another party after them. */
const factsOf = (row: DrawnRow): ReactNode => {
	const facts = [...row.headline.split(" · ").filter((text) => text.length > 0), ...waitFactOf(row)];
	return facts.map((text, index) => (
		<span key={index}>
			{index > 0 ? <span className="text-faint"> · </span> : null}
			<span className={index > 0 ? "text-muted" : FACT_TONE[row.headlineTone]}>{text}</span>
		</span>
	));
};

/** The fold chip after a root's title: a chevron and `N inside` — the sub-issues under it on this plate. */
function FoldChip({ count, open, onToggle }: { readonly count: number; readonly open: boolean; readonly onToggle: () => void }) {
	const word = `${count} inside`;
	return (
		<span className="phone:hidden @max-[640px]/backlog:hidden">
			<button
				type="button"
				aria-expanded={open}
				aria-label={open ? `Fold ${word}` : `Unfold ${word}`}
				className="ml-2 inline-flex cursor-pointer items-center gap-[3px] border-0 bg-transparent p-0 font-mono text-fact text-muted"
				onClick={(event) => { event.stopPropagation(); onToggle(); }}
			>
				<Icon name={open ? "chevron_d" : "chevron_r"} size={11} />
				{word}
			</button>
		</span>
	);
}

const contains = (node: Node): number => node.children.reduce((sum, child) => sum + 1 + contains(child), 0);

/* The line's columns: grip 12 · dot 14 (the dot centred) · glyph 14 · id 66 · title · project 96 · status 220 · age 32 · lead 104 · ⋯ 28, 10px apart, on one 40px line — the title the one growing track with the #PR chip inside its cell so every row's grid is the headers', the status fixed to its widest phrase, the marks in tracks that fit them, and whatever lines up with a column placed in the grid, never padded to it. Under 1100px the status goes under the title and the project goes; under 640px the glyph and the chip go too, the acts narrowing to the lead and ⋯. */
const COLUMNS = cx(
	"grid gap-x-[10px] pl-[10px] pr-2",
	"grid-cols-[12px_14px_14px_66px_minmax(0,1fr)_96px_220px_32px_104px_28px]",
	"@max-[1100px]/backlog:grid-cols-[12px_14px_14px_66px_minmax(0,1fr)_32px_104px_28px]",
	"@max-[640px]/backlog:grid-cols-[12px_14px_66px_minmax(0,1fr)_32px_104px_28px]",
);
const LINE = cx(
	COLUMNS,
	"group h-10 items-center rounded-press outline-none hover:bg-hover focus-visible:bg-hover",
	"@max-[1100px]/backlog:h-auto @max-[1100px]/backlog:grid-rows-[20px_18px] @max-[1100px]/backlog:py-[6px]",
);
/* The refusal under a line stands on the same columns, from the id's. */
const REFUSAL = "col-start-4 -col-end-1 @max-[640px]/backlog:col-start-3";
const NARROW = {
	grip: "@max-[1100px]/backlog:col-[1] @max-[1100px]/backlog:row-[1/3]",
	dot: "justify-self-center @max-[1100px]/backlog:col-[2] @max-[1100px]/backlog:row-[1]",
	mark: "@max-[1100px]/backlog:col-[3] @max-[1100px]/backlog:row-[1] @max-[640px]/backlog:hidden",
	id: "@max-[1100px]/backlog:col-[4] @max-[1100px]/backlog:row-[1] @max-[640px]/backlog:col-[3]",
	title: "@max-[1100px]/backlog:col-[5] @max-[1100px]/backlog:row-[1] @max-[640px]/backlog:col-[4]",
	refs: "@max-[640px]/backlog:hidden",
	project: "@max-[1100px]/backlog:hidden",
	headline: "@max-[1100px]/backlog:col-[5] @max-[1100px]/backlog:row-[2] @max-[640px]/backlog:col-[4]",
	age: "@max-[1100px]/backlog:col-[6] @max-[1100px]/backlog:row-[1] @max-[640px]/backlog:col-[5]",
	lead: "@max-[1100px]/backlog:col-[7] @max-[1100px]/backlog:row-[1/3] @max-[640px]/backlog:col-[6]",
	menu: "@max-[1100px]/backlog:col-[8] @max-[1100px]/backlog:row-[1/3] @max-[640px]/backlog:col-[7]",
};

/** The column headers on every open plate, on the same grid as its lines: Title · Project · Status · Age. */
export function ColumnHeaders() {
	return (
		<div data-column-headers="" aria-hidden="true" className={cx(LINE, "h-5 hover:bg-transparent @max-[1100px]/backlog:grid-rows-[20px] font-mono text-fact text-faint")}>
			<span /><span /><span className={NARROW.mark} /><span className={NARROW.id} />
			<span className={NARROW.title}>Title</span>
			<span className={NARROW.project}>Project</span>
			<span className={cx(NARROW.headline, "@max-[1100px]/backlog:hidden")}>Status</span>
			<span className={cx("text-right", NARROW.age)}>Age</span>
			<span className={NARROW.lead} /><span className={NARROW.menu} />
		</div>
	);
}

export type Keys = {
	readonly focused: string | null;
	readonly onFocus: (id: string) => void;
	readonly onKeyDown: (row: DrawnRow, event: ReactKeyboardEvent<HTMLElement>) => void;
};

type CarryHand = {
	readonly carry: Carry;
	readonly zone: PlateId;
};

export function Line({ node, depth, controls, stage, hands, folds, onFold, keys, carrying }: { readonly node: Node; readonly depth: number; readonly controls: Controls; readonly stage: Stage; readonly hands: Hands; readonly folds: ReadonlySet<string>; readonly onFold: (id: string) => void; readonly keys: Keys; readonly carrying: CarryHand | null }) {
	const row = node.row as DrawnRow;
	const lead = row.pending ? null : leadOf(row);
	const hovered = hoverVerbsOf(row);
	const inside = contains(node);
	const open = !folds.has(row.id);
	const [menu, setMenu] = useState(false);
	const menuRoot = useRef<HTMLSpanElement>(null);
	useDismiss(menu, (target) => target instanceof Element && (menuRoot.current?.contains(target) === true || target.closest(`[data-menu-sheet][aria-label="${row.id}"]`) !== null), () => setMenu(false));
	const chip = inside > 0 ? <FoldChip count={inside} open={open} onToggle={() => onFold(row.id)} /> : undefined;
	const refusal = row.actionError ?? (lead === null ? undefined : controls.state(verbKey(lead, row.id)).failure) ?? hovered.map((verb) => controls.state(verbKey(verb, row.id)).failure).find(Boolean);
	const leadPress = leadPressOf(row, lead, controls, stage, hands);
	const pr = prRefOf(row);
	const rowProps = carrying === null ? null : carrying.carry.rowProps(carrying.zone, row.id);
	const line = (
		<>
			{rowProps?.insertBefore === true ? <DropLine /> : null}
			<div
				data-ticket-row={row.id}
				tabIndex={keys.focused === row.id ? 0 : -1}
				className={cx(LINE, (menu || keys.focused === row.id) && "bg-hover", rowProps?.lifted === true && "opacity-40")}
				onClick={() => stage.open(row.id)}
				onClickCapture={(event) => {
					if (!event.metaKey || (event.target instanceof Element && event.target.closest("a, button, input, textarea, select, label") !== null)) return;
					event.stopPropagation();
					event.preventDefault();
					stage.open(row.id, "tab");
				}}
				onFocus={(event) => { if (event.target === event.currentTarget) keys.onFocus(row.id); }}
				onKeyDown={(event) => keys.onKeyDown(row, event)}
				{...(rowProps === null ? {} : { onPointerEnter: rowProps.onPointerEnter, onPointerMove: rowProps.onPointerMove, "data-carry-key": rowProps["data-carry-key"] })}
			>
				<span className={cx("flex items-center", NARROW.grip)}>{carrying === null ? null : <Grip {...carrying.carry.grip(carrying.zone, row.id, row.id)} />}</span>
				<StateDot state={row.state} className={cx(NARROW.dot, dotClassOf(row.state))} />
				<span className={NARROW.mark}><PriorityGlyph priority={row.priority} /></span>
				<span className={cx("font-mono text-fact text-faint", NARROW.id)} onClick={(event) => event.stopPropagation()}>
					{row.url === null ? row.id : <Link href={row.url} label={`${row.id} in Linear`}>{row.id}</Link>}
				</span>
				<span className={cx("flex min-w-0 items-center", NARROW.title)} style={depth === 0 ? undefined : { paddingLeft: depth * 16 }}>
					{depth === 0 ? null : <Icon name="chevron_r" size={10} className="mr-1 flex-none text-faint" />}
					<span className="truncate text-row-title font-medium text-ink">{row.title}</span>
					{chip === undefined ? null : <span className="flex-none">{chip}</span>}
					{pr === null ? null : <span data-refs="" className={cx("ml-2 flex-none", NARROW.refs)} onClick={(event) => event.stopPropagation()}><RefChip reference={pr} onOpen={() => hands.openPr(row)} /></span>}
				</span>
				<span className={cx("truncate text-meta text-muted", NARROW.project)}>{row.project ?? ""}</span>
				<Tip text={statusTitleOf(row)}><span data-headline="" className={cx("flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-meta", NARROW.headline)}>
					{row.pending ? (
						<span role="status" className="inline-flex items-center gap-1 text-muted"><Loader size="sm" label="Pending" /> Pending {row.pending}</span>
					) : (
						<span className="truncate">{factsOf(row)}</span>
					)}
				</span></Tip>
				<span className={cx("text-right font-mono text-fact tabular-nums text-faint", NARROW.age)}>{ageOf(row.ageHours) ?? ""}</span>
				<span data-lead="" className={cx("flex items-center", NARROW.lead)} onClick={(event) => event.stopPropagation()}>{leadPress}</span>
				<span ref={menuRoot} className={cx("relative flex items-center", NARROW.menu)} onClick={(event) => event.stopPropagation()}>
					<IconButton name="dots" label={`More on ${row.id}`} size={13} box={28} active={menu} className={HIT_32} onClick={() => setMenu((held) => !held)} />
					{menu ? <div className="absolute right-0 top-full z-[var(--z-menu)]" onClick={(event) => { event.stopPropagation(); setMenu(false); }}><Menu items={rowMenuOf(row, controls, hands)} label={row.id} /></div> : null}
				</span>
			</div>
			{refusal === undefined ? null : <div role="alert" className={cx(COLUMNS, "pb-1 text-note text-red")}><span className={REFUSAL}>{refusal}</span></div>}
		</>
	);
	return (
		<div data-ticket={row.id} aria-busy={Boolean(row.pending) || undefined}>
			{line}
			{open ? node.children.map((child) => <Line key={child.row.id} node={child} depth={depth + 1} controls={controls} stage={stage} hands={hands} folds={folds} onFold={onFold} keys={keys} carrying={carrying} />) : null}
		</div>
	);
}

/** The phone's row: two lines — the title, then `headline · age` — no lead, no grip; a tap opens the desk. */
export function PhoneLine({ node, depth, stage }: { readonly node: Node; readonly depth: number; readonly stage: Stage }) {
	const row = node.row as DrawnRow;
	const age = ageOf(row.ageHours);
	return (
		<div data-ticket={row.id}>
			<div data-ticket-row={row.id} data-phone-row="" className="grid min-h-[52px] grid-cols-[14px_minmax(0,1fr)] items-center gap-x-[10px] border-b border-line px-4 py-2" style={depth === 0 ? undefined : { paddingLeft: 16 + depth * 16 }} onClick={() => stage.open(row.id)}>
				<StateDot state={row.state} className={dotClassOf(row.state)} />
				<span className="flex min-w-0 flex-col gap-[2px]">
					<span className="flex min-w-0 items-baseline gap-2"><span className="font-mono text-fact text-faint">{row.id}</span><span className="truncate text-row-title font-medium text-ink">{row.title}</span></span>
					<span className="truncate text-meta">{factsOf(row)}{age === undefined ? null : <span className="text-faint"> · {age}</span>}</span>
				</span>
			</div>
			{node.children.map((child) => <PhoneLine key={child.row.id} node={child} depth={depth + 1} stage={stage} />)}
		</div>
	);
}
