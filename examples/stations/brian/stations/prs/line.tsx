
import { useState, type ReactNode } from "react";
import { Chip, type Controls, cx, Icon, type LifeState, Link, Loader, MenuButton, type RegionProps, StateDot, Tip, useRuntime } from "tend/kit";

import { countOf as countOfTree } from "./lib/lanes/tree";
import { isAutoMergeOn } from "./intents";
import { attentionOf, type Node } from "./page";
import { prFilterKey } from "./pr-filters";
import { PrAuthor, ProjectChip } from "./PrFilters";
import type { Project } from "./lib/projects";
import { plateFactOf, prAge } from "./presentation";
import { GATE_LABEL, gateStatusOf, leadOf, type Status, statusOf } from "./view-presentation";
import type { Gate, Row, Tone } from "./view";
import { CloseConfirm, closeVerbsOf, failureOf, HIT_32, hoverVerbsOf, leadItemsOf, leadPressOf, rewriteVerbsOf, rowMenuOf, settingVerbsOf } from "./verbs";

type Stage = RegionProps["stage"];

const HALO = "shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-amber)_22%,transparent)]";
export const dotClassOf = (state: LifeState): string | undefined => (state === "needs" ? HALO : undefined);

export const headlineFactsOf = (row: Row): string[] => row.headline.split(" · ").filter((text) => text.length > 0);

const STATUS_TONE: Readonly<Record<Tone, string>> = { bad: "text-red", warn: "text-ink", ok: "text-green", none: "text-ink" };
function StatusCell({ row, status }: { readonly row: Row; readonly status: Status }) {
	if (row.pending) return <span role="status" className="inline-flex min-w-0 items-center gap-1 text-meta text-muted"><Loader size="sm" label="Pending" /> <span className="truncate">{row.headline}</span></span>;
	return (
		<Tip text={row.headline === "" ? status.words : row.headline}>
			<span data-status="" className={cx("flex min-w-0 items-center gap-[6px] text-meta", STATUS_TONE[status.tone])}>
				<Icon name={status.icon} size={12} />
				<span className="line-clamp-2 leading-[1.25]">{status.words}</span>
			</span>
		</Tip>
	);
}

const tagsOf = (row: Row): string[] => [...(row.isDraft ? ["draft"] : []), ...(row.isMine && isAutoMergeOn(row) ? ["auto-merge"] : [])];
const tagOf = (tag: string): ReactNode => <Chip key={tag} data-tag={tag} className="ml-2 flex-none">{tag}</Chip>;
const plateWord = (fact: string | null): ReactNode => (fact === null ? null : <span data-plate-fact="" className="ml-2 flex-none text-meta text-faint">{fact}</span>);
const shownStatusOf = (row: Row, marks: readonly (string | null)[]): Status => {
	const status = statusOf(row);
	return marks.includes(status.words) ? gateStatusOf(row.gates) : status;
};

export const ageOf = (row: Row): string => prAge(row.waitingHours) ?? "";
const OVERDUE_HOURS = 72;
const isOverdue = (row: Row): boolean => attentionOf(row) === "needs" && row.waitingHours >= OVERDUE_HOURS;
function Age({ row, className }: { readonly row: Row; readonly className: string }) {
	const overdue = isOverdue(row);
	return <span className={cx("text-right font-mono text-fact tabular-nums", overdue ? "text-red" : "text-faint", className)} {...(overdue ? { title: `waiting ${Math.round(row.waitingHours / 24)} days` } : {})}>{ageOf(row)}</span>;
}

export function Why({ row }: { readonly row: Row }) {
	return (
		<section aria-label={`Why #${row.number} is here`} className="flex flex-col gap-[2px] text-note text-muted">
			<span className="font-medium text-ink">{row.headline}</span>
			{row.why.map((line) => <span key={line.row}>not <em>{line.row}</em>: {line.failed.reason}</span>)}
			{[row.work.fix.suspended, row.work.review.suspended].filter((line) => line !== null).map((line) => <span key={line}>{line}</span>)}
		</section>
	);
}

