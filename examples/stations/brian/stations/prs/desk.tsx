// desk.tsx — a PR's desk: crumb · the row's state word · GitHub ↗ · ⋯, over the desk's resizable row (`regions.tsx`) — the PR conversation's board under its live strip, beside what the PR needs now: where a call waits on Brian — the worker's question, a held review or fix — the call (`held.tsx`); else title · author · the worker's landed word on his own PR · the Next card (or a market PR's lead card) · the gates CI / Review / Rebase / Merge · a kept review — and the worker's conversation or the composer whose press is the verb. The view decides; this file is kit pieces over it. Imports presentation, view, verbs, line, intents, held, regions, strip, PrFilters.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { type Controls, cx, type DeskProps, EmptyState, Icon, IconButton, LandingBar, Link, LinkButton, Loader, MenuButton, type MenuItem, Press, type RegionProps, StateDot, Switch, type TendBoardSession, useIntents, useStationView } from "tend/kit";

import { DecisionRail, ReviewBody } from "./held";
import { PrRegions, type BoardOwner } from "./regions";
import { TONE_DOT } from "./strip";
import type { WorkerCard as WorkerCardOf } from "./lib/worker-delegation";
import { ageOf, dotClassOf, headlineFactsOf } from "./line";
import type { LaneName } from "./memory";
import { asDrawn, projectionOf, rowKey } from "./intents";
import { prFilterKey } from "./pr-filters";
import { PrAuthor } from "./PrFilters";
import { PLATE_LABEL, prAge, prStateWord, stateOf } from "./presentation";
import { GATE_LABEL, VERB, type Decision, type Gate, type PrsDraw, type Row } from "./view";
import { copyNumberItem, failureOf, hoverVerbsOf, leadOf, runWithWords, verbItemsOf, VerbPress, verbKey } from "./verbs";

type Stage = RegionProps["stage"];

/* With the switch drawn on the Land gate, the `auto merge on / off` fact is the switch's own state and goes. */
const AUTO_MERGE_WORD = /^auto merge (on|off)$/;

