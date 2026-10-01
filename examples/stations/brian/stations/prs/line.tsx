// line.tsx — one PR on one 40px line: dot · #id · title · [N stacked] · Next · gate bar · age · acts, every column but the title fixed so nothing moves between rows or under the pointer (PR lane density, 2026-09-14); the refusal under it on the same columns; stacks folded as children. Imports presentation, page, view, verbs, PrFilters.

import { useState, type ReactNode } from "react";
import { type AgeTone, controlKey, type Controls, cx, Icon, LandingBar, type LifeState, Link, Loader, MenuButton, type RegionProps, StateDot, Switch, Tip, useRuntime } from "tend/kit";

import { countOf as countOfTree } from "./lib/lanes/tree";
import type { Node } from "./page";
import { prFilterKey } from "./pr-filters";
import { PrAuthor } from "./PrFilters";
import { prAge, stateOf } from "./presentation";
import { GATE_LABEL, isMergedRow, type Gate, type GateId, type Row, type Tone } from "./view";
import { CloseConfirm, closeVerbsOf, failureOf, HIT_32, hoverVerbsOf, leadOf, leadPressOf, rowMenuOf } from "./verbs";

type Stage = RegionProps["stage"];

/* The amber dot on a row that needs him carries a halo, so it is found down a long page. */
const HALO = "shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-amber)_22%,transparent)]";
export const dotClassOf = (state: LifeState): string | undefined => (state === "needs" ? HALO : undefined);

/* The Next column: the gate's name in the legend's mono voice, then the reason in ink — the tone is the bar's and the plate's to carry, not the words'. A headline that names no gate (a live lane, a pending press, a memory) keeps its first fact in its source's tone (R15); the trailing facts are muted either way. */
const FACT_TONE: Readonly<Record<Tone, string>> = { bad: "text-red", warn: "text-amber", ok: "text-green", none: "text-muted" };
/** The headline's facts, one per ` · `. */
export const headlineFactsOf = (row: Row): string[] => row.headline.split(" · ").filter((text) => text.length > 0);
const factsOf = (row: Row): ReactNode =>
	headlineFactsOf(row).map((text, index) => (
		<span key={index}>
			{index > 0 ? <span className="text-faint"> · </span> : null}
			<span className={index > 0 ? "text-muted" : row.headlineGate === null ? FACT_TONE[row.headlineTone] : "text-ink"}>{text}</span>
		</span>
	));
const gateWord = (gate: GateId | null): ReactNode => (gate === null ? null : <span className="flex-none font-mono text-fact text-faint">{GATE_LABEL[gate]}</span>);

/* The gate bar (R14, redrawn): the kit's table size under its legend, on Brian's rows only — a market row's Rebase and Merge are always hollow and would read as broken. */
const SEGMENT_WORD: Readonly<Record<Tone, string>> = { bad: "needs work", warn: "waiting", ok: "passed", none: "not yet" };
const barLabelOf = (gates: readonly Gate[]): string => gates.map((gate) => `${GATE_LABEL[gate.id]} ${SEGMENT_WORD[gate.tone]}`).join(" · ");

export const ageOf = (row: Row): string => prAge(row.waitingHours) ?? "";
const AGE_TONE: Readonly<Record<AgeTone, string>> = { plain: "text-faint", warm: "text-amber", hot: "text-red" };

/** Warm from 24h and hot from 72h on a row that waits on Brian; plain everywhere else. */
const ageToneOf = (row: Row): AgeTone => {
	if (row.plate !== "needsYou") return "plain";
	return row.waitingHours >= 72 ? "hot" : row.waitingHours >= 24 ? "warm" : "plain";
};

function ChildFrame({ children }: { readonly children: ReactNode }) {
	return (
		<div className="relative pl-9 phone:pl-4">
			<span aria-hidden="true" className="absolute left-[26px] -top-1 h-[26px] w-3 rounded-bl-[6px] border-b-[1.5px] border-l-[1.5px] border-line-strong phone:hidden" />
			{children}
		</div>
	);
}

