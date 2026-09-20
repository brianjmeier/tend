import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
	type AgeTone,
	Banner,
	Chip,
	controlKey,
	type Controls,
	cx,
	type DeskProps,
	EmptyState,
	Icon,
	IconButton,
	type IconName,
	type LifeState,
	LandingBar,
	LandingLegend,
	Link,
	LinkButton,
	Loader,
	Menu,
	menuGroups,
	type MenuEntry,
	type MenuItem,
	Plate,
	Press,
	RegionActions,
	type RegionProps,
	Segmented,
	StateDot,
	Suggestion,
	Switch,
	useContextView,
	useControls,
	useDismiss,
	useRuntime,
} from "tend/kit";

import { forestOf, members } from "./lib/lanes/tree";
import { openOutside, type OpenExternal } from "./lib/open-outside";
import { usePendingWork } from "./pending-work";
import type { WorkerCard } from "./lib/worker-delegation";
import { countOf, flatten, laterCountsOf, pageOf, PLATES, type Node } from "./page";
import { matchesPrFilters, NO_PR_FILTERS, prFilterKey, prFiltersFromKey, type PrFilters as FilterValue } from "./pr-filters";
import { PrAuthor, PrFilters } from "./PrFilters";
import { GATE_LABEL, MODES, PLATE_LABEL, prAge, PRESS_LABEL, prSearchRecords, prStateWord, stateOf, verbOf } from "./presentation";
import type { PrsDraw } from "./context";
import type { LaneName } from "./memory";
import type { Gate, GateId, LaterGroup, Plate as PlateId, Press as PressId, Row, Tone } from "./view";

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
   Stacks fold as children. The DESK: crumb · the row's state word · GitHub ↗
   · ⋯; title · author · the worker's held or landed word on his own PR ·
   the Next card (or a market PR's lead card) · the gates CI / Review /
   Rebase / Merge · the worker's question or drafted review · the worker's
   conversation or the composer whose press is the verb. The view decides;
   this file is kit pieces over it. */

type Stage = RegionProps["stage"];
type Verb = { readonly id: string; readonly label: string; readonly icon: IconName; readonly action: string; readonly input: object; readonly danger?: true; readonly title?: string };

const LATER_WORD: Readonly<Record<LaterGroup, string>> = { waiting: "waiting", "with-author": "with their author", drafts: "drafts", muted: "muted" };
const FOLDED_BY_DEFAULT: readonly PlateId[] = ["later", "muted"];
/* Push and Post let held work go, so they wear the one glyph: the work is sent. */
const PRESS_ICON: Readonly<Record<NonNullable<PressId>, IconName>> = { fix: "bolt", review: "eye", answer: "send", post: "send", push: "send", autoMerge: "merge", stop: "square", unmute: "bell_off" };
/* The amber dot on a row that needs him carries a halo, so it is found down a long page. */
const HALO = "shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-amber)_22%,transparent)]";
const dotClassOf = (state: LifeState): string | undefined => (state === "needs" ? HALO : undefined);

/* ——— the plates' fold state, remembered per context ——— */

const foldKey = (contextId: string): string => `tend.prs.${contextId}.plates.v5`;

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

/** The press the row stands on, as the verb it dispatches — ⌘K's own verb (`verbOf`) with its glyph; Answer is no verb there either: its lead opens the desk, where the answer is typed (`leadPressOf`). */
const leadOf = (row: Row): Verb | null => {
	const verb = verbOf(row);
	if (row.press === null || verb === null) return null;
	return { ...verb, input: verb.input ?? {}, icon: PRESS_ICON[row.press], ...(row.press === "stop" ? { danger: true as const } : {}) };
};

/* A row's press is the kit's 28px md with its hit box grown to 32 (P2's target, a list's look); a lead is 104px wide (Auto merge, the widest) with the glyph pinned at 10px and the word centred in the rest, so the glyphs stand in one column. */
const HIT_32 = "relative before:absolute before:-inset-[2px] before:content-['']";
const LEAD = `w-[104px] ${HIT_32}`;
const leadWord = (word: string): ReactNode => <span className="flex-1 text-center">{word}</span>;

/** What stands at the line's end: the verb's press, or on an Answer row (ruling 305) a lead in the same glyph and word with the desk behind it. */
const leadPressOf = (row: Row, lead: Verb | null, controls: Controls, onOpen: () => void): ReactNode | undefined => {
	if (lead !== null) return <VerbPress verb={lead} pr={row.number} controls={controls} lead />;
	if (row.press !== "answer") return undefined;
	return (
		<Press kind="quiet" size="md" icon={PRESS_ICON.answer} className={LEAD} onClick={onOpen}>
			{leadWord(PRESS_LABEL.answer)}
		</Press>
	);
};

/** The verbs under the pointer: Fix on his rows and Review on the others' where the lead does not already offer it and the lane would take the press — never a verb GitHub's facts refuse for good (nothing owed, not yours); a wait (CI not green, a parent owing a fix) takes the press and queues it — Mute or Unmute, Stop in red while a worker is on it; where Stop stands Mute does not, the worker runs regardless. */
const hoverVerbsOf = (row: Row): Verb[] => [
	...(row.isMine ? [{ id: "set-draft", label: row.isDraft ? "Mark ready for review" : "Convert to draft", icon: "git" as const, action: "set-draft", input: { pr: row.number, draft: !row.isDraft } }] : []),
	...(!row.pending && row.press !== "fix" && row.whyNot.fix.length === 0 ? [{ id: "fix", label: "Fix", icon: "bolt" as const, action: "fix", input: { pr: row.number } }] : []),
	...(!row.pending && row.press !== "review" && row.whyNot.review.length === 0 ? [{ id: "review", label: "Review", icon: "eye" as const, action: "review", input: { pr: row.number } }] : []),
	...(row.isMuted || row.plate === "working" ? [] : [{ id: "mute", label: "Mute", title: `${row.isMine ? "Hide this PR and pause automatic work until you unmute it. Pending reviews and questions still need your attention." : "Hide this PR and pause automatic work until its head changes or you unmute it. Pending reviews still need your attention."}`, icon: "bell_off" as const, action: "mute", input: { pr: row.number } }]),
	...(row.isMuted && row.press !== "unmute" ? [{ id: "unmute", label: "Unmute", icon: "bell_off" as const, action: "unmute", input: { pr: row.number } }] : []),
	...(row.session?.running === true && row.press !== "stop" ? [{ id: "stop", label: "Stop", icon: "square" as const, action: "stop", input: { pr: row.number }, danger: true as const }] : []),
];

/* The Next column: the gate's name in the legend's mono voice, then the reason in ink — the tone is the bar's and the plate's to carry, not the words'. A headline that names no gate (a live lane, a pending press, a memory) keeps its first fact in its source's tone (R15); the trailing facts are muted either way. */
const FACT_TONE: Readonly<Record<Tone, string>> = { bad: "text-red", warn: "text-amber", ok: "text-green", none: "text-muted" };
const factsOf = (row: Row): ReactNode =>
	row.headline.split(" · ").filter((text) => text.length > 0).map((text, index) => (
		<span key={index}>
			{index > 0 ? <span className="text-faint"> · </span> : null}
			<span className={index > 0 ? "text-muted" : row.headlineGate === null ? FACT_TONE[row.headlineTone] : "text-ink"}>{text}</span>
		</span>
	));
const gateWord = (gate: GateId | null): ReactNode => (gate === null ? null : <span className="flex-none font-mono text-fact text-faint">{GATE_LABEL[gate]}</span>);

/* The gate bar (R14, redrawn): the kit's table size under its legend, on Brian's rows only — a market row's Rebase and Merge are always hollow and would read as broken. */
const SEGMENT_WORD: Readonly<Record<Tone, string>> = { bad: "needs work", warn: "waiting", ok: "passed", none: "not yet" };
const barLabelOf = (gates: readonly Gate[]): string => gates.map((gate) => `${GATE_LABEL[gate.id]} ${SEGMENT_WORD[gate.tone]}`).join(" · ");

const ageOf = (row: Row): string => prAge(row.waitingHours) ?? "";
const AGE_TONE: Readonly<Record<AgeTone, string>> = { plain: "text-faint", warm: "text-amber", hot: "text-red" };

/** Warm from 24h and hot from 72h on a row that waits on Brian; plain everywhere else. */
const ageToneOf = (row: Row): AgeTone => {
	if (row.plate !== "needsYou") return "plain";
	return row.waitingHours >= 72 ? "hot" : row.waitingHours >= 24 ? "warm" : "plain";
};

const verbKey = (verb: Verb, pr: number): string => controlKey(verb.id, String(pr));

const runWithWords = (controls: Controls, key: string, action: string, input: object, onSent: (() => void) | undefined): void =>
	controls.run(key, action, input, () => {
		onSent?.();
		return "";
	});

const LAUNCHES: ReadonlySet<string> = new Set(["fix", "review"]);
const instructed = (verb: Verb, instruction: string | undefined): object => {
	const text = instruction?.trim() ?? "";
	return text === "" || !LAUNCHES.has(verb.id) ? verb.input : { ...verb.input, instruction: text };
};

function VerbPress({ verb, pr, controls, kind, instruction, onRun, lead = false }: { readonly verb: Verb; readonly pr: number; readonly controls: Controls; readonly kind?: "primary" | "quiet" | "ghost"; readonly instruction?: string; readonly onRun?: () => void; readonly lead?: boolean }) {
	const key = verbKey(verb, pr);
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

const verbItemsOf = (row: Row, controls: Controls): MenuItem[] =>
	hoverVerbsOf(row).map((verb) => ({ label: verb.label, danger: verb.danger === true, onSelect: () => controls.run(verbKey(verb, row.number), verb.action, verb.input) }));

/** The row's ⋯ in three groups (R9): its verbs · GitHub · Copy. */
const rowMenuOf = (row: Row, controls: Controls, openExternal: OpenExternal): MenuEntry[] =>
	menuGroups(
		verbItemsOf(row, controls),
		[{ label: "Open on GitHub", onSelect: () => openOutside(openExternal, row.url) }],
		[{ label: "Copy PR number", onSelect: () => void navigator.clipboard?.writeText(`#${row.number}`) }],
	);

/* ——— the page ——— */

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

const contains = (node: Node): number => node.children.reduce((sum, child) => sum + 1 + contains(child), 0);

/* The line's columns: dot 14 (the dot centred, as the Backlog's) · #id 42 · title · Next 260 · bar 169 · age 44 · acts 212, 10px apart, on one 40px line — the title the one growing track, Next fixed to its widest phrase, and whatever lines up with a column (the legend, a refusal) placed in the grid, never padded to it. Under 1100px the Next goes under the title, the bar goes, the acts stand beside both lines; under 640px the acts narrow to the lead and ⋯. */
const COLUMNS = cx(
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

function Line({ node, depth, controls, stage, folds, onFold }: { readonly node: Node; readonly depth: number; readonly controls: Controls; readonly stage: Stage; readonly folds: ReadonlySet<number>; readonly onFold: (pr: number) => void }) {
	const row = node.row;
	const key = String(row.number);
	const lead = row.pending ? null : leadOf(row);
	const hovered = hoverVerbsOf(row);
	const stacked = contains(node);
	const open = !folds.has(row.number);
	const [menu, setMenu] = useState(false);
	const menuRoot = useRef<HTMLSpanElement>(null);
	const { openExternal } = useRuntime();
	useDismiss(menu, (target) => target instanceof Element && (menuRoot.current?.contains(target) === true || target.closest(`[data-menu-sheet][aria-label="#${row.number}"]`) !== null), () => setMenu(false));
	/* A lone PR's lane row folds with its plate: no chip counts it (R17). */
	const chip = stacked > 0 ? <FoldChip count={stacked} open={open} onToggle={() => onFold(row.number)} /> : undefined;
	const refusal = row.actionError ?? (lead === null ? undefined : controls.state(verbKey(lead, row.number)).failure) ?? hovered.map((verb) => controls.state(verbKey(verb, row.number)).failure).find(Boolean);
	const leadPress = leadPressOf(row, lead, controls, () => stage.open(key));
	const draftKey = controlKey("set-draft", key);
	const line = (
		<>
			<div
				className={cx(LINE, menu && "bg-hover")}
				onClick={() => stage.open(key)}
				onClickCapture={(event) => {
					if (!event.metaKey || (event.target instanceof Element && event.target.closest("a, button, input, textarea, select, label") !== null)) return;
					event.stopPropagation();
					event.preventDefault();
					stage.open(key, "tab");
				}}
			>
				<StateDot state={stateOf(row)} className={cx(NARROW.dot, dotClassOf(stateOf(row)))} />
				<span className={cx("font-mono text-fact text-faint", NARROW.num)} onClick={(event) => event.stopPropagation()}>
					<Link href={row.url} label={`#${row.number} on GitHub`}>#{row.number}</Link>
				</span>
				<span className={cx("flex min-w-0 items-center", NARROW.words)}>
					<span className="truncate text-row-title font-medium text-ink">{row.title}</span>
					{chip === undefined ? null : <span className="flex-none">{chip}</span>}
				</span>
				<span data-next="" title={row.headline} className={cx("flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap text-meta", NARROW.next)}>
					{row.pending ? (
						<span role="status" className="inline-flex items-center gap-1 text-muted"><Loader size="sm" label="Pending" /> {row.headline}</span>
					) : (
						<>
							{gateWord(row.headlineGate)}
							{row.isMine ? null : <PrAuthor author={row.author} onSelect={() => stage.open(prFilterKey({ authors: [row.author], statuses: [] }))} />}
							<span className="truncate">{factsOf(row)}</span>
						</>
					)}
				</span>
				<span className="@max-[1100px]/prs:hidden">{row.isMine ? <LandingBar size="table" steps={row.gates.map((gate) => gate.tone)} title={barLabelOf(row.gates)} /> : null}</span>
				<span className={cx("text-right font-mono text-fact tabular-nums", AGE_TONE[ageToneOf(row)], NARROW.age)}>{ageOf(row)}</span>
				<span data-acts="" className={cx("flex items-center justify-between self-center", ACTS_W, NARROW.acts)} onClick={(event) => event.stopPropagation()}>
					<span className="@max-[640px]/prs:hidden">
						{row.isMine ? (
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
						<span ref={menuRoot} className="relative">
							<IconButton name="dots" label={`More on #${row.number}`} size={13} box={28} active={menu} className={HIT_32} onClick={() => setMenu((held) => !held)} />
							{menu ? <div className="absolute right-0 top-full z-[var(--z-menu)]" onClick={(event) => { event.stopPropagation(); setMenu(false); }}><Menu items={rowMenuOf(row, controls, openExternal)} label={`#${row.number}`} /></div> : null}
						</span>
					</span>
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

const keep = (rows: readonly Row[], filters: FilterValue, query: string): Row[] =>
	rows.filter((row) => matchesPrFilters({
		number: row.number, title: row.title, author: row.author, status: PLATE_LABEL[row.plate], summary: row.headline,
		keywords: row.plate === "needsYou" && !row.isMine ? ["Asked you"] : [],
		fields: [{ label: "URL", value: row.url }, { label: "Branch", value: row.branch }],
	}, filters, query));

/** The page: the rows that match, filed onto their plates. Filtering happens before stacking: an unmatched root never leaks into a filtered view. */
export const screenOf = (draw: PrsDraw, query: string, filters: FilterValue = NO_PR_FILTERS) => pageOf(keep(draw.rows, filters, query));

export const laterFactsOf = (nodes: readonly Node[]) => laterCountsOf(nodes).map(({ group, count }) => ({ word: LATER_WORD[group], count }));

/* The legend, once per plate whose rows carry a bar (R14): each gate's name
   over its own segment, in the bar column of the lines' own grid laid over
   the plate's head — and gone with the bars under 1100px. */
const carriesBars = (nodes: readonly Node[]): boolean => flatten(nodes).some((row) => row.isMine);

/* Each lane's mode is a rail: the lane's glyph and its word in the eyebrow
   voice, no pill border, no wash — so the name cannot read as a third
   option beside off · on (R11). On, the lane starts by itself and its
   worker decides whether the work lands or holds. */
const RAIL: Readonly<Record<"reviewing" | "fixing", { readonly label: string; readonly word: string; readonly icon: IconName }>> = {
	reviewing: { label: "Reviewing", word: "Review", icon: "eye" },
	fixing: { label: "Fixing", word: "Fix", icon: "bolt" },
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
			<Segmented label={rail.label} value={draw.switches[name]} options={MODES} onChange={(mode) => controls.run(key, name, { mode })} />
			{state.failure === undefined ? null : <span className="text-note text-red">{state.failure}</span>}
		</span>
	);
}

/* Drafting the base of a stack offers to draft the PRs stacked on it (2026-09-16): the stack is one thing, whatever plates its members sit on, so the forest here is the store's edges over every row, never the page's. The other direction — drafting a child — offers nothing. */
type StackSuggestion = { readonly base: number; readonly stacked: readonly number[] };
const nodesOf = (nodes: readonly Node[]): Node[] => nodes.flatMap((node) => [node, ...nodesOf(node.children)]);
/** The PRs of mine still ready for review stacked on the base, in the stack's own order. */
const readyStackedOn = (base: number, rows: readonly Row[]): number[] => {
	const node = nodesOf(forestOf(rows, { keyOf: (row) => row.number, parentOf: (row) => row.parent })).find((candidate) => candidate.row.number === base);
	return node === undefined ? [] : members(node).slice(1).filter((row) => row.isMine && !row.isDraft).map((row) => row.number);
};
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

const readAgeWord = (ms: number | null): string => {
	if (ms === null) return "not read yet";
	const minutes = Math.round(ms / 60_000);
	return minutes < 1 ? "read just now" : `read ${minutes}m ago`;
};

export default function PrsView({ draw, dispatch, stage, filters: initialFilters = NO_PR_FILTERS }: RegionProps<PrsDraw, WorkerCard> & { readonly filters?: FilterValue }) {
	const [filters, setFilters] = useState(initialFilters);
	const context = useContextView();
	const pending = usePendingWork(`${context.id}:${draw?.repository}`, draw?.rows ?? [], dispatch);
	const controls = useControls(pending.dispatch);
	const [query, setQuery] = useState("");
	const [folded, setFolded] = useState<ReadonlySet<PlateId>>(() => readFolds(context.id));
	const [rowFolds, setRowFolds] = useState<ReadonlySet<number>>(new Set());
	const drawnRows = useRef(pending.rows);
	const [suggestion, setSuggestion] = useState<StackSuggestion | null>(null);
	useEffect(() => {
		const found = draftedStackOf(drawnRows.current, pending.rows);
		drawnRows.current = pending.rows;
		setSuggestion((held) => found ?? stillDrafted(held, pending.rows));
	}, [pending.rows]);
	const draftStack = (stack: StackSuggestion) => {
		stack.stacked.forEach((number) => controls.run(controlKey("set-draft", String(number)), "set-draft", { pr: number, draft: true }));
	};
	const screen = useMemo(() => (draw === null ? null : screenOf({ ...draw, rows: pending.rows }, query, filters)), [draw, query, filters, pending.rows]);
	const refresh = controls.state("refresh");
	const filtering = query.trim() !== "" || filters.authors.length > 0 || filters.statuses.length > 0;
	const records = useMemo(() => (draw === null ? [] : prSearchRecords(draw.rows)), [draw]);
	const togglePlate = (id: PlateId) =>
		setFolded((held) => {
			const next = new Set(held);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			writeFolds(context.id, next);
			return next;
		});
	const toggleRow = (pr: number) =>
		setRowFolds((held) => {
			const next = new Set(held);
			if (next.has(pr)) next.delete(pr);
			else next.add(pr);
			return next;
		});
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
						disabled={refresh.busy === true}
						title={draw.restingUntil === null ? readAgeWord(draw.readAge) : `${readAgeWord(draw.readAge)} — GitHub asked us to rest until ${new Date(draw.restingUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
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
						const open = filtering || !folded.has(id) || (id === "working" && pending.rows.some((row) => row.pending));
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

// ---------------------------------------------------------------------------
// the desk
// ---------------------------------------------------------------------------

/** The desk's state word: `needs you` under Needs you, the lane's word while one works, else the headline's first fact. */
const deskStateOf = (row: Row): { readonly state: LifeState; readonly word: string } => ({ state: stateOf(row), word: prStateWord(row) ?? PLATE_LABEL[row.plate].toLowerCase() });

const TONE_DOT: Readonly<Record<Tone, string>> = {
	bad: "border-red bg-red",
	warn: "border-amber bg-amber",
	ok: "border-green bg-green",
	none: "border-line-strong bg-transparent",
};

/* With the switch drawn on the Land gate, the `auto merge on / off` fact is the switch's own state and goes. */
const AUTO_MERGE_WORD = /^auto merge (on|off)$/;

/** The gates: CI / Review / Rebase / Land, a 9px mark in the gate's tone, the facts beside each. */
function Gates({ gates, land }: { readonly gates: readonly Gate[]; readonly land?: ReactNode }) {
	const factsOf = (gate: Gate) => (gate.id === "land" && land !== undefined ? gate.facts.filter((fact) => !AUTO_MERGE_WORD.test(fact)) : gate.facts);
	return (
		<div className="mt-[22px]">
			{gates.map((gate) => (
				<div key={gate.id} data-gate={gate.id} data-tone={gate.tone} className="flex items-baseline gap-3 border-b border-line py-[7px]">
					<span className={cx("relative top-px inline-block size-[9px] flex-none rounded-full border-[1.5px]", TONE_DOT[gate.tone])} />
					<span className="w-16 flex-none text-row-title font-semibold text-ink">{GATE_LABEL[gate.id]}</span>
					<span className="flex min-w-0 flex-1 flex-col gap-1">
						<span className="text-ui leading-[1.4] text-muted">
							{factsOf(gate).join(" · ")}
							{gate.id === "land" && land !== undefined ? <span className={cx("inline-flex align-middle", factsOf(gate).length === 0 ? "" : "ml-[10px]")}>{land}</span> : null}
						</span>
					</span>
				</div>
			))}
		</div>
	);
}

/** The desk's first card on Brian's rows: NEXT · the first failing gate as the action · the rest as `then …` · the landing bar · the one primary press. */
function NextCard({ next, then, gates, press }: { readonly next: string; readonly then: readonly string[]; readonly gates: readonly Gate[]; readonly press: ReactNode }) {
	return (
		<div data-next className="mt-5 grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 rounded-card border border-line-strong bg-surface px-[14px] py-3 shadow-card">
			<span className="text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint">Next</span>
			<span className="flex min-w-0 flex-col gap-1">
				<span className="text-pane-title font-medium text-ink">{next}</span>
				{then.length === 0 ? null : <span data-then className="truncate text-meta text-muted">{then.map((gate) => `then ${gate}`).join(" · ")}</span>}
			</span>
			<span className="inline-flex items-center gap-5">
				<LandingBar size="lg" steps={gates.map((gate) => gate.tone)} />
				{press}
			</span>
		</div>
	);
}

/** The desk speaks the worker's word where the row does: the fixer held its commit (Push) or pushed it. */
const isWorkersWord = (row: Row): boolean => row.press === "push" || row.plate === "landed";

/** The lane whose word the card carries, in the rail's own word: the fixer's on his own PR. */
const LANE_WORD: Readonly<Record<LaneName, string>> = { fix: "Fix", review: "Review", "self-review": "Self-review", nudge: "Nudge", cleanup: "Cleanup" };

/** The worker's word on his own PR at this head, above the Next card under the lane's eyebrow: `Fix ready · held: <why>` with Push, amber-bordered while it needs him; `Pushed · <why>` at rest once it landed. */
function WorkerCard({ row, press }: { readonly row: Row; readonly press: ReactNode }) {
	const [word = "", ...facts] = row.headline.split(" · ").filter((fact) => fact.length > 0);
	const state = stateOf(row);
	return (
		<div data-worker-word="" data-state={state} className={cx("mt-5 grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 rounded-card border bg-surface px-[14px] py-3 shadow-card", state === "needs" ? "border-amber" : "border-line-strong")}>
			<span className="inline-flex items-center gap-[6px] text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint"><StateDot state={state} className={dotClassOf(state)} />{row.landing === null ? "" : LANE_WORD[row.landing.by]}</span>
			<span className="flex min-w-0 flex-col gap-1">
				<span className="text-pane-title font-medium text-ink">{word}</span>
				{facts.length === 0 ? null : <span className="text-meta text-muted">{facts.join(" · ")}</span>}
			</span>
			<span className="inline-flex items-center gap-2">{press}</span>
		</div>
	);
}

/** Another's PR's first card: why it is where it is, how long it has waited, who else GitHub asks — and Mute beside Review. */
function LeadCard({ row, controls, instruction, onRun }: { readonly row: Row; readonly controls: Controls; readonly instruction?: string; readonly onRun?: () => void }) {
	const age = prAge(row.waitingHours);
	const [word = PLATE_LABEL[row.plate].toLowerCase(), ...rest] = row.headline.split(" · ").filter((fact) => fact.length > 0);
	const facts = [
		age === undefined ? null : `${age} ago`,
		...rest,
		row.alsoAsked.length === 0 ? null : `${row.alsoAsked.map((login) => `@${login}`).join(", ")} also asked`,
	].filter((fact): fact is string => fact !== null);
	const mute = hoverVerbsOf(row).find((verb) => verb.id === "mute" || verb.id === "unmute");
	const review: Verb = { id: "review", label: "Review", icon: "eye", action: "review", input: { pr: row.number } };
	return (
		<div data-lead className="mt-5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-card border border-line-strong bg-surface px-[14px] py-3 shadow-card">
			<span className="flex min-w-0 flex-wrap items-baseline gap-[10px]">
				<span className="text-pane-title font-medium text-ink">{word}</span>
				{facts.length === 0 ? null : <span className="truncate text-meta text-muted">{facts.join(" · ")}</span>}
			</span>
			<span className="inline-flex items-center gap-[6px]">
				{mute === undefined ? null : <VerbPress verb={mute} pr={row.number} controls={controls} />}
				{row.plate === "working" ? null : <VerbPress verb={review} pr={row.number} controls={controls} kind="primary" {...(instruction === undefined ? {} : { instruction })} {...(onRun === undefined ? {} : { onRun })} />}
			</span>
		</div>
	);
}

/* Auto merge is the kit's Switch on the Land gate: on arms GitHub, off disarms it. */
function AutoMergeSwitch({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const land = row.gates.find((gate) => gate.id === "land");
	const on = land?.facts.some((fact) => fact === "in the merge queue" || fact === "auto merge on") === true;
	const key = `auto-merge:${row.number}`;
	const state = controls.state(key);
	return (
		<>
			<Switch label="Auto merge" on={on} busy={state.busy === true} onFlip={(flip) => controls.run(key, "auto-merge", { pr: row.number, on: flip })} />
			{state.failure === undefined ? null : <span className="ml-2 text-note text-red">{state.failure}</span>}
		</>
	);
}

const VERDICT_TONE = { APPROVE: "green", REQUEST_CHANGES: "red" } as const;
const VERDICT_WORD = { APPROVE: "approve", REQUEST_CHANGES: "request changes" } as const;

/** The drafted review: the verdict, the body, the findings, Post and Discard. */
function DraftCard({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const draft = row.draft;
	if (draft === null) return null;
	const post: Verb = { id: "post", label: "Post", icon: "send", action: "post", input: { pr: row.number } };
	const discard: Verb = { id: "discard", label: "Discard", icon: "x", action: "discard", input: { pr: row.number }, danger: true };
	return (
		<section data-draft={row.number} aria-label={`Drafted review for PR ${row.number}`} className="mt-5 grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3">
			<div className="flex flex-wrap items-center gap-2">
				<span className="text-row-title font-semibold text-ink">Draft</span>
				<Chip tone={VERDICT_TONE[draft.verdict]} mono={false}>{VERDICT_WORD[draft.verdict]}</Chip>
				<span className="font-mono text-fact text-muted">at {draft.head.slice(0, 7)}</span>
			</div>
			<p className="m-0 whitespace-pre-wrap text-prose leading-[1.45] text-ink">{draft.summary}</p>
			{draft.findings.length === 0 ? null : (
				<ol aria-label="Findings" className="m-0 grid list-none p-0">
					{draft.findings.map((finding, index) => (
						<li key={index} data-finding={index} className="grid grid-cols-[16px_minmax(0,1fr)] items-baseline gap-2 border-t border-line py-2">
							<span className="font-mono text-fact text-faint">{index + 1}</span>
							<span className="min-w-0 whitespace-pre-wrap text-prose text-ink">{finding}</span>
						</li>
					))}
				</ol>
			)}
			<div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
				<VerbPress verb={post} pr={row.number} controls={controls} kind="primary" />
				<VerbPress verb={discard} pr={row.number} controls={controls} />
			</div>
		</section>
	);
}

/** The worker's question, and the answer that resumes it. */
function QuestionCard({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const [answer, setAnswer] = useState("");
	const key = `answer:${row.number}`;
	const state = controls.state(key);
	return (
		<section data-question={row.number} className="mt-[22px] grid gap-3" aria-label="Question for you">
			<h2 className="m-0 text-pane-title font-semibold text-ink">The worker asks</h2>
			<p className="m-0 whitespace-pre-wrap text-prose text-ink">{row.question}</p>
			<textarea
				aria-label={`Answer for PR ${row.number}`}
				placeholder="Write your answer…"
				className="min-h-[90px] rounded-card border border-line-strong bg-card px-[10px] py-2 font-sans text-prose text-ink"
				value={answer}
				disabled={state.busy === true}
				onInput={(event) => setAnswer((event.target as HTMLTextAreaElement).value)}
			/>
			{state.failure === undefined ? null : <div role="alert" className="text-note text-red">{state.failure}</div>}
			<div>
				<Press kind="primary" size="comfortable" icon="chevron_d" disabled={answer.trim() === "" || state.busy === true} onClick={() => runWithWords(controls, key, "answer", { pr: row.number, text: answer.trim() }, () => setAnswer(""))}>
					{state.busy === true ? "Sending…" : "Answer and resume"}
				</Press>
			</div>
		</section>
	);
}

function StackLinks({ rows, selected, stage }: { rows: readonly Row[]; selected: Row; stage: Stage }) {
 const byNumber = new Map(rows.map((row) => [row.number, row]));
 let root = selected;
 const ancestors = new Set<number>();
 while (root.parent !== null && byNumber.has(root.parent) && !ancestors.has(root.parent)) {
  ancestors.add(root.number); root = byNumber.get(root.parent)!;
 }
 if (root.number === selected.number && !rows.some((row) => row.parent === root.number)) return null;
 const branch = (row: Row, seen: ReadonlySet<number>): ReactNode => {
  const path = new Set(seen).add(row.number);
  const children = rows.filter((child) => child.parent === row.number && !path.has(child.number));
  return <li key={row.number}><LinkButton aria-current={row.number === selected.number ? "page" : undefined} className="inline-flex items-center gap-[3px] py-1 text-note text-muted" onClick={() => stage.open(String(row.number))}><Icon name="chevron_r" size={11} />#{row.number} {row.title}</LinkButton>{children.length ? <ul className="ml-4 border-l border-line pl-3">{children.map((child) => branch(child, path))}</ul> : null}</li>;
 };
 return <nav aria-label="Pull request stack" className="mt-4"><h2 className="text-note font-semibold">Stack</h2><ul>{branch(root, new Set())}</ul></nav>;
}

export function Desk(props: DeskProps<PrsDraw, WorkerCard>) {
	const filters = prFiltersFromKey(props.staged);
	return filters === null ? <PrDesk {...props} /> : <PrsView {...props} filters={filters} />;
}

function PrDesk({ draw, dispatch, staged, stage, Conversation }: DeskProps<PrsDraw, WorkerCard>) {
	const context = useContextView();
	const pending = usePendingWork(`${context.id}:${draw?.repository}`, draw?.rows ?? [], dispatch);
	const controls = useControls(async (action, input) => { const result = await pending.dispatch(action, input); if (action === "mute") stage.close(); return result; });
	const onBoard = context.sessions;
	const pr = Number(staged);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	const [menu, setMenu] = useState(false);
	const [words, setWords] = useState("");
	useEffect(() => {
		if (Number.isFinite(pr)) void dispatchRef.current("refresh", {}).catch(() => {});
		setWords("");
	}, [pr]);
	const row = pending.rows.find((candidate) => candidate.number === pr);
	if (draw === null) return null;
	if (row === undefined) return <EmptyState icon="git">PR #{staged} is not on the board</EmptyState>;
	const { state, word } = deskStateOf(row);
	const lead = row.pending ? null : leadOf(row);
	const primary = lead !== null && lead.id !== "stop" ? lead : null;
	const menuItems: MenuItem[] = [
		...verbItemsOf(row, controls),
		{ label: "Copy PR number", onSelect: () => void navigator.clipboard?.writeText(`#${row.number}`) },
		{ label: "Close", onSelect: () => stage.close() },
	];
	const conversation = row.session !== null && onBoard.some((session) => session.id === row.session?.id) ? row.session.id : null;
	const stacked = draw.rows.filter((candidate) => candidate.parent === row.number);
	const sent = () => setWords("");
	return (
		<div data-desk={row.number} aria-busy={Boolean(row.pending) || undefined} className="flex min-h-0 flex-1 flex-col">
			<div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3">
				<span className="flex items-center gap-2 text-note text-muted">
					<span className="font-semibold text-ink">Pull requests</span>
					<span className="text-faint">›</span>
					<Link href={row.url} label={`#${row.number} on GitHub`} className="font-mono">#{row.number}</Link>
				</span>
				<span className="flex-1" />
				<span className="inline-flex items-center gap-[6px] whitespace-nowrap text-note text-muted">
					{row.pending ? <Loader size="sm" label="Pending" /> : <StateDot state={state} />}
					{row.pending ? `Pending ${row.pending}` : word}
				</span>
				{row.isMine ? <VerbPress verb={{ id: "set-draft", label: row.isDraft ? "Mark ready for review" : "Convert to draft", icon: "git", action: "set-draft", input: { pr: row.number, draft: !row.isDraft } }} pr={row.number} controls={controls} /> : null}
				<IconButton name="split" label="Open beside" size={16} onClick={() => stage.open(String(row.number), "beside")} />
				<IconButton name="dots" label="More" size={16} active={menu} onClick={() => setMenu((held) => !held)} />
				{menu ? (
					<div className="absolute right-2 top-11 z-[3]" onClick={() => setMenu(false)}>
						<Menu items={menuItems} />
					</div>
				) : null}
			</div>
			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className="mx-auto flex min-h-full w-[800px] max-w-full flex-col px-5 pb-5 pt-[26px]">
					<h1 className="m-0 text-[21px] font-semibold leading-[1.3] text-ink">
						<Link href={row.url} label={`#${row.number} on GitHub`} className="mr-2 font-mono text-[15px] text-faint">#{row.number}</Link>
						{row.title}
					</h1>
					<div className="mt-[6px] flex min-w-0 items-center gap-[6px] whitespace-nowrap text-note text-muted">
						<span className="text-faint">Author</span>
						<PrAuthor author={row.author} onSelect={() => stage.open(prFilterKey({ authors: [row.author], statuses: [] }))} />
						<span>· {ageOf(row)}</span>
						<span className="min-w-0 truncate font-mono">· <Link href={`https://github.com/${draw.repository}/tree/${row.branch}`} label={`${row.branch} on GitHub`}>{row.branch}</Link> → {row.base}</span>
						{stacked.length === 0 ? null : (
							<span>
								· {stacked.map((child, index) => <span key={child.number}>{index === 0 ? "" : ", "}<Link href={child.url} label={`#${child.number} on GitHub`} className="font-mono">#{child.number}</Link></span>)} stacked on it
							</span>
						)}
					</div>
					<StackLinks rows={draw.rows} selected={row} stage={stage} />
					{row.actionError ? <div role="alert" className="mt-4 text-note text-red">{row.actionError}</div> : null}
					{hoverVerbsOf(row).map((verb) => controls.state(verbKey(verb, row.number)).failure ? <div role="alert" key={verb.id} className="mt-3 text-note text-red">{controls.state(verbKey(verb, row.number)).failure}</div> : null)}
					{row.pending ? <div role="status" className="mt-5 text-note text-muted">{pendingNote(row)}</div> : <>
					{row.question !== null ? <QuestionCard key={`${row.number}:${row.question}`} row={row} controls={controls} /> : null}
					{row.isMine && isWorkersWord(row) ? <WorkerCard row={row} press={primary === null ? null : <VerbPress verb={primary} pr={row.number} controls={controls} kind="primary" />} /> : null}
					{row.isMine && row.next !== null ? <NextCard next={row.next} then={row.then} gates={row.gates} press={primary === null || isWorkersWord(row) ? null : <VerbPress verb={primary} pr={row.number} controls={controls} kind="primary" instruction={words} onRun={sent} />} /> : null}
					{row.isMine ? null : <LeadCard row={row} controls={controls} instruction={words} onRun={sent} />}
					<Gates gates={row.gates} {...(row.isMine ? { land: <AutoMergeSwitch row={row} controls={controls} /> } : {})} />
					<DraftCard row={row} controls={controls} />
					{conversation === null ? (
						<FirstMessage row={row} controls={controls} words={words} onWords={setWords} />
					) : (
						<div className="mt-[22px] flex min-h-0 flex-1 flex-col">
							<Conversation key={conversation} sessionId={conversation} />
						</div>
					)}
					</>}
				</div>
			</div>
		</div>
	);
}

/** Under a pending press: the worker is coming, or the press is queued behind what the row waits for. */
const pendingNote = (row: Row): string => {
	const worker = row.pending === "review" ? "reviewer" : "fixer";
	if (row.waits.length === 0) return `Preparing the ${worker}. Pending until the worker starts.`;
	return `Queued: ${row.waits.join(", ")}. The ${worker} starts once that clears; Stop lets the press go.`;
};

/** The composer before there is a conversation: the words ride the verb — Fix on his rows, Review on the others' — as the worker's instruction. */
function FirstMessage({ row, controls, words, onWords }: { readonly row: Row; readonly controls: Controls; readonly words: string; readonly onWords: (words: string) => void }) {
	const verb: Verb = row.isMine
		? { id: "fix", label: "Fix", icon: "bolt", action: "fix", input: { pr: row.number } }
		: { id: "review", label: "Review", icon: "eye", action: "review", input: { pr: row.number } };
	const key = verbKey(verb, row.number);
	const state = controls.state(key);
	const busy = state.busy === true;
	const send = () => {
		const message = words.trim();
		if (message === "" || busy) return;
		runWithWords(controls, key, verb.action, { pr: row.number, instruction: message }, () => onWords(""));
	};
	return (
		<div className="mt-auto flex flex-col gap-[6px] pt-[22px]" data-first-message={row.number}>
			<div className="rounded-pane border border-line-strong bg-surface shadow-card" aria-busy={busy || undefined}>
				<textarea
					className="block w-full resize-none border-0 bg-transparent px-[14px] pb-1 pt-3 font-sans text-pane-title font-normal text-ink outline-none placeholder:text-faint"
					rows={Math.min(6, Math.max(1, words.split("\n").length))}
					value={words}
					disabled={busy}
					placeholder={`Say what you want done on #${row.number}`}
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

export { presentPullRequests as present } from "./presentation";
