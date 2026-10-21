
import { useState, type ReactNode } from "react";
import { type AgeTone, controlKey, type Controls, cx, Icon, LandingBar, type LifeState, Link, Loader, MenuButton, type RegionProps, StateDot, Switch, Tip, useRuntime } from "tend/kit";

import { countOf as countOfTree } from "./lib/lanes/tree";
import { controlOf, isAutoMergeOn } from "./intents";
import { attentionOf, type Node } from "./page";
import { prFilterKey } from "./pr-filters";
import { PrAuthor, ProjectChip } from "./PrFilters";
import type { Project } from "./lib/projects";
import { plateFactOf, prAge } from "./presentation";
import { GATE_LABEL, leadOf } from "./view-presentation";
import type { Gate, GateId, Row, Tone } from "./view";
import { CloseConfirm, closeVerbsOf, failureOf, HIT_32, hoverVerbsOf, leadPressOf, rewriteVerbsOf, rowMenuOf } from "./verbs";

type Stage = RegionProps["stage"];

const HALO = "shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-amber)_22%,transparent)]";
export const dotClassOf = (state: LifeState): string | undefined => (state === "needs" ? HALO : undefined);

const FACT_TONE: Readonly<Record<Tone, string>> = { bad: "text-red", warn: "text-amber", ok: "text-green", none: "text-muted" };
export const headlineFactsOf = (row: Row): string[] => row.headline.split(" · ").filter((text) => text.length > 0);
const factsOf = (row: Row): ReactNode =>
	headlineFactsOf(row).map((text, index) => (
		<span key={index}>
			{index > 0 ? <span className="text-faint"> · </span> : null}
			<span className={index > 0 ? "text-muted" : row.headlineGate === null ? FACT_TONE[row.headlineTone] : "text-ink"}>{text}</span>
		</span>
	));
const plateWord = (row: Row): ReactNode => {
	const fact = plateFactOf(row);
	return fact === null ? null : <span data-plate-fact="" className="flex-none text-muted">{fact}</span>;
};
const gateWord = (gate: GateId | null): ReactNode => (gate === null ? null : <span className="flex-none font-mono text-fact text-faint">{GATE_LABEL[gate]}</span>);

const SEGMENT_WORD: Readonly<Record<Tone, string>> = { bad: "needs work", warn: "waiting", ok: "passed", none: "not yet" };
const barLabelOf = (gates: readonly Gate[]): string => gates.map((gate) => `${GATE_LABEL[gate.id]} ${SEGMENT_WORD[gate.tone]}`).join(" · ");

export const ageOf = (row: Row): string => prAge(row.waitingHours) ?? "";
const AGE_TONE: Readonly<Record<AgeTone, string>> = { plain: "text-faint", warm: "text-amber", hot: "text-red" };

const ageToneOf = (row: Row): AgeTone => {
	if (attentionOf(row) !== "needs") return "plain";
	return row.waitingHours >= 72 ? "hot" : row.waitingHours >= 24 ? "warm" : "plain";
};

export function Why({ row }: { readonly row: Row }) {
	return (
		<section aria-label={`Why #${row.number} is here`} className="flex flex-col gap-[2px] text-note text-muted">
			<span className="font-medium text-ink">{row.headline}</span>
			{row.why.map((line) => <span key={line.row}>not <em>{line.row}</em>: {line.failed.reason}</span>)}
			{[row.work.fix.suspended, row.work.review.suspended].filter((line) => line !== null).map((line) => <span key={line}>{line}</span>)}
		</section>
	);
}

function ChildFrame({ children }: { readonly children: ReactNode }) {
	return (
		<div className="relative pl-9 phone:pl-4">
			<span aria-hidden="true" className="absolute left-[26px] -top-1 h-[26px] w-3 rounded-bl-[6px] border-b-[1.5px] border-l-[1.5px] border-line-strong phone:hidden" />
			{children}
		</div>
	);
}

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


export const COLUMNS = cx(
	"grid gap-x-[10px] pl-[10px] pr-2",
	"grid-cols-[14px_42px_minmax(0,1fr)_260px_169px_44px_316px]",
	"@max-[1100px]/prs:grid-cols-[14px_42px_minmax(0,1fr)_44px_316px]",
	"@max-[640px]/prs:grid-cols-[14px_42px_minmax(0,1fr)_44px_140px]",
);
const LINE = cx(
	COLUMNS,
	"group h-10 items-center rounded-press hover:bg-hover",
	"@max-[1100px]/prs:h-auto @max-[1100px]/prs:grid-rows-[20px_18px] @max-[1100px]/prs:py-[6px]",
);
const REFUSAL = "col-start-2 -col-end-1";
const NARROW = { dot: "justify-self-center @max-[1100px]/prs:col-[1] @max-[1100px]/prs:row-[1]", num: "@max-[1100px]/prs:col-[2] @max-[1100px]/prs:row-[1]", words: "@max-[1100px]/prs:col-[3] @max-[1100px]/prs:row-[1]", next: "@max-[1100px]/prs:col-[3] @max-[1100px]/prs:row-[2]", age: "@max-[1100px]/prs:col-[4] @max-[1100px]/prs:row-[1]", acts: "@max-[1100px]/prs:col-[5] @max-[1100px]/prs:row-[1/3]" };
const ACTS_W = "w-[316px] @max-[640px]/prs:w-[140px]";