/** The gates: CI / Review / Rebase / Land, a 9px mark in the gate's tone, the facts beside each. */
function Gates({ gates, land }: { readonly gates: readonly Gate[]; readonly land?: ReactNode }) {
	const shown = (gate: Gate) => (gate.id === "land" && land !== undefined ? gate.facts.filter((fact) => !AUTO_MERGE_WORD.test(fact)) : gate.facts);
	return (
		<div className="mt-[22px]">
			{gates.map((gate) => (
				<div key={gate.id} data-gate={gate.id} data-tone={gate.tone} className="flex items-baseline gap-3 border-b border-line py-[7px]">
					<span className={cx("relative top-px inline-block size-[9px] flex-none rounded-full border-[1.5px]", TONE_DOT[gate.tone])} />
					<span className="w-16 flex-none text-row-title font-semibold text-ink">{GATE_LABEL[gate.id]}</span>
					<span className="flex min-w-0 flex-1 flex-col gap-1">
						<span className="text-ui leading-[1.4] text-muted">
							{shown(gate).join(" · ")}
							{gate.id === "land" && land !== undefined ? <span className={cx("inline-flex align-middle", shown(gate).length === 0 ? "" : "ml-[10px]")}>{land}</span> : null}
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

/** The desk speaks the worker's word where the row does: the fixer held its commit (Push) or pushed it. A landed self-review is said by its kept review card (DraftCard) — the verdict and body once, not twice. */
const isWorkersWord = (row: Row): boolean => row.press === "push" || (row.plate === "landed" && row.landing?.by !== "self-review");

/** The lane whose word the card carries, in the rail's own word: the fixer's on his own PR. */
const LANE_WORD: Readonly<Record<LaneName, string>> = { fix: "Fix", review: "Review", "self-review": "Self-review", nudge: "Nudge", "held-reply": "Held reply", cleanup: "Cleanup" };

/** The worker's word on his own PR at this head, above the Next card under the lane's eyebrow: `Fix ready · held: <why>` with Push, amber-bordered while it needs him; `Pushed · <why>` at rest once it landed. */
function WorkerCard({ row, press }: { readonly row: Row; readonly press: ReactNode }) {
	const [word = "", ...facts] = headlineFactsOf(row);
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
	const [word = PLATE_LABEL[row.plate].toLowerCase(), ...rest] = headlineFactsOf(row);
	const facts = [
		age === undefined ? null : `${age} ago`,
		...rest,
		row.alsoAsked.length === 0 ? null : `${row.alsoAsked.map((login) => `@${login}`).join(", ")} also asked`,
	].filter((fact): fact is string => fact !== null);
	const mute = hoverVerbsOf(row).find((verb) => verb.id === "mute" || verb.id === "unmute");
	const review = VERB.review(row.number);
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

/** A self-review that landed, kept on the desk for reading: the verdict, the body, the findings; Send to worker and Discard. A held draft is the held desk's. */
function DraftCard({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const draft = row.reviewOnDesk;
	if (draft === null) return null;
	const post = row.isReviewPublic ? VERB.post(row.number) : VERB.sendReview(row.number);
	const discard = VERB.discard(row.number);
	return (
		<section data-draft={row.number} aria-label={`Drafted review for PR ${row.number}`} className="mt-5 grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3">
			<ReviewBody draft={draft} title={row.draft === null ? "Self-review" : "Draft"} />
			<div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
				<VerbPress verb={post} pr={row.number} controls={controls} kind="primary" />
				<VerbPress verb={discard} pr={row.number} controls={controls} />
			</div>
			{[post, discard].map((verb) => {
				const failure = failureOf(controls, row.number)(verb);
				return failure ? <div role="alert" key={verb.id} className="text-note text-red">{failure}</div> : null;
			})}
		</section>
	);
}

/** The stack's root above a row: the base chain followed up while it stays on the page and does not loop. */
const rootOf = (row: Row, byNumber: ReadonlyMap<number, Row>, seen: ReadonlySet<number> = new Set()): Row => {
	const base = row.parent === null ? undefined : byNumber.get(row.parent);
	if (base === undefined || seen.has(base.number)) return row;
	return rootOf(base, byNumber, new Set(seen).add(row.number));
};

function StackLinks({ rows, selected, stage }: { rows: readonly Row[]; selected: Row; stage: Stage }) {
	const byNumber = new Map(rows.map((row) => [row.number, row]));
	const root = rootOf(selected, byNumber);
	if (root.number === selected.number && !rows.some((row) => row.parent === root.number)) return null;
	const branch = (row: Row, seen: ReadonlySet<number>): ReactNode => {
		const path = new Set(seen).add(row.number);
		const children = rows.filter((child) => child.parent === row.number && !path.has(child.number));
		return <li key={row.number}><LinkButton aria-current={row.number === selected.number ? "page" : undefined} className="inline-flex items-center gap-[3px] py-1 text-note text-muted" onClick={() => stage.open(String(row.number))}><Icon name="chevron_r" size={11} />#{row.number} {row.title}</LinkButton>{children.length ? <ul className="ml-4 border-l border-line pl-3">{children.map((child) => branch(child, path))}</ul> : null}</li>;
	};
	return <nav aria-label="Pull request stack" className="mt-4"><h2 className="text-note font-semibold">Stack</h2><ul>{branch(root, new Set())}</ul></nav>;
}

export function PrDesk({ draw, dispatch, staged, stage, Conversation, Boards, rememberDesk }: DeskProps<PrsDraw, WorkerCardOf>) {
	const station = useStationView();
	const drawn = draw?.rows ?? [];
	const closingOnMute = async (action: string, input: object) => { const result = await dispatch(action, input); if (action === "mute") stage.close(); return result; };
	const intents = useIntents({ identity: `${station.id}:${draw?.repository}`, rows: drawn, keyOf: rowKey, dispatch: closingOnMute, projectionOf: projectionOf(drawn) });
	const controls = intents.controls;
	const pr = Number(staged);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	const [words, setWords] = useState("");
	useEffect(() => {
		if (Number.isFinite(pr)) void dispatchRef.current("refresh", {}).catch(() => {});
		setWords("");
	}, [pr]);
	const row = asDrawn(intents.rows).find((candidate) => candidate.number === pr);
	if (draw === null) return null;
	if (row === undefined) return <EmptyState icon="git">PR #{staged} is not on the board</EmptyState>;
	const decision = row.pending ? null : row.decision;
	const isMineHeldFix = row.isMine && row.held?.side === "fix";
	return (
		<div data-desk={row.number} aria-busy={Boolean(row.pending) || undefined} className="flex min-h-0 flex-1 flex-col">
			<DeskCrumb row={row} controls={controls} stage={stage} />
			<PrRegions
				row={row}
				decision={decision}
				reading={draw.readings[row.number] ?? null}
				owner={ownerOf(conversationOf(row, decision), station.sessions)}
				Conversation={Conversation}
				Boards={Boards}
				rememberDesk={rememberDesk}
				name={decision === null ? "Pull request" : "Your call"}
				side={(seeOnBoard) => decision === null ? (
					<PlainSide row={row} rows={draw.rows} repository={draw.repository} controls={controls} stage={stage} words={words} onWords={setWords} />
				) : (
					<>
						<div className="px-[18px] pt-4"><HeldHeader row={row} /></div>
						<DecisionRail key={`${row.number}:${decision.question}`} row={row} decision={decision} controls={controls} seeOnBoard={seeOnBoard === null ? null : () => seeOnBoard(decision.section)} />
						{isMineHeldFix ? <div data-held-below className="px-[18px] pb-4"><Gates gates={row.gates} land={<AutoMergeSwitch row={row} controls={controls} />} /></div> : null}
					</>
				)}
				foot={decision === null && !row.pending ? <div className="flex-none px-[18px] pb-4"><FirstMessage row={row} controls={controls} words={words} onWords={setWords} /></div> : null}
			/>
		</div>
	);
}

/** The conversation the PR's board and arrangement belong to: the asking one where a call waits, else the PR's current worker's. */
const conversationOf = (row: Row, decision: Decision | null): string | null => {
	if (decision !== null) return decision.conversation;
	return row.session === null ? null : row.session.id;
};

const ownerOf = (conversation: string | null, sessions: readonly TendBoardSession[]): BoardOwner => {
	if (conversation === null) return { kind: "none" };
	const session = sessions.find((candidate) => candidate.id === conversation);
	return session === undefined ? { kind: "gone" } : { kind: "conversation", session };
};

/** The desk's top line: crumb · the row's state word · Convert to draft · Open beside · ⋯. */
function DeskCrumb({ row, controls, stage }: { readonly row: Row; readonly controls: Controls; readonly stage: Stage }) {
	const state = stateOf(row);
	const word = prStateWord(row) ?? PLATE_LABEL[row.plate].toLowerCase();
	const menuItems: MenuItem[] = [...verbItemsOf(row, controls), copyNumberItem(row), { label: "Close", onSelect: () => stage.close() }];
	return (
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
			{row.isMine ? <VerbPress verb={VERB.setDraft(row)} pr={row.number} controls={controls} /> : null}
			<IconButton name="split" label="Open beside" size={16} onClick={() => stage.open(String(row.number), "beside")} />
			<MenuButton items={menuItems} label="More" size={16} />
		</div>
	);
}

/** What the desk holds where no call waits on Brian: title · author · the worker's landed word · Next or the lead card · the gates · a kept review. */
function PlainSide({ row, rows, repository, controls, stage, words, onWords }: {
	readonly row: Row;
	readonly rows: readonly Row[];
	readonly repository: string;
	readonly controls: Controls;
	readonly stage: Stage;
	readonly words: string;
	readonly onWords: (words: string) => void;
}) {
	const lead = row.pending ? null : leadOf(row);
	const primary = lead !== null && lead.id !== "stop" ? lead : null;
	const stacked = rows.filter((candidate) => candidate.parent === row.number);
	const sent = () => onWords("");
	return (
		<div className="flex flex-col px-[18px] pb-4 pt-4">
			<h1 className="m-0 text-pane-title font-semibold leading-[1.35] text-ink">
				<Link href={row.url} label={`#${row.number} on GitHub`} className="mr-2 font-mono text-faint">#{row.number}</Link>
				{row.title}
			</h1>
			<div className="mt-[6px] flex min-w-0 flex-wrap items-center gap-[6px] text-note text-muted">
				<span className="text-faint">Author</span>
				<PrAuthor author={row.author} onSelect={() => stage.open(prFilterKey({ authors: [row.author], statuses: [] }))} />
				<span>· {ageOf(row)}</span>
				<span className="min-w-0 truncate font-mono">· <Link href={`https://github.com/${repository}/tree/${row.branch}`} label={`${row.branch} on GitHub`}>{row.branch}</Link> → {row.base}</span>
				{stacked.length === 0 ? null : (
					<span>
						· {stacked.map((child, index) => <span key={child.number}>{index === 0 ? "" : ", "}<Link href={child.url} label={`#${child.number} on GitHub`} className="font-mono">#{child.number}</Link></span>)} stacked on it
					</span>
				)}
			</div>
			<StackLinks rows={rows} selected={row} stage={stage} />
			{row.actionError ? <div role="alert" className="mt-4 text-note text-red">{row.actionError}</div> : null}
			{hoverVerbsOf(row).map((verb) => {
				const failure = failureOf(controls, row.number)(verb);
				return failure ? <div role="alert" key={verb.id} className="mt-3 text-note text-red">{failure}</div> : null;
			})}
			{row.pending ? <div role="status" className="mt-5 text-note text-muted">{pendingNote(row)}</div> : <>
			{row.isMine && isWorkersWord(row) ? <WorkerCard row={row} press={primary === null ? null : <VerbPress verb={primary} pr={row.number} controls={controls} kind="primary" />} /> : null}
			{row.isMine && row.next !== null ? <NextCard next={row.next} then={row.then} gates={row.gates} press={primary === null || isWorkersWord(row) ? null : <VerbPress verb={primary} pr={row.number} controls={controls} kind="primary" instruction={words} onRun={sent} />} /> : null}
			{row.isMine ? null : <LeadCard row={row} controls={controls} instruction={words} onRun={sent} />}
			<Gates gates={row.gates} {...(row.isMine ? { land: <AutoMergeSwitch row={row} controls={controls} /> } : {})} />
			<DraftCard row={row} controls={controls} />
			</>}
		</div>
	);
}

/** The held desk's head: the PR's number and title, and a refused press's reason. */
function HeldHeader({ row }: { readonly row: Row }) {
	return (
		<div className="grid gap-1">
			<h1 className="m-0 text-pane-title font-semibold leading-[1.35] text-ink">
				<Link href={row.url} label={`#${row.number} on GitHub`} className="mr-2 font-mono text-faint">#{row.number}</Link>
				{row.title}
			</h1>
			{row.actionError ? <div role="alert" className="text-note text-red">{row.actionError}</div> : null}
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
	const verb = row.isMine ? VERB.fix(row.number) : VERB.review(row.number);
	const key = verbKey(verb, row.number);
	const state = controls.state(key);
	const busy = state.busy === true;
	const send = () => {
		const message = words.trim();
		if (message === "") return;
		runWithWords(controls, key, verb.action, { pr: row.number, instruction: message }, () => onWords(""));
	};
	return (
		<div className="mt-auto flex flex-col gap-[6px] pt-[22px]" data-first-message={row.number}>
			<div className="rounded-pane border border-line-strong bg-surface shadow-card" aria-busy={busy || undefined}>
				<textarea
					className="block w-full resize-none border-0 bg-transparent px-[14px] pb-1 pt-3 font-sans text-pane-title font-normal text-ink outline-none placeholder:text-faint"
					rows={Math.min(6, Math.max(1, words.split("\n").length))}
					value={words}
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
					<Press kind="primary" size="comfortable" icon={verb.icon} busy={busy} disabled={words.trim() === ""} onClick={send}>
						{verb.label}
					</Press>
				</div>
			</div>
			{state.failure === undefined ? null : <div className="text-note text-red">{state.failure}</div>}
		</div>
	);
}
