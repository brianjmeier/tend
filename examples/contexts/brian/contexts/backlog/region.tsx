import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
	Banner,
	CarryGhost,
	type Carry,
	type CarryZone,
	Chip,
	controlKey,
	type Controls,
	cx,
	type DeskProps,
	DropLine,
	EmptyState,
	Grip,
	Icon,
	IconButton,
	type IconName,
	Link,
	Loader,
	Menu,
	menuGroups,
	type MenuEntry,
	type MenuItem,
	Plate,
	Press,
	Prose,
	RegionActions,
	type RegionProps,
	Segmented,
	StateDot,
	useCarry,
	useContextView,
	useControls,
	useDismiss,
	useNow,
	useRuntime,
	useScreen,
} from "tend/kit";

import { AskAnswer } from "./lib/ask-answer";
import { shapeOf } from "./lib/asks";
import { openOutside, type OpenExternal } from "./lib/open-outside";
import { backlogCommandCenter, ticketRows, type Folds } from "./command-center";
import { countOf, flatten, pageOf, PLATES, type Node } from "./page";
import {
	ageOf,
	assigneeWord,
	detailOf,
	filterChipsOf,
	leadWordOf,
	MODES,
	PLATE_LABEL,
	PRESS_LABEL,
	PRIORITY_WORD,
	prRefOf,
	stateFactOf,
	STATUS_OF_PLATE,
	STATUS_WORD,
	ticketName,
	type BacklogDrawLike,
	type DrawnRow,
	type FilterChip,
	type Ref,
} from "./presentation";
import type { LaneName, Proposal, Session } from "./memory";
import { bandOfDrop, stepOf, type Banded } from "./priority";
import type { Priority } from "./sources/contract";
import type { Plate as PlateId, Press as PressId, Tone } from "./view";

/* The PAGE: four plates — Now · Next · Later · Not now — each row filed by
   the source's status (`plate`), Later and Not now folded with their
   counts inline; ONE line of 40px per row — `grip · dot · priority glyph ·
   id↗ · title #PR · project · status · age · lead · ⋯` — every column
   but the title fixed, so nothing moves between rows or
   under the pointer. Sub-issues indent inside the title cell, their root
   wearing an `N inside` fold. Sorting is a write: a drop into another
   plate is a status, a drop inside one the priority band it lands in
   (the ghost says so); ⌘↑ ⌘↓ step the band, 1 2 3 0 file the row, ↑↓ rove.
   The DESK: crumb · plate · state word · #PR · Open beside · ⋯; title ·
   facts · the Next card · Sub-issues · Spec · Ticket · the spec
   conversation with the crew strip in its head, or the composer whose
   press is Spec or Start. The view decides; this file is kit pieces over it. */

type Stage = RegionProps["stage"];
type Verb = { readonly id: string; readonly label: string; readonly icon: IconName; readonly action: string; readonly input: object; readonly danger?: true; readonly title?: string };
type Hands = { readonly openPr: (row: DrawnRow) => void; readonly openOutside: (url: string) => void; readonly copy: (text: string) => void };

const FOLDED_BY_DEFAULT: readonly PlateId[] = ["later", "notNow"];
/* Open and Post let held work go, so they wear the one glyph: the work is sent. */
const PRESS_ICON: Readonly<Record<NonNullable<PressId>, IconName>> = { spec: "pencil", start: "bolt", open: "send", answer: "send", post: "send", stop: "square", unmute: "bell_off" };
/* The amber dot on a row that needs him carries a halo, so it is found down a long page. */
const HALO = "shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-amber)_22%,transparent)]";
const dotClassOf = (state: DrawnRow["state"]): string | undefined => (state === "needs" ? HALO : undefined);

/* ——— the plates' fold state, remembered per context ——— */

const foldKey = (contextId: string): string => `tend.backlog.${contextId}.plates.v1`;

const readFolds = (contextId: string): ReadonlySet<PlateId> => {
	try {
		const raw = globalThis.localStorage?.getItem(foldKey(contextId));
		const parsed: unknown = raw === null || raw === undefined ? null : JSON.parse(raw);
		return new Set(Array.isArray(parsed) ? parsed.filter((id): id is PlateId => (PLATES as readonly string[]).includes(String(id))) : FOLDED_BY_DEFAULT);
	} catch {
		return new Set(FOLDED_BY_DEFAULT);
	}
};

const writeFolds = (contextId: string, folds: ReadonlySet<PlateId>): void => {
	try {
		globalThis.localStorage?.setItem(foldKey(contextId), JSON.stringify([...folds]));
	} catch {
		/* No storage here: the fold lives for the render. */
	}
};

/* ——— what a line prints ——— */

const idOf = (row: DrawnRow): string => row.id;

/** The press the row stands on, as the verb it dispatches — with its glyph; Answer is no verb: its lead opens the desk, where the ask is answered. */
const leadOf = (row: DrawnRow): Verb | null => {
	if (row.press === null || row.press === "answer") return null;
	return { id: row.press, label: PRESS_LABEL[row.press], icon: PRESS_ICON[row.press], action: row.press, input: { id: row.id }, ...(row.press === "stop" ? { danger: true as const } : {}) };
};

const HIT_32 = "relative before:absolute before:-inset-[2px] before:content-['']";
const LEAD = `w-[104px] ${HIT_32}`;
const leadWord = (word: string): ReactNode => <span className="flex-1 text-center">{word}</span>;