export function Line({ node, depth, project = null, controls, stage, folds, onFold }: { readonly node: Node; readonly depth: number; readonly project?: Project | null; readonly controls: Controls; readonly stage: Stage; readonly folds: ReadonlySet<number>; readonly onFold: (pr: number) => void }) {
	const row = node.row;
	const key = String(row.number);
	const lead = row.pending ? null : leadOf(row);
	const hovered = hoverVerbsOf(row);
	const stacked = countOfTree(node.children);
	const open = !folds.has(row.number);
	const [menuOpen, setMenuOpen] = useState(false);
	const [isClosing, setClosing] = useState(false);
	const [isWhyOpen, setWhyOpen] = useState(false);
	const { openExternal } = useRuntime();
	const chip = stacked > 0 ? <FoldChip count={stacked} open={open} onToggle={() => onFold(row.number)} /> : undefined;
	const refusal = row.actionError ?? [...(lead === null ? [] : [lead]), ...hovered, ...rewriteVerbsOf(row), ...closeVerbsOf(row)].map(failureOf(controls, row.number)).find(Boolean);
	const leadPress = leadPressOf(row, lead, controls, () => stage.open(key));
	const draftKey = controlKey("set-draft", key);
	const autoMergeKey = controlOf("auto-merge", row.number);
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
				<button type="button" aria-label={`Why #${row.number} is here`} aria-expanded={isWhyOpen} className={cx("flex cursor-pointer border-0 bg-transparent p-0", NARROW.dot)} onClick={(event) => { event.stopPropagation(); setWhyOpen(!isWhyOpen); }}>
					<StateDot state={row.state} className={dotClassOf(row.state)} />
				</button>
				<span className={cx("font-mono text-fact text-faint", NARROW.num)} onClick={(event) => event.stopPropagation()}>
					<Link href={row.url} label={`#${row.number} on GitHub`}>#{row.number}</Link>
				</span>
				<span className={cx("flex min-w-0 items-center", NARROW.words)}>
					{project === null ? null : <ProjectChip project={project.name} onSelect={() => stage.open(prFilterKey({ authors: [], statuses: [], projects: [project.name] }))} />}
					<span className="truncate text-row-title font-medium text-ink">{row.title}</span>
					{chip === undefined ? null : <span className="flex-none">{chip}</span>}
					{depth === 0 && row.stackedOn !== null && row.parent === null ? <span className="ml-2 flex-none font-mono text-fact text-muted" title={`Stacked on PR #${row.stackedOn}`}>on #{row.stackedOn}</span> : null}
				</span>
				<Tip text={row.headline}><span data-next="" className={cx("flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-meta", NARROW.next)}>
					{row.pending ? (
						<span role="status" className="inline-flex items-center gap-1 text-muted"><Loader size="sm" label="Pending" /> {row.headline}</span>
					) : (
						<>
							{plateWord(row)}
							{gateWord(row.headlineGate)}
							{row.isMine ? null : <PrAuthor author={row.author} onSelect={() => stage.open(prFilterKey({ authors: [row.author], statuses: [] }))} />}
							<span className="truncate">{factsOf(row)}</span>
						</>
					)}
				</span></Tip>
				<span className="@max-[1100px]/prs:hidden">{row.isMine ? <LandingBar size="table" steps={row.gates.map((gate) => gate.tone)} title={barLabelOf(row.gates)} /> : null}</span>
				<span className={cx("text-right font-mono text-fact tabular-nums", AGE_TONE[ageToneOf(row)], NARROW.age)}>{ageOf(row)}</span>
				<span data-acts="" className={cx("flex items-center justify-between self-center", ACTS_W, NARROW.acts)} onClick={(event) => event.stopPropagation()}>
					<span className="flex items-center gap-3 @max-[640px]/prs:hidden">
						{row.isMine ? (
							<>
								<Switch
									label="Draft"
									labelClassName="font-mono text-fact text-faint"
									on={row.isDraft}
									title={row.isDraft ? "Mark ready for review" : "Convert to draft"}
									onFlip={(on) => controls.run(draftKey, "set-draft", { pr: row.number, draft: on })}
								/>
								<Switch
									label="Auto merge"
									labelClassName="font-mono text-fact text-faint"
									on={isAutoMergeOn(row)}
									busy={controls.state(autoMergeKey).busy === true}
									title={isAutoMergeOn(row) ? "Turn auto merge off" : "Turn auto merge on"}
									onFlip={(on) => controls.run(autoMergeKey, "auto-merge", { pr: row.number, on })}
								/>
							</>
						) : null}
					</span>
					<span className="flex items-center gap-1">
						{leadPress === undefined ? null : <span data-lead="">{leadPress}</span>}
						<MenuButton items={rowMenuOf(row, controls, openExternal, () => setClosing(true))} label={`More on #${row.number}`} onOpenChange={setMenuOpen} className={HIT_32} />
					</span>
					{isClosing ? <CloseConfirm row={row} controls={controls} onDone={() => setClosing(false)} /> : null}
				</span>
			</div>
			{isWhyOpen ? <div className={cx(COLUMNS, "pb-2")}><span className={REFUSAL}><Why row={row} /></span></div> : null}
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