const GateWords = ({ gates }: { readonly gates: readonly Gate[] }) => (
	<span data-gate-words="" className="text-note text-muted">{gates.map((gate) => `${GATE_LABEL[gate.id]} ${gate.facts.join(", ")}`).join(" · ")}</span>
);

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
	"grid-cols-[14px_42px_minmax(0,1fr)_180px_44px_136px]",
	"@max-[1100px]/prs:grid-cols-[14px_42px_minmax(0,1fr)_44px_136px]",
);
const LINE = cx(
	COLUMNS,
	"group h-10 items-center rounded-press hover:bg-hover",
	"@max-[1100px]/prs:h-auto @max-[1100px]/prs:grid-rows-[20px_18px] @max-[1100px]/prs:py-[6px]",
);
const REFUSAL = "col-start-2 -col-end-1";
const NARROW = { dot: "justify-self-center @max-[1100px]/prs:col-[1] @max-[1100px]/prs:row-[1]", num: "@max-[1100px]/prs:col-[2] @max-[1100px]/prs:row-[1]", words: "@max-[1100px]/prs:col-[3] @max-[1100px]/prs:row-[1]", next: "@max-[1100px]/prs:col-[3] @max-[1100px]/prs:row-[2]", age: "@max-[1100px]/prs:col-[4] @max-[1100px]/prs:row-[1]", acts: "@max-[1100px]/prs:col-[5] @max-[1100px]/prs:row-[1/3]" };
const REVEAL = "opacity-0 transition-opacity duration-150 ease-out group-hover:opacity-100 group-focus-within:opacity-100 motion-reduce:transition-none";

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
	const refusal = row.actionError ?? [...(lead === null ? [] : [lead]), ...hovered, ...settingVerbsOf(row), ...rewriteVerbsOf(row), ...closeVerbsOf(row)].map(failureOf(controls, row.number)).find(Boolean);
	const needsYou = attentionOf(row) === "needs";
	const openDesk = () => stage.open(key);
	const leadPress = leadPressOf(row, lead, controls, needsYou ? "primary" : "ghost", openDesk);
	const leadItems = needsYou ? [] : leadItemsOf(row, lead, controls, openDesk);
	const tags = tagsOf(row);
	const plateFact = plateFactOf(row);
	const line = (
		<>
			<div
				className={cx(LINE, menuOpen && "bg-hover")}
				onClick={openDesk}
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
					{tags.map(tagOf)}
					{plateWord(plateFact)}
					{row.isMine ? null : <span className="ml-2 flex-none"><PrAuthor author={row.author} onSelect={() => stage.open(prFilterKey({ authors: [row.author], statuses: [] }))} /></span>}
				</span>
				<span data-next="" className={cx("flex min-w-0 items-center", NARROW.next)}>
					<StatusCell row={row} status={shownStatusOf(row, [plateFact, ...tags])} />
				</span>
				<Age row={row} className={NARROW.age} />
				<span data-acts="" className={cx("flex items-center justify-end gap-1 self-center", NARROW.acts)} onClick={(event) => event.stopPropagation()}>
					{leadPress === undefined ? <span className="w-[104px]" /> : <span data-lead="" className={cx("flex w-[104px] justify-end", needsYou ? undefined : REVEAL)}>{leadPress}</span>}
					<MenuButton items={rowMenuOf(row, controls, openExternal, () => setClosing(true), leadItems)} label={`More on #${row.number}`} onOpenChange={setMenuOpen} className={HIT_32} />
					{isClosing ? <CloseConfirm row={row} controls={controls} onDone={() => setClosing(false)} /> : null}
				</span>
			</div>
			{isWhyOpen ? <div className={cx(COLUMNS, "pb-2")}><span className={cx(REFUSAL, "flex flex-col gap-1")}><Why row={row} />{row.isMine ? <GateWords gates={row.gates} /> : null}</span></div> : null}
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