/** What stands at the line's end: the verb's press; on an Answer row a lead in the same glyph with the desk behind it; on an In review row whose builder opened a PR, Open PR. */
const leadPressOf = (row: DrawnRow, lead: Verb | null, controls: Controls, stage: Stage, hands: Hands): ReactNode | undefined => {
	if (lead !== null) return <VerbPress verb={lead} id={row.id} controls={controls} lead />;
	if (row.press === "answer") {
		return (
			<Press kind="quiet" size="md" icon={PRESS_ICON.answer} className={LEAD} onClick={() => stage.open(row.id)}>
				{leadWord(PRESS_LABEL.answer)}
			</Press>
		);
	}
	if (leadWordOf(row) === "Open PR") {
		return (
			<Press kind="quiet" size="md" icon="git" className={LEAD} onClick={() => hands.openPr(row)}>
				{leadWord("Open PR")}
			</Press>
		);
	}
	return undefined;
};

/** Not now on a listed row; Unmute on a muted one where the lead is not already Unmute. */
const muteVerbsOf = (row: DrawnRow): Verb[] => {
	if (!row.isMuted) return [{ id: "notNow", label: "Not now", title: "Keep the ticket off the page until you unmute it.", icon: "bell_off", action: "notNow", input: { id: row.id } }];
	return row.press === "unmute" ? [] : [{ id: "unmute", label: "Unmute", icon: "bell_off", action: "unmute", input: { id: row.id } }];
};

const specLabelOf = (row: DrawnRow): string => (row.isSpecced ? "Spec again" : "Spec");

/** Spec stands: Brian's word that what changed since the spec is no change to it — the ticket is handled at today's text, no worker, no comment. */
const keepVerbOf = (row: DrawnRow): Verb => ({ id: "keep", label: "Spec stands", title: "The spec covers the change: the ticket is handled at today's text, without a worker.", icon: "check", action: "keep", input: { id: row.id } });

/** The verbs under the pointer: Spec and Start where the lead does not already offer them and the lane would take the press, Spec stands on a ticket changed since its spec, Discard beside a draft, Not now or Unmute, Stop in red while the spec worker runs. */
const hoverVerbsOf = (row: DrawnRow): Verb[] => [
	...(row.pending === null && row.press !== "spec" && row.plate !== "notNow" ? [{ id: "spec", label: specLabelOf(row), icon: "pencil" as const, action: "spec", input: { id: row.id } }] : []),
	...(row.changedSinceSpec && row.pending === null ? [keepVerbOf(row)] : []),
	...(row.pending === null && row.press !== "start" && row.whyNot.start.length === 0 && row.plate !== "notNow" ? [{ id: "start", label: "Start", icon: "bolt" as const, action: "start", input: { id: row.id } }] : []),
	...(row.draft === null ? [] : [{ id: "discard", label: "Discard", icon: "x" as const, action: "discard", input: { id: row.id }, danger: true as const }]),
	...muteVerbsOf(row),
	...(row.sessions.spec?.running === true && row.press !== "stop" ? [{ id: "stop", label: "Stop", icon: "square" as const, action: "stop", input: { id: row.id }, danger: true as const }] : []),
];

const FACT_TONE: Readonly<Record<Tone, string>> = { bad: "text-red", warn: "text-amber", ok: "text-green", none: "text-muted" };
/** The status column's whole text, for the tooltip where the fixed track cuts it. */
const statusTitleOf = (row: DrawnRow): string => [row.headline, ...(row.wait === null || row.wait === undefined ? [] : [row.wait])].join(" · ");
/** The headline: the first fact in its tone, the rest muted, a wait on another party after them. */
const factsOf = (row: DrawnRow): ReactNode => {
	const facts = [...row.headline.split(" · ").filter((text) => text.length > 0), ...(row.wait === null || row.wait === undefined ? [] : [row.wait])];
	return facts.map((text, index) => (
		<span key={index}>
			{index > 0 ? <span className="text-faint"> · </span> : null}
			<span className={index > 0 ? "text-muted" : FACT_TONE[row.headlineTone]}>{text}</span>
		</span>
	));
};

const FILLED_BARS: Readonly<Record<Exclude<Priority, "urgent">, number>> = { high: 3, medium: 2, low: 1, none: 0 };
const BAR_HEIGHTS: readonly number[] = [3, 6, 9];

/** Urgent, the only coloured glyph: a 12×12 amber square with a paper `!`. */
const UrgentSquare = () => (
	<g data-urgent="">
		<rect x={1} y={0} width={12} height={12} rx={2} className="fill-amber" />
		<rect x={6.2} y={2.4} width={1.6} height={4.6} rx={0.8} className="fill-paper" />
		<rect x={6.2} y={8.2} width={1.6} height={1.6} rx={0.8} className="fill-paper" />
	</g>
);

/** Three bars rising 3 · 6 · 9, the first `filled` grey, the rest unfilled — never coloured. */
const Bars = ({ filled }: { readonly filled: number }) => (
	<>
		{BAR_HEIGHTS.map((height, bar) => {
			const isFilled = bar < filled;
			return <rect key={height} data-bar={isFilled ? "filled" : "empty"} x={1 + bar * 4.5} y={12 - height} width={3} height={height} rx={1} className={isFilled ? "fill-muted" : "fill-line-strong"} />;
		})}
	</>
);

/** Linear's priority as Linear draws it — one 14×12 SVG, not a kit piece: Urgent the amber square; High, Medium and Low three bars filling 3 · 2 · 1; None three unfilled. */
function PriorityGlyph({ priority }: { readonly priority: Priority }) {
	const word = PRIORITY_WORD[priority];
	return (
		<svg role="img" aria-label={`Priority · ${word}`} data-priority={priority} viewBox="0 0 14 12" width={14} height={12} className="block">
			<title>{word}</title>
			{priority === "urgent" ? <UrgentSquare /> : <Bars filled={FILLED_BARS[priority]} />}
		</svg>
	);
}