/** The fold chip after a title: a chevron and `N stacked` — the PRs under this one, never its lane row (R17). */
function FoldChip({ count, open, onToggle }: { readonly count: number; readonly open: boolean; readonly onToggle: () => void }) {
	const word = `${count} stacked`;
	return (
		<span className="phone:hidden @max-[640px]/prs:hidden">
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


/* The line's columns: dot 14 (the dot centred, as the Backlog's) · #id 42 · title · Next 260 · bar 169 · age 44 · acts 212, 10px apart, on one 40px line — the title the one growing track, Next fixed to its widest phrase, and whatever lines up with a column (the legend, a refusal) placed in the grid, never padded to it. Under 1100px the Next goes under the title, the bar goes, the acts stand beside both lines; under 640px the acts narrow to the lead and ⋯. */
export const COLUMNS = cx(
	"grid gap-x-[10px] pl-[10px] pr-2",
	"grid-cols-[14px_42px_minmax(0,1fr)_260px_169px_44px_212px]",
	"@max-[1100px]/prs:grid-cols-[14px_42px_minmax(0,1fr)_44px_212px]",
	"@max-[640px]/prs:grid-cols-[14px_42px_minmax(0,1fr)_44px_140px]",
);
const LINE = cx(
	COLUMNS,
	"group h-10 items-center rounded-press hover:bg-hover",
	"@max-[1100px]/prs:h-auto @max-[1100px]/prs:grid-rows-[20px_18px] @max-[1100px]/prs:py-[6px]",
);
/* The refusal under a line stands on the same columns, from the number's. */
const REFUSAL = "col-start-2 -col-end-1";
/* Under 1100px every cell names its column: the acts span both rows, and a grid places a row-spanning cell before the auto-flowing ones. */
const NARROW = { dot: "justify-self-center @max-[1100px]/prs:col-[1] @max-[1100px]/prs:row-[1]", num: "@max-[1100px]/prs:col-[2] @max-[1100px]/prs:row-[1]", words: "@max-[1100px]/prs:col-[3] @max-[1100px]/prs:row-[1]", next: "@max-[1100px]/prs:col-[3] @max-[1100px]/prs:row-[2]", age: "@max-[1100px]/prs:col-[4] @max-[1100px]/prs:row-[1]", acts: "@max-[1100px]/prs:col-[5] @max-[1100px]/prs:row-[1/3]" };
const ACTS_W = "w-[212px] @max-[640px]/prs:w-[140px]";

export function Line({ node, depth, controls, stage, folds, onFold }: { readonly node: Node; readonly depth: number; readonly controls: Controls; readonly stage: Stage; readonly folds: ReadonlySet<number>; readonly onFold: (pr: number) => void }) {
	const row = node.row;
	const key = String(row.number);
	const lead = row.pending ? null : leadOf(row);
	const hovered = hoverVerbsOf(row);
	const stacked = countOfTree(node.children);
	const open = !folds.has(row.number);
	const [menuOpen, setMenuOpen] = useState(false);
	const [isClosing, setClosing] = useState(false);
	const { openExternal } = useRuntime();
	/* A lone PR's lane row folds with its plate: no chip counts it (R17). */
	const chip = stacked > 0 ? <FoldChip count={stacked} open={open} onToggle={() => onFold(row.number)} /> : undefined;
	const refusal = row.actionError ?? [...(lead === null ? [] : [lead]), ...hovered, ...closeVerbsOf(row)].map(failureOf(controls, row.number)).find(Boolean);
	const leadPress = leadPressOf(row, lead, controls, () => stage.open(key));
	const draftKey = controlKey("set-draft", key);
	const state = stateOf(row);
	const line = (
		<>
			<div
				className={cx(LINE, menuOpen && "bg-hover")}
				onClick={() => stage.open(key)}
				onClickCapture={(event) => {
					if (!event.metaKey || (event.target instanceof Element && event.target.closest("a, button, input, textarea, select, label") !== null)) return;
					event.stopPropagation();
					event.preventDefault();
					stage.open(key, "tab");
				}}
			>
				<StateDot state={state} className={cx(NARROW.dot, dotClassOf(state))} />
				<span className={cx("font-mono text-fact text-faint", NARROW.num)} onClick={(event) => event.stopPropagation()}>
					<Link href={row.url} label={`#${row.number} on GitHub`}>#{row.number}</Link>
				</span>
				<span className={cx("flex min-w-0 items-center", NARROW.words)}>
					<span className="truncate text-row-title font-medium text-ink">{row.title}</span>
					{chip === undefined ? null : <span className="flex-none">{chip}</span>}
					{depth === 0 && row.stackedOn !== null && row.parent === null ? <span className="ml-2 flex-none font-mono text-fact text-muted" title={`Stacked on PR #${row.stackedOn}`}>on #{row.stackedOn}</span> : null}
					{row.land === null ? null : <span data-land="" className="ml-2 flex-none truncate text-fact text-muted" title={row.land.reason}>{row.land.reason}</span>}
				</span>
				<Tip text={row.headline}><span data-next="" className={cx("flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-meta", NARROW.next)}>
					{row.pending ? (
						<span role="status" className="inline-flex items-center gap-1 text-muted"><Loader size="sm" label="Pending" /> {row.headline}</span>
					) : (
						<>
							{gateWord(row.headlineGate)}
							{row.isMine ? null : <PrAuthor author={row.author} onSelect={() => stage.open(prFilterKey({ authors: [row.author], statuses: [] }))} />}
							<span className="truncate">{factsOf(row)}</span>
						</>
					)}
				</span></Tip>
				<span className="@max-[1100px]/prs:hidden">{row.isMine ? <LandingBar size="table" steps={row.gates.map((gate) => gate.tone)} title={barLabelOf(row.gates)} /> : null}</span>
				<span className={cx("text-right font-mono text-fact tabular-nums", AGE_TONE[ageToneOf(row)], NARROW.age)}>{ageOf(row)}</span>
				<span data-acts="" className={cx("flex items-center justify-between self-center", ACTS_W, NARROW.acts)} onClick={(event) => event.stopPropagation()}>
					<span className="@max-[640px]/prs:hidden">
						{row.isMine && !isMergedRow(row) ? (
							<Switch
								label="Draft"
								labelClassName="font-mono text-fact text-faint"
								on={row.isDraft}
								title={row.isDraft ? "Mark ready for review" : "Convert to draft"}
								onFlip={(on) => controls.run(draftKey, "set-draft", { pr: row.number, draft: on })}
							/>
						) : null}
					</span>
					<span className="flex items-center gap-1">
						{leadPress === undefined ? null : <span data-lead="">{leadPress}</span>}
						<MenuButton items={rowMenuOf(row, controls, openExternal, () => setClosing(true))} label={`More on #${row.number}`} onOpenChange={setMenuOpen} className={HIT_32} />
					</span>
					{isClosing ? <CloseConfirm row={row} controls={controls} onDone={() => setClosing(false)} /> : null}
				</span>
			</div>
			{refusal === undefined ? null : <div role="alert" className={cx(COLUMNS, "pb-1 text-note text-red")}><span className={REFUSAL}>{refusal}</span></div>}
		</>
	);
	const subtree = (
		<div data-pr={row.number} aria-busy={Boolean(row.pending) || undefined}>
			{line}
			{open ? node.children.map((child) => <Line key={child.row.number} node={child} depth={depth + 1} controls={controls} stage={stage} folds={folds} onFold={onFold} />) : null}
		</div>
	);
	return depth === 0 ? subtree : <ChildFrame>{subtree}</ChildFrame>;
}