const verbKey = (verb: Verb, id: string): string => controlKey(verb.id, id);

const runWithWords = (controls: Controls, key: string, action: string, input: object, onSent: (() => void) | undefined): void =>
	controls.run(key, action, input, () => {
		onSent?.();
		return "";
	});

const LAUNCHES: ReadonlySet<string> = new Set(["spec", "start"]);
const instructed = (verb: Verb, instruction: string | undefined): object => {
	const text = instruction?.trim() ?? "";
	return text === "" || !LAUNCHES.has(verb.id) ? verb.input : { ...verb.input, instruction: text };
};

function VerbPress({ verb, id, controls, kind, instruction, onRun, lead = false }: { readonly verb: Verb; readonly id: string; readonly controls: Controls; readonly kind?: "primary" | "quiet" | "ghost"; readonly instruction?: string; readonly onRun?: () => void; readonly lead?: boolean }) {
	const key = verbKey(verb, id);
	const state = controls.state(key);
	return (
		<Press
			kind={kind ?? (verb.danger ? "danger" : "quiet")}
			size={lead ? "md" : "comfortable"}
			icon={verb.icon}
			busy={state.busy === true}
			{...(lead ? { className: LEAD } : {})}
			{...((state.failure ?? verb.title) === undefined ? {} : { title: state.failure ?? verb.title })}
			onClick={() => runWithWords(controls, key, verb.action, instructed(verb, instruction), onRun)}
		>
			{lead ? leadWord(verb.label) : verb.label}
		</Press>
	);
}

const verbItemsOf = (row: DrawnRow, controls: Controls): MenuItem[] =>
	hoverVerbsOf(row).map((verb) => ({ label: verb.label, danger: verb.danger === true, onSelect: () => controls.run(verbKey(verb, row.id), verb.action, verb.input) }));

/** The row's ⋯ in three groups: its verbs · Open in Linear / Open #PR · Copy id. */
const rowMenuOf = (row: DrawnRow, controls: Controls, hands: Hands): MenuEntry[] => {
	const pr = prRefOf(row);
	return menuGroups(
		verbItemsOf(row, controls),
		[
			...(row.url === null ? [] : [{ label: "Open in Linear", onSelect: () => hands.openOutside(row.url as string) }]),
			...(pr === null ? [] : [{ label: `Open ${pr.id}`, onSelect: () => hands.openPr(row) }]),
		],
		[{ label: "Copy id", onSelect: () => hands.copy(row.id) }],
	);
};

/** The #PR chip: the pull request the builder opened, opening its desk in Pull requests — beside on ⌘. */
function RefChip({ reference, onOpen }: { readonly reference: Ref; readonly onOpen: (how?: "beside") => void }) {
	return (
		<button type="button" data-ref-chip={reference.id} title={reference.url ?? reference.id} className="inline-flex cursor-pointer border-0 bg-transparent p-0" onClick={(event) => { event.stopPropagation(); onOpen(event.metaKey ? "beside" : undefined); }}>
			<Chip tone="accent">{reference.id}</Chip>
		</button>
	);
}

/* ——— the page ——— */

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
function ColumnHeaders() {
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

type Keys = {
	readonly focused: string | null;
	readonly onFocus: (id: string) => void;
	readonly onKeyDown: (row: DrawnRow, event: ReactKeyboardEvent<HTMLElement>) => void;
};

type CarryHand = {
	readonly carry: Carry;
	readonly zone: PlateId;
};

function Line({ node, depth, controls, stage, hands, folds, onFold, keys, carrying }: { readonly node: Node; readonly depth: number; readonly controls: Controls; readonly stage: Stage; readonly hands: Hands; readonly folds: ReadonlySet<string>; readonly onFold: (id: string) => void; readonly keys: Keys; readonly carrying: CarryHand | null }) {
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
				<span data-headline="" title={statusTitleOf(row)} className={cx("flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-meta", NARROW.headline)}>
					{row.pending ? (
						<span role="status" className="inline-flex items-center gap-1 text-muted"><Loader size="sm" label="Pending" /> Pending {row.pending}</span>
					) : (
						<span className="truncate">{factsOf(row)}</span>
					)}
				</span>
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
function PhoneLine({ node, depth, stage }: { readonly node: Node; readonly depth: number; readonly stage: Stage }) {
	const row = node.row as DrawnRow;
	return (
		<div data-ticket={row.id}>
			<div data-ticket-row={row.id} data-phone-row="" className="grid min-h-[52px] grid-cols-[14px_minmax(0,1fr)] items-center gap-x-[10px] border-b border-line px-4 py-2" style={depth === 0 ? undefined : { paddingLeft: 16 + depth * 16 }} onClick={() => stage.open(row.id)}>
				<StateDot state={row.state} className={dotClassOf(row.state)} />
				<span className="flex min-w-0 flex-col gap-[2px]">
					<span className="flex min-w-0 items-baseline gap-2"><span className="font-mono text-fact text-faint">{row.id}</span><span className="truncate text-row-title font-medium text-ink">{row.title}</span></span>
					<span className="truncate text-meta">{factsOf(row)}{ageOf(row.ageHours) === undefined ? null : <span className="text-faint"> · {ageOf(row.ageHours)}</span>}</span>
				</span>
			</div>
			{node.children.map((child) => <PhoneLine key={child.row.id} node={child} depth={depth + 1} stage={stage} />)}
		</div>
	);
}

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
const RAIL: Readonly<Record<"speccing" | "starting", { readonly label: string; readonly word: string; readonly icon: IconName }>> = {
	speccing: { label: "Spec lane", word: "Spec", icon: "pencil" },
	starting: { label: "Start lane", word: "Start", icon: "bolt" },
};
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

const readAgeWord = (ms: number | null): string => {
	if (ms === null) return "not read yet";
	const minutes = Math.round(ms / 60_000);
	return minutes < 1 ? "read just now" : `read ${minutes}m ago`;
};

const ZONE_STATUS = STATUS_OF_PLATE;

/** What letting go here does, in the ghost's words: `Medium → Urgent · stays in Now` · `Now → Next` · `stays Medium` · `Now → Not now`. */
export const intentOf = (row: DrawnRow, from: PlateId, to: PlateId, places: readonly Banded[], before: string | null): string => {
	if (to === "notNow") return from === to ? `stays in ${PLATE_LABEL.notNow}` : `${PLATE_LABEL[from]} → ${PLATE_LABEL.notNow}`;
	const band = bandOfDrop(places, before, row.priority);
	if (from === to) return band === null ? `stays ${PRIORITY_WORD[row.priority]}` : `${PRIORITY_WORD[row.priority]} → ${PRIORITY_WORD[band]} · stays in ${PLATE_LABEL[to]}`;
	return band === null ? `${PLATE_LABEL[from]} → ${PLATE_LABEL[to]}` : `${PLATE_LABEL[from]} → ${PLATE_LABEL[to]} · ${PRIORITY_WORD[row.priority]} → ${PRIORITY_WORD[band]}`;
};

const hasOwnKey = (event: ReactKeyboardEvent<HTMLElement>): boolean => event.target === event.currentTarget;

const handsOf = (stage: Stage, openExternal: OpenExternal): Hands => ({
	openPr: (row) => {
		const pr = prRefOf(row);
		if (pr === null) return;
		const desk = pr.id.replace(/^#/, "");
		if (stage.openDesk !== undefined) stage.openDesk({ context: "prs", desk }, "beside");
		else if (pr.url !== undefined) openOutside(openExternal, pr.url);
	},
	openOutside: (url) => openOutside(openExternal, url),
	copy: (text) => void navigator.clipboard?.writeText(text),
});

export default function BacklogView({ draw, dispatch, stage, filtersOpen = false }: RegionProps<BacklogDrawLike> & { readonly filtersOpen?: boolean }) {
	const context = useContextView();
	const { openExternal } = useRuntime();
	const screen = useScreen();
	const controls = useControls(dispatch);
	const [folded, setFolded] = useState<ReadonlySet<PlateId>>(() => readFolds(context.id));
	const [rowFolds, setRowFolds] = useState<ReadonlySet<string>>(new Set());
	const [focused, setFocused] = useState<string | null>(null);
	const rows = draw?.rows ?? [];
	const drawn = useMemo(() => (draw === null ? null : pageOf([...draw.rows])), [draw]);
	/* A tick that hands no draw keeps the page it drew last: the skeleton stands only before the first. */
	const lastDrawn = useRef(drawn);
	if (drawn !== null) lastDrawn.current = drawn;
	const screenOf = lastDrawn.current;
	const refresh = controls.state("refresh");
	const hands = useMemo(() => handsOf(stage, openExternal), [stage, openExternal]);
	const rowById = (id: string): DrawnRow | undefined => rows.find((row) => row.id === id);
	const togglePlate = (id: PlateId) =>
		setFolded((held) => {
			const next = new Set(held);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			writeFolds(context.id, next);
			return next;
		});
	const toggleRow = (id: string) =>
		setRowFolds((held) => {
			const next = new Set(held);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});

	/* Sorting is a write: one zone per plate; a drop into another plate is the plate's status (Not now a mute), into a band inside one the band. */
	const zones: readonly CarryZone[] = useMemo(
		() => (screenOf === null ? [] : PLATES.map((plate) => ({ zone: plate, label: PLATE_LABEL[plate], keys: flatten(screenOf[plate]).map(idOf) }))),
		[screenOf],
	);
	const placesOf = (zone: PlateId, carried: string): Banded[] => (zones.find((candidate) => candidate.zone === zone)?.keys ?? []).filter((key) => key !== carried).map((key) => rowById(key)).filter((row): row is DrawnRow => row !== undefined);
	const carry = useCarry({
		zones,
		enabled: screen.kind !== "phone",
		onDrop: ({ key, from, to, before }) => {
			const row = rowById(key);
			if (row === undefined) return;
			const source = from as PlateId;
			const target = to as PlateId;
			if (target === "notNow") {
				if (source !== "notNow") controls.run(controlKey("notNow", key), "notNow", { id: key });
				return;
			}
			const band = bandOfDrop(placesOf(target, key), before, row.priority);
			if (source === target) {
				if (band !== null) controls.run(controlKey("update", key), "update", { id: key, patch: { priority: band } });
				return;
			}
			if (source === "notNow") controls.run(controlKey("unmute", key), "unmute", { id: key });
			const status = ZONE_STATUS[target];
			const patch = { ...(row.status === status ? {} : { status }), ...(band === null ? {} : { priority: band }) };
			if (Object.keys(patch).length > 0) controls.run(controlKey("update", key), "update", { id: key, patch });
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
			const stepped = (direction: "up" | "down") => {
				const next = stepOf(row.priority, direction);
				if (next !== null) controls.run(controlKey("update", row.id), "update", { id: row.id, patch: { priority: next } });
			};
			const filed = (plate: keyof typeof STATUS_OF_PLATE) => {
				const status = STATUS_OF_PLATE[plate];
				if (row.status !== status) controls.run(controlKey("update", row.id), "update", { id: row.id, patch: { status } });
			};
			const handled: Readonly<Record<string, () => void>> = {
				ArrowDown: () => (event.metaKey ? stepped("down") : roving(event.currentTarget, 1)),
				ArrowUp: () => (event.metaKey ? stepped("up") : roving(event.currentTarget, -1)),
				Escape: () => { event.currentTarget.blur(); setFocused(null); },
				Enter: () => stage.open(row.id, event.metaKey ? "beside" : undefined),
				"1": () => filed("now"),
				"2": () => filed("next"),
				"3": () => filed("later"),
				"0": () => controls.run(controlKey(row.isMuted ? "unmute" : "notNow", row.id), row.isMuted ? "unmute" : "notNow", { id: row.id }),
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
					<ModeRail draw={draw} name="speccing" controls={controls} />
					<ModeRail draw={draw} name="starting" controls={controls} />
					<IconButton
						name="refresh"
						label="Refresh"
						size={14}
						disabled={refresh.busy === true}
						title={draw.restingUntil === null || draw.restingUntil === undefined ? readAgeWord(draw.readAge) : `${readAgeWord(draw.readAge)} — resting until ${new Date(draw.restingUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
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

// ---------------------------------------------------------------------------
// the desk
// ---------------------------------------------------------------------------

const NEEDS_BORDER = "border-amber";

/** Who the ticket waits for while a lane's start is pending. */
const PENDING_WORKER: Readonly<Record<LaneName, string>> = { spec: "spec worker", start: "builder", cleanup: "cleanup worker" };

/** The desk's first card: NEXT with the state's dot in its eyebrow, the state fact with the headline's detail under it, the situation's words and its press — an amber border only when Brian is needed, the press quiet. */
function NextCard({ row, controls, dispatch, stage, words, onSent }: { readonly row: DrawnRow; readonly controls: Controls; readonly dispatch: DeskProps["dispatch"]; readonly stage: Stage; readonly words: string; readonly onSent: () => void }) {
	const state = row.state;
	const lead = row.pending ? null : leadOf(row);
	const press = lead === null || lead.id === "stop" ? null : lead;
	const [refusal, setRefusal] = useState<string | null>(null);
	const ask = row.ask ?? null;
	const detail = detailOf(row);
	return (
		<div data-next="" data-state={state} className={cx("mt-5 grid grid-cols-[44px_minmax(0,1fr)_auto] items-start gap-3 rounded-card border bg-surface px-[14px] py-3 shadow-card", state === "needs" ? NEEDS_BORDER : "border-line-strong")}>
			<span className="inline-flex items-center gap-[6px] pt-[3px] text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint"><StateDot state={state} className={dotClassOf(state)} />Next</span>
			<span className="flex min-w-0 flex-col gap-2">
				<span className="text-pane-title font-medium text-ink">{stateFactOf(row)}</span>
				{detail === "" || ask !== null ? null : <span data-detail="" className="text-meta text-muted">{detail}</span>}
				{row.pending === null ? null : <span role="status" className="text-meta text-muted">Pending until the {PENDING_WORKER[row.pending]} starts.</span>}
				{ask === null ? null : (
					<span data-ask="" className="flex min-w-0 flex-col gap-2">
						<span className="whitespace-pre-wrap text-prose text-ink">{ask.question}</span>
						<AskAnswer ask={shapeOf(ask)} sessionId={ask.from} dispatch={dispatch} onOpen={() => stage.open(row.id)} onRefusal={setRefusal} />
						{refusal === null ? null : <span role="alert" className="text-note text-red">{refusal}</span>}
					</span>
				)}
				{row.instruction === null || ask !== null || row.draft !== null ? null : <span className="whitespace-pre-wrap text-meta text-muted">{row.instruction}</span>}
				{row.wait === null || row.wait === undefined ? null : <span className="text-meta text-muted">{row.wait}</span>}
			</span>
			<span className="inline-flex items-center gap-2">
				{press === null ? null : <VerbPress verb={press} id={row.id} controls={controls} instruction={words} onRun={onSent} />}
			</span>
		</div>
	);
}

type ProposalWords = { readonly title: string; readonly body: string };
type ProposalOf<K extends Proposal["kind"]> = Extract<Proposal, { kind: K }>;
const ticketText = (ticket: { readonly title: string; readonly body: string }) => `${ticket.title}\n${ticket.body}`;

/** What each kind of proposal reads as on the desk: its title and its body. */
const PROPOSAL_WORDS: Readonly<{ [K in Proposal["kind"]]: (draft: ProposalOf<K>) => ProposalWords }> = {
	spec: (draft) => ({ title: "Spec drafted", body: draft.body }),
	comment: (draft) => ({ title: "Proposes a comment", body: draft.text }),
	create: (draft) => ({ title: "Proposes tickets", body: draft.tickets.map(ticketText).join("\n\n") }),
	update: (draft) => ({ title: `Proposes an update to ${draft.id}`, body: JSON.stringify(draft.patch, null, 2) }),
};
const proposalWordsOf = (draft: Proposal): ProposalWords => (PROPOSAL_WORDS[draft.kind] as (draft: Proposal) => ProposalWords)(draft);

/** The proposal waiting for Brian — the drafted spec, most often — with Post and Discard. */
function DraftCard({ row, controls }: { readonly row: DrawnRow; readonly controls: Controls }) {
	const draft = row.draft;
	if (draft === null) return null;
	const words = proposalWordsOf(draft);
	const post: Verb = { id: "post", label: "Post", icon: "send", action: "post", input: { id: row.id } };
	const discard: Verb = { id: "discard", label: "Discard", icon: "x", action: "discard", input: { id: row.id }, danger: true };
	return (
		<section data-draft={row.id} aria-label={`${words.title} for ${row.id}`} className="mt-5 grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3">
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-row-title font-semibold text-ink">{words.title}</span>
				<Chip mono={false}>{draft.kind}</Chip>
			</div>
			<p className="m-0 whitespace-pre-wrap text-prose leading-[1.45] text-ink">{words.body}</p>
			<div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
				<VerbPress verb={post} id={row.id} controls={controls} kind="primary" />
				<VerbPress verb={discard} id={row.id} controls={controls} />
			</div>
		</section>
	);
}

/** A builder is on the sub-issue and the lane with it: what the desk counts as building. */
const isBuilding = (row: DrawnRow): boolean => row.state === "working" && row.sessions.start !== undefined;
const buildingCountOf = (children: readonly DrawnRow[]): number => children.filter(isBuilding).length;
const countWithBuilding = (children: readonly DrawnRow[]): string => {
	const building = buildingCountOf(children);
	return building === 0 ? `${children.length}` : `${children.length} · ${building} building`;
};

const SPLIT_INSTRUCTION = "Split this ticket into sub-issues: one per independently buildable piece, each with a title and a body, filed under this ticket through `actions.backlog.split`.";

/** The sub-issues under the ticket: Split asks the spec worker to cut it; each child opens, or starts where the lane would take it. */
function SubIssues({ row, children, controls, stage }: { readonly row: DrawnRow; readonly children: readonly DrawnRow[]; readonly controls: Controls; readonly stage: Stage }) {
	const split: Verb = { id: "split", label: "Split", icon: "shapes", action: "spec", input: { id: row.id, instruction: SPLIT_INSTRUCTION } };
	return (
		<section data-sub-issues="" aria-label="Sub-issues" className="mt-[22px]">
			<div className="flex items-center gap-3">
				<h2 className="m-0 text-row-title font-semibold text-ink">Sub-issues</h2>
				<span className="font-mono text-fact text-faint">{countWithBuilding(children)}</span>
				<span className="flex-1" />
				<VerbPress verb={split} id={row.id} controls={controls} />
			</div>
			{children.length === 0 ? <p className="m-0 mt-2 text-meta text-muted">None yet.</p> : (
				<ul className="m-0 mt-2 list-none p-0">
					{children.map((child) => (
						<li key={child.id} data-sub-issue={child.id} className="flex items-center gap-3 border-t border-line py-2">
							<StateDot state={child.state} />
							<button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left" onClick={() => stage.open(child.id)}>
								<span className="font-mono text-fact text-faint">{child.id}</span>
								<span className="truncate text-ui text-ink">{child.title}</span>
								<span className="truncate text-meta text-muted">{child.headline}</span>
							</button>
							{child.whyNot.start.length === 0 && child.press !== "start" && !isBuilding(child) ? <VerbPress verb={{ id: "start", label: "Start", icon: "bolt", action: "start", input: { id: child.id } }} id={child.id} controls={controls} /> : null}
							{child.press === null || child.press === "answer" ? null : <VerbPress verb={leadOf(child) as Verb} id={child.id} controls={controls} />}
							<Press kind="quiet" size="comfortable" icon="chevron_r" onClick={() => stage.open(child.id)}>Open</Press>
						</li>
					))}
				</ul>
			)}
		</section>
	);
}

const hoursSince = (at: string, now: number): number => Math.max(0, now - Date.parse(at)) / 3_600_000;

/** The Spec card's stamp: when the spec was posted, else whether one stands. */
const specStampOf = (row: DrawnRow, now: number): string => {
	const spec = row.spec ?? null;
	if (spec !== null) return `posted to Linear ${ageOf(hoursSince(spec.at, now)) ?? "just now"} ago`;
	return row.isSpecced ? "specced" : "no spec";
};

/** What stands where no spec was posted yet. */
const specNoteOf = (row: DrawnRow): string => (row.isSpecced ? "The spec stands on the ticket." : "Nothing posted yet — Spec writes one.");

/** The posted spec: the spec worker's last comment on the ticket, and when it was posted — and, on a ticket changed since, Spec stands. */
function SpecCard({ row, now, controls }: { readonly row: DrawnRow; readonly now: number; readonly controls: Controls }) {
	const spec = row.spec ?? null;
	return (
		<section data-spec="" aria-label="Spec" className="mt-[22px]">
			<div className="flex items-center gap-3">
				<h2 className="m-0 text-row-title font-semibold text-ink">Spec</h2>
				<span className="font-mono text-fact text-faint">{specStampOf(row, now)}</span>
				{row.changedSinceSpec ? <span className="font-mono text-fact text-amber">changed since</span> : null}
				{row.changedSinceSpec && row.pending === null ? <><span className="flex-1" /><VerbPress verb={keepVerbOf(row)} id={row.id} controls={controls} /></> : null}
			</div>
			{spec === null ? <p className="m-0 mt-2 text-meta text-muted">{specNoteOf(row)}</p> : <p className="m-0 mt-2 whitespace-pre-wrap text-prose leading-[1.45] text-ink">{spec.body}</p>}
		</section>
	);
}

/** Where a lane's session stands, as its crew chip says: the spec worker's here (on the board, running or resting) or gone; the builder's with Workers, building or resting. State words capitalized where they stand as one. */
type Crew = { readonly session: Session | undefined; readonly onBoard: ReadonlySet<string> };
type Standing = { readonly holds: (crew: Crew) => boolean; readonly fact: string };
const hasNone = (crew: Crew) => crew.session === undefined;
const isRunning = (crew: Crew) => crew.session !== undefined && crew.session.running;
const isOffBoard = (crew: Crew) => crew.session !== undefined && !crew.onBoard.has(crew.session.id);
const SPEC_STANDING: readonly Standing[] = [
	{ holds: hasNone, fact: "none yet" },
	{ holds: isOffBoard, fact: "Gone" },
	{ holds: isRunning, fact: "Running · here" },
	{ holds: () => true, fact: "Resting · here" },
];
const BUILDER_STANDING: readonly Standing[] = [
	{ holds: hasNone, fact: "none yet" },
	{ holds: isRunning, fact: "Building · Workers" },
	{ holds: () => true, fact: "Resting · Workers" },
];
/** Every table ends in an entry that always holds, so the standing is total. */
const standingOf = (table: readonly Standing[], crew: Crew): string => (table.find((entry) => entry.holds(crew)) ?? table[table.length - 1]).fact;

/** The crew strip in the conversation's head: `spec` inline, `builder` beside through the shell's session door, `reviewer` the PR's desk in Pull requests beside — or the PR's page until a desk exists. */
function CrewStrip({ row, onBoard, stage, hands }: { readonly row: DrawnRow; readonly onBoard: ReadonlySet<string>; readonly stage: Stage; readonly hands: Hands }) {
	const builder = row.sessions.start;
	const pr = prRefOf(row);
	const openBuilder = builder === undefined || stage.openSession === undefined ? null : () => stage.openSession?.(builder.id, "beside");
	const chip = (label: string, fact: string, icon: IconName, onPress: (() => void) | null) => (
		<button key={label} type="button" data-crew={label} disabled={onPress === null} className="inline-flex h-7 cursor-pointer items-center gap-[6px] rounded-press border border-line bg-transparent px-2 text-note text-muted hover:bg-hover hover:text-ink disabled:cursor-default disabled:opacity-60" onClick={onPress ?? undefined}>
			<Icon name={icon} size={12} />
			<span className="text-ink">{label}</span>
			<span className="font-mono text-fact text-faint">{fact}</span>
		</button>
	);
	return (
		<div data-crew-strip="" className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 tablet:flex-col tablet:items-stretch phone:flex-col phone:items-stretch">
			{chip("spec", standingOf(SPEC_STANDING, { session: row.sessions.spec, onBoard }), "pencil", null)}
			{chip("builder", standingOf(BUILDER_STANDING, { session: builder, onBoard }), "bolt", openBuilder)}
			{chip("reviewer", pr === null ? "no PR yet" : `${pr.id} · Pull requests`, "eye", pr === null ? null : () => hands.openPr(row))}
		</div>
	);
}

const facts = (row: DrawnRow, children: readonly DrawnRow[]): { readonly label: string; readonly value: string }[] => [
	{ label: "Priority", value: PRIORITY_WORD[row.priority] },
	...(row.project === null ? [] : [{ label: "Project", value: row.project }]),
	{ label: "Status", value: `${STATUS_WORD[row.status]} · ${PLATE_LABEL[row.plate]}` },
	...(row.cycle === null || row.cycle === undefined ? [] : [{ label: "Cycle", value: String(row.cycle) }]),
	...(children.length === 0 ? [] : [{ label: "Sub-issues", value: countWithBuilding(children) }]),
	{ label: "Assignee", value: row.isMine ? assigneeWord("me") : "Someone else" },
];

export function Desk(props: DeskProps<BacklogDrawLike>) {
	if (props.staged === "filters") return <BacklogView {...props} filtersOpen />;
	return <TicketDesk {...props} />;
}

function TicketDesk({ draw, dispatch, staged, stage, Conversation }: DeskProps<BacklogDrawLike>) {
	const context = useContextView();
	const screen = useScreen();
	const controls = useControls(async (action, input) => { const result = await dispatch(action, input); if (action === "notNow") stage.close(); return result; });
	const onBoard = useMemo(() => new Set(context.sessions.map((session) => session.id)), [context.sessions]);
	const { openExternal } = useRuntime();
	const hands = useMemo(() => handsOf(stage, openExternal), [stage, openExternal]);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	const [menu, setMenu] = useState(false);
	const [words, setWords] = useState("");
	useEffect(() => {
		void dispatchRef.current("refresh", {}).catch(() => {});
		setWords("");
	}, [staged]);
	const now = useNow();
	const row = draw?.rows.find((candidate) => candidate.id === staged);
	if (draw === null) return null;
	if (row === undefined) return <EmptyState icon="list" verb={<Press kind="quiet" size="sm" onClick={() => stage.close()}>Back to the board</Press>}>{staged} is not on the page</EmptyState>;
	const page = pageOf([...draw.rows]);
	const plateRows = flatten(page[row.plate]);
	const position = plateRows.findIndex((candidate) => candidate.id === row.id) + 1;
	const children = draw.rows.filter((candidate) => candidate.parent === row.id);
	const pr = prRefOf(row);
	const menuItems: MenuItem[] = ticketRows(row, [], { dispatch: (action, input) => controls.run(controlKey(action, row.id), action, input), open: (id, how) => stage.open(id, how), openPr: hands.openPr, openOutside: hands.openOutside, copy: hands.copy }).map((item) => ({ label: item.title, onSelect: () => { item.onSelect(); } }));
	const spec = row.sessions.spec;
	const conversation = spec !== undefined && onBoard.has(spec.id) ? spec.id : null;
	const sent = () => setWords("");
	const strip = <CrewStrip row={row} onBoard={onBoard} stage={stage} hands={hands} />;
	return (
		<div data-desk={row.id} aria-busy={Boolean(row.pending) || undefined} className="flex min-h-0 flex-1 flex-col">
			<div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3 phone:h-auto phone:flex-wrap phone:py-2">
				<span className="flex items-center gap-2 text-note text-muted">
					<span className="font-semibold text-ink">Backlog</span>
					<span className="text-faint">›</span>
					{row.url === null ? <span className="font-mono">{row.id}</span> : <Link href={row.url} label={`${row.id} in Linear`} className="font-mono">{row.id}</Link>}
				</span>
				<span data-position="" className="font-mono text-fact text-faint">{PLATE_LABEL[row.plate]} · {position} of {plateRows.length}</span>
				<span className="flex-1" />
				<span data-state-word="" className="inline-flex items-center gap-[6px] whitespace-nowrap text-note text-muted">
					{row.pending ? <Loader size="sm" label="Pending" /> : <StateDot state={row.state} />}
					{row.pending ? `Pending ${row.pending}` : stateFactOf(row)}
				</span>
				{pr === null ? null : <RefChip reference={pr} onOpen={() => hands.openPr(row)} />}
				<IconButton name="split" label="Open beside" size={16} onClick={() => stage.open(row.id, "beside")} />
				<IconButton name="dots" label="More" size={16} active={menu} onClick={() => setMenu((held) => !held)} />
				{menu ? (
					<div className="absolute right-2 top-11 z-[3]" onClick={() => setMenu(false)}>
						<Menu items={[...menuItems, { label: "Close", onSelect: () => stage.close() }]} />
					</div>
				) : null}
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className={cx("mx-auto flex min-h-full w-[800px] max-w-full flex-col px-5 pb-5 pt-[26px]", screen.kind === "phone" && "px-4 pt-4")}>
					<h1 className="m-0 text-[21px] font-semibold leading-[1.3] text-ink">
						<span className="mr-2 font-mono text-[15px] font-normal text-faint">{row.id}</span>
						{row.title}
					</h1>
					<dl data-facts="" className="mt-[6px] flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-note text-muted">
						{facts(row, children).map((fact) => (
							<div key={fact.label} className="inline-flex items-center gap-[6px]">
								<dt className="text-faint">{fact.label}</dt>
								<dd className="m-0">{fact.value}</dd>
							</div>
						))}
					</dl>
					{row.actionError ? <div role="alert" className="mt-4 text-note text-red">{row.actionError}</div> : null}
					<NextCard row={row} controls={controls} dispatch={dispatch} stage={stage} words={words} onSent={sent} />
					<DraftCard row={row} controls={controls} />
					<SubIssues row={row} children={children} controls={controls} stage={stage} />
					<SpecCard row={row} now={now} controls={controls} />
					<section data-ticket-body="" aria-label="Ticket" className="mt-[22px]">
						<div className="flex items-baseline gap-3">
							<h2 className="m-0 text-row-title font-semibold text-ink">Ticket</h2>
							{row.url === null ? null : <Link href={row.url} variant="accent" leaves label={`Open ${row.id} in Linear`} className="font-mono text-fact">Open in Linear</Link>}
						</div>
						<Prose>{row.body === undefined || row.body === "" ? "No description." : row.body}</Prose>
					</section>
					{conversation === null ? (
						<>
							{spec === undefined ? null : <div role="status" className="mt-[22px] text-note text-muted">The spec worker is no longer on the board — Spec starts a new one.</div>}
							{strip}
							<FirstMessage row={row} controls={controls} words={words} onWords={setWords} />
						</>
					) : (
						<div className="mt-[22px] flex min-h-0 flex-1 flex-col">
							<Conversation key={conversation} sessionId={conversation} head={strip} />
						</div>
					)}
				</div>
			</div>
		</div>
	);
}

/** The composer before there is a conversation: the words ride the verb — Spec on an unspecced ticket, Start on a specced one in Now — as the worker's instruction. */
function FirstMessage({ row, controls, words, onWords }: { readonly row: DrawnRow; readonly controls: Controls; readonly words: string; readonly onWords: (words: string) => void }) {
	const verb: Verb = row.isSpecced && row.plate === "now"
		? { id: "start", label: "Start", icon: "bolt", action: "start", input: { id: row.id } }
		: { id: "spec", label: "Spec", icon: "pencil", action: "spec", input: { id: row.id } };
	const key = verbKey(verb, row.id);
	const state = controls.state(key);
	const busy = state.busy === true;
	const send = () => {
		const message = words.trim();
		if (message === "" || busy) return;
		runWithWords(controls, key, verb.action, { id: row.id, instruction: message }, () => onWords(""));
	};
	return (
		<div className="mt-auto flex flex-col gap-[6px] pt-[22px]" data-first-message={row.id}>
			<div className="rounded-pane border border-line-strong bg-surface shadow-card" aria-busy={busy || undefined}>
				<textarea
					className="block w-full resize-none border-0 bg-transparent px-[14px] pb-1 pt-3 font-sans text-pane-title font-normal text-ink outline-none placeholder:text-faint"
					rows={Math.min(6, Math.max(1, words.split("\n").length))}
					value={words}
					disabled={busy}
					placeholder={`Say what you want done on ${row.id}`}
					onInput={(event) => onWords((event.target as HTMLTextAreaElement).value)}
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
					<Press kind="primary" size="comfortable" icon={verb.icon} busy={busy} disabled={busy || words.trim() === ""} onClick={send}>
						{verb.label}
					</Press>
				</div>
			</div>
			{state.failure === undefined ? null : <div className="text-note text-red">{state.failure}</div>}
		</div>
	);
}

export { presentBacklog as present } from "./presentation";
