
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Confirm, type Controls, cx, type DeskProps, EmptyState, Icon, IconButton, LandingBar, Link, LinkButton, Loader, MenuButton, type MenuItem, Palette, Press, type RegionProps, StateDot, Switch, type TendBoardSession, useIntents, useStationView } from "tend/kit";

import { DecisionRail, isCounting, ReviewBody } from "./held";
import { PrRegions, type BoardOwner } from "./regions";
import { TONE_DOT } from "./strip";
import type { WorkerCard as WorkerCardOf } from "../worker-delegation";
import { ageOf, dotClassOf, headlineFactsOf, Why } from "./line";
import type { LaneName } from "./memory";
import { asDrawn, controlOf, isAutoMergeOn, projectionOf, rowKey } from "./intents";
import { prFilterKey } from "./pr-filters";
import { PrAuthor } from "./chips";
import { prAge, prStateWord } from "./presentation";
import { departureWord, GATE_LABEL, leadOf, VERB } from "./view-presentation";
import type { BotFinding } from "./obligations";
import type { Decision, Gate, LeaseSession, OtherSession, PrsDraw, Row, RowLease } from "./view";
import type { PrExplanation } from "./store";
import { clockOf } from "../text";
import { FREE_WORDS } from "../pr-leases";
import { CloseConfirm, closeVerbsOf, copyNumberItem, failureOf, hoverVerbsOf, rewriteItemsOf, runWithWords, settingItemsOf, verbItemsOf, VerbPress, verbKey } from "./verbs";

type Stage = RegionProps["stage"];

const AUTO_MERGE_WORD = /^auto merge (on|off)$/;

function OutcomeNotice({ row }: { readonly row: Row }) {
	if (row.actionError === null) return null;
	return <span role="alert" className="block min-w-0 text-note text-red">{row.actionError}</span>;
}

function Work({ row, onExplain, explanation, busy, error }: { readonly row: Row; readonly onExplain: () => void; readonly explanation: PrExplanation | null; readonly busy: boolean; readonly error: string | null }) {
	const evidence = row.isMine ? row.work.fix : row.work.review;
	const lane = row.isMine ? "fix" : "review";
	const detail = explanation?.lanes[lane];
	const outcome = detail?.decision;
	let decision = "";
	if (outcome?.kind === "start") decision = "Ready to start";
	if (outcome?.kind === "idle") decision = "Nothing owed";
	if (outcome?.kind === "refused") decision = outcome.reason;
	const groups = [
		{ label: "Still owed", entries: evidence.owed },
		{ label: "Assigned", entries: evidence.inProgress },
		{ label: "Handled", entries: evidence.handled },
	];
	return (
		<section aria-label="Work at this head" className="mt-5 rounded-card border border-line-strong bg-surface px-4 py-3">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 className="m-0 text-row-title font-semibold text-ink">Work at this head</h2>
				<Press kind="quiet" size="sm" icon="list" busy={busy} onClick={onExplain}>Explain work</Press>
			</div>
			{groups.every((group) => group.entries.length === 0) ? <p className="m-0 mt-2 text-note text-muted">Nothing owed at this head</p> : null}
			{groups.filter((group) => group.entries.length > 0).map((group) => (
				<div key={group.label} className="mt-2 flex gap-3 text-note">
					<span className="w-24 flex-none text-faint">{group.label}</span>
					<span className="min-w-0 text-muted">{group.entries.join(" · ")}</span>
				</div>
			))}
			{error === null ? null : <p role="alert" className="mt-2 text-note text-red">{error}</p>}
			{detail === undefined ? null : (
				<div aria-label="Why this work can or cannot start" className="mt-3 border-t border-line pt-3 text-note text-muted">
					<span className="font-medium text-ink">{decision}</span>
					{detail.checks.filter((check) => !check.passed && check.reason !== decision).map((check) => <span key={check.name} className="ml-2">· {check.reason}</span>)}
				</div>
			)}
			<div className="mt-3 border-t border-line pt-3"><Why row={row} /></div>
		</section>
	);
}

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

function BotFindings({ row, findings, controls }: { readonly row: Row; readonly findings: readonly BotFinding[]; readonly controls: Controls }) {
	return (
		<div className="mt-3 text-note text-muted">
			<ul>{findings.map((finding) => <li key={finding.id}>@{finding.by}{finding.where === null ? "" : ` · ${finding.where}`} · {finding.firstLine}</li>)}</ul>
			<div className="mt-2"><VerbPress verb={VERB.dismissFindings(row.number)} pr={row.number} controls={controls} /></div>
		</div>
	);
}

const isWorkersWord = (row: Row): boolean => row.press === "push" || (row.isLanded && row.landing?.by !== "self-review");

const LANE_WORD: Readonly<Record<LaneName, string>> = { fix: "Fix", "second-pass": "Second pass", revise: "Revise", review: "Review", "self-review": "Self-review", nudge: "Nudge", rerequest: "Ask again", "held-reply": "Held reply", cleanup: "Cleanup", verdict: "Queue verdict", followups: "Follow-ups", rebase: "Rebase", requeue: "Re-queue" };

function WorkerCard({ row, press }: { readonly row: Row; readonly press: ReactNode }) {
	const [word = "", ...facts] = headlineFactsOf(row);
	return (
		<div data-worker-word="" data-state={row.state} className={cx("mt-5 grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-3 rounded-card border bg-surface px-[14px] py-3 shadow-card", row.state === "needs" ? "border-amber" : "border-line-strong")}>
			<span className="inline-flex items-center gap-[6px] text-eyebrow font-semibold uppercase tracking-[0.05em] text-faint"><StateDot state={row.state} className={dotClassOf(row.state)} />{row.landing === null ? "" : LANE_WORD[row.landing.by]}</span>
			<span className="flex min-w-0 flex-col gap-1">
				<span className="text-pane-title font-medium text-ink">{word}</span>
				{facts.length === 0 ? null : <span className="text-meta text-muted">{facts.join(" · ")}</span>}
			</span>
			<span className="inline-flex items-center gap-2">{press}</span>
		</div>
	);
}

function LeadCard({ row, controls, instruction, onRun }: { readonly row: Row; readonly controls: Controls; readonly instruction?: string; readonly onRun?: () => void }) {
	const age = prAge(row.waitingHours);
	const [word = row.plateLabel.toLowerCase(), ...rest] = headlineFactsOf(row);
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
				{row.isWorking ? null : <VerbPress verb={review} pr={row.number} controls={controls} kind="primary" {...(instruction === undefined ? {} : { instruction })} {...(onRun === undefined ? {} : { onRun })} />}
			</span>
		</div>
	);
}

const autoMergeKey = (row: Row): string => controlOf("auto-merge", row.number);

function AutoMergeSwitch({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const on = isAutoMergeOn(row);
	const key = autoMergeKey(row);
	const state = controls.state(key);
	return (
		<>
			<Switch label="Auto merge" on={on} busy={state.busy === true} onFlip={(flip) => controls.run(key, "auto-merge", { pr: row.number, on: flip })} />
			{state.failure === undefined ? null : <span className="ml-2 text-note text-red">{state.failure}</span>}
		</>
	);
}

function DraftSwitch({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const verb = VERB.setDraft(row);
	const key = verbKey(verb, row.number);
	const state = controls.state(key);
	return (
		<div data-pr-settings="" className="mt-3 flex items-center gap-2">
			<Switch label="Draft" on={row.isDraft} busy={state.busy === true} title={verb.label} onFlip={(draft) => controls.run(key, verb.action, { pr: row.number, draft })} />
			{state.failure === undefined ? null : <span className="text-note text-red">{state.failure}</span>}
		</div>
	);
}

function DraftPresses({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const post = VERB.post(row.number);
	const discard = VERB.discard(row.number);
	return (
		<>
			<div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
				<VerbPress verb={post} pr={row.number} controls={controls} kind="primary" />
				<VerbPress verb={discard} pr={row.number} controls={controls} />
			</div>
			{[post, discard].map((verb) => {
				const failure = failureOf(controls, row.number)(verb);
				return failure ? <div role="alert" key={verb.id} className="text-note text-red">{failure}</div> : null;
			})}
		</>
	);
}

function DraftCard({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	const draft = row.reviewOnDesk;
	if (draft === null) return null;
	return (
		<section data-draft={row.number} aria-label={`Drafted review for PR ${row.number}`} className="mt-5 grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3">
			<ReviewBody draft={draft} title={row.isReviewPublic ? "Draft" : "Self-review"} />
			{row.isReviewPublic ? <DraftPresses row={row} controls={controls} /> : null}
		</section>
	);
}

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

const movedSessionOf = (result: unknown): string | null =>
	typeof result === "object" && result !== null && "sessionId" in result && typeof result.sessionId === "string" ? result.sessionId : null;

export function PrDesk({ draw, dispatch, staged, stage, Conversation, Boards, rememberDesk }: DeskProps<PrsDraw, WorkerCardOf>) {
	const station = useStationView();
	const drawn = draw?.rows ?? [];
	const leaving = async (action: string, input: object) => {
		const result = await dispatch(action, input);
		if (action === "mute") stage.close();
		const moved = action === "to-workers" ? movedSessionOf(result) : null;
		if (moved !== null) stage.openSession?.(moved, "replace");
		return result;
	};
	const intents = useIntents({ identity: `${station.id}:${draw?.repository}`, rows: drawn, keyOf: rowKey, dispatch: leaving, projectionOf: projectionOf(drawn) });
	const controls = intents.controls;
	const pr = Number(staged);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	const [words, setWords] = useState("");
	const [explanation, setExplanation] = useState<PrExplanation | null>(null);
	const [explainError, setExplainError] = useState<string | null>(null);
	const [explaining, setExplaining] = useState(false);
	useEffect(() => {
		if (Number.isFinite(pr)) void dispatchRef.current("refresh", {}).catch(() => {});
		setWords("");
		setExplanation(null);
		setExplainError(null);
	}, [pr]);
	const row = asDrawn(intents.rows).find((candidate) => candidate.number === pr);
	if (draw === null) return null;
	if (row === undefined) return <EmptyState icon="git">PR #{staged} is not on the board</EmptyState>;
	const called = calledOf(row, drawn.find((candidate) => candidate.number === pr), controls);
	const decision = called.pending ? null : called.decision;
	const isMineHeldFix = called.isMine && called.held?.side === "fix";
	const shownExplanation = explanation?.number === row.number && explanation.head === row.head ? explanation : null;
	const explain = async () => {
		setExplaining(true);
		setExplainError(null);
		try {
			const result = await dispatchRef.current("explain", { pr: row.number });
			if (typeof result !== "object" || result === null || !("lanes" in result)) throw new Error("No explanation returned.");
			setExplanation(result as PrExplanation);
		} catch (error) {
			setExplainError(error instanceof Error ? error.message : String(error));
		} finally {
			setExplaining(false);
		}
	};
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
					<PlainSide row={row} rows={draw.rows} sessions={station.sessions} leaseSessions={draw.leaseSessions} repository={draw.repository} controls={controls} stage={stage} words={words} onWords={setWords} onExplain={explain} explanation={shownExplanation} explaining={explaining} explainError={explainError} />
				) : (
					<>
						<div className="px-[18px] pt-4"><HeldHeader row={row} controls={controls} /></div>
						<DecisionRail key={`${row.number}:${decision.question}`} row={called} decision={decision} controls={controls} seeOnBoard={seeOnBoard === null ? null : () => seeOnBoard(decision.section)} />
						<div className="px-[18px]"><WorkersLine workers={row.workers} sessions={station.sessions} stage={stage} /></div>
						{row.lease === null ? null : <div className="px-[18px]"><LeaseLine row={row} lease={row.lease} sessions={draw.leaseSessions} controls={controls} stage={stage} /></div>}
						<div className="px-[18px] pb-4"><Work row={row} onExplain={explain} explanation={shownExplanation} busy={explaining} error={explainError} /></div>
						{isMineHeldFix ? <div data-held-below className="px-[18px] pb-4"><Gates gates={row.gates} land={<AutoMergeSwitch row={row} controls={controls} />} /></div> : null}
					</>
				)}
				foot={decision === null && !row.pending ? <div className="flex-none px-[18px] pb-4"><FirstMessage row={row} controls={controls} words={words} onWords={setWords} /></div> : null}
			/>
		</div>
	);
}

const calledOf = (shown: Row, asked: Row | undefined, controls: Controls): Row => {
	if (asked !== undefined && isCounting(asked, controls)) return asked;
	return shown;
};

const conversationOf = (row: Row, decision: Decision | null): string | null => {
	if (decision !== null) return decision.conversation;
	return row.session === null ? null : row.session.id;
};

const ownerOf = (conversation: string | null, sessions: readonly TendBoardSession[]): BoardOwner => {
	if (conversation === null) return { kind: "none" };
	const session = sessions.find((candidate) => candidate.id === conversation);
	return session === undefined ? { kind: "gone" } : { kind: "conversation", session };
};

function SentToWorkers({ departure, stage }: { readonly departure: NonNullable<Row["departure"]>; readonly stage: Stage }) {
	return (
		<div role="status" className="mt-4 flex flex-wrap items-center gap-2 text-note text-muted">
			<span>{departureWord(departure)}</span>
			{stage.openSession === undefined ? null : <LinkButton className="text-note" onClick={() => stage.openSession?.(departure.sessionId, "replace")}>Open it in Workers</LinkButton>}
		</div>
	);
}

const WORKER_SIDES = [["author", "Author"], ["reviewer", "Reviewer"]] as const;

function WorkersLine({ workers, sessions, stage }: { readonly workers: Row["workers"]; readonly sessions: readonly TendBoardSession[]; readonly stage: Stage }) {
	const shown = WORKER_SIDES.flatMap(([side, word]) => sessions.filter((session) => session.id === workers[side]).map((session) => ({ word, session })));
	if (shown.length === 0) return null;
	return (
		<div data-workers className="mt-3 flex flex-wrap items-center gap-x-3 text-note text-muted">
			{shown.map(({ word, session }) => (
				<span key={word}>{word}: <LinkButton className="text-note" onClick={() => stage.openSession?.(session.id, "replace")}>{session.displayName}</LinkButton></span>
			))}
		</div>
	);
}

function LeaseHolderLink({ session, stage }: { readonly session: NonNullable<Row["leaseSession"]>; readonly stage: Stage }) {
	return <LinkButton className="text-note" onClick={() => stage.openSession?.(session.id, "replace")}>Open {session.name}</LinkButton>;
}

function LeaseHolderName({ holder, stage }: { readonly holder: NonNullable<RowLease["holder"]>; readonly stage: Stage }) {
	if (holder.kind === "station" || stage.openSession === undefined) return <>{holder.name}</>;
	return <LinkButton className="text-note" onClick={() => stage.openSession?.(holder.id, "replace")}>{holder.name}</LinkButton>;
}

function LeaseHolder({ lease, stage }: { readonly lease: RowLease; readonly stage: Stage }) {
	if (lease.holder === null) return <>{FREE_WORDS}</>;
	if (lease.idleSince === null) return <LeaseHolderName holder={lease.holder} stage={stage} />;
	return <>held by idle <LeaseHolderName holder={lease.holder} stage={stage} /> since {clockOf(Date.parse(lease.idleSince))}</>;
}

const OTHER_SESSIONS = "Other sessions…";

function SessionSearch({ sessions, onPick, onCancel }: { readonly sessions: readonly OtherSession[]; readonly onPick: (session: OtherSession) => void; readonly onCancel: () => void }) {
	const [query, setQuery] = useState("");
	const needle = query.trim().toLowerCase();
	const found = sessions.filter((session) => [session.name, session.title ?? ""].some((text) => text.toLowerCase().includes(needle)));
	return (
		<div
			className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
			onClick={onCancel}
			onKeyDown={(event) => {
				if (event.key !== "Escape") return;
				event.preventDefault();
				event.stopPropagation();
				onCancel();
			}}
		>
			<div onClick={(event) => event.stopPropagation()}>
				<Palette
					title={OTHER_SESSIONS}
					placeholder="Search by callsign or title"
					size="shell"
					query={query}
					onQuery={setQuery}
					sections={[{ rows: found.map((session) => ({ id: `lease-to-${session.id}`, icon: "users", label: session.name, ...(session.title === null || session.title === session.name ? {} : { sub: session.title }), onSelect: () => onPick(session) })) }]}
					onCancel={onCancel}
				/>
			</div>
		</div>
	);
}

function LeaseLine({ row, lease, sessions, controls, stage }: { readonly row: Row; readonly lease: RowLease; readonly sessions: readonly OtherSession[]; readonly controls: Controls; readonly stage: Stage }) {
	const [giving, setGiving] = useState<LeaseSession | null>(null);
	const [searching, setSearching] = useState(false);
	const station = useStationView();
	const stationTarget: LeaseSession = { id: station.id, name: station.title };
	const { holder, asks, targets } = lease;
	const shown = new Set([...targets.map((target) => target.id), ...(holder?.kind === "session" ? [holder.id] : [])]);
	const rest = sessions.filter((session) => !shown.has(session.id));
	const relevant: MenuItem[] = targets.length === 0
		? [{ label: `No session works on #${row.number}`, disabled: true }]
		: targets.map((target) => ({ label: target.name, fact: target.why, onSelect: () => setGiving(target) }));
	const items: MenuItem[] = [
		...relevant,
		...(holder?.kind === "station" ? [] : [{ label: stationTarget.name, onSelect: () => setGiving(stationTarget) }]),
		{ label: OTHER_SESSIONS, onSelect: () => setSearching(true) },
	];
	const give = (to: LeaseSession) => {
		const verb = VERB.giveLease(row.number, to.id);
		controls.run(verbKey(verb, row.number), verb.action, verb.input);
		setGiving(null);
	};
	return (
		<div className="mt-4 flex flex-wrap items-center gap-2 text-note text-muted">
			<span data-lease>Lease: <LeaseHolder lease={lease} stage={stage} />{asks.map((ask) => ` · ${ask.name} asks: ${ask.why}`).join("")}</span>
			{lease.blockers.map((blocker) => (
				<span key={blocker.id} data-blocker={blocker.id} className="inline-flex items-center gap-2">
					<span>Held by {blocker.words}</span>
					<VerbPress verb={VERB.unblock(row.number, blocker.id)} pr={row.number} controls={controls} />
				</span>
			))}
			{asks.map((ask) => <VerbPress key={ask.id} verb={VERB.grantLease(row.number, ask.name)} pr={row.number} controls={controls} />)}
			{asks.length === 0 ? null : <VerbPress verb={VERB.denyLease(row.number, asks[0]!.name)} pr={row.number} controls={controls} />}
			<MenuButton label="Give lease to…" press={{ word: "Give lease to…", kind: "quiet", size: "comfortable" }} items={items} />
			{searching ? <SessionSearch sessions={rest} onPick={(session) => { setSearching(false); setGiving(session); }} onCancel={() => setSearching(false)} /> : null}
			{giving === null ? null : (
				<Confirm title={`Give #${row.number}'s lease to ${giving.name}?`} verb="Give lease" danger={false} onCancel={() => setGiving(null)} onConfirm={() => give(giving)}>
					<p>Only {giving.name} pushes to #{row.number} then. Everyone involved hears that you gave it.</p>
				</Confirm>
			)}
		</div>
	);
}

function DeskCrumb({ row, controls, stage }: { readonly row: Row; readonly controls: Controls; readonly stage: Stage }) {
	const word = prStateWord(row) ?? row.plateLabel.toLowerCase();
	const [isClosing, setClosing] = useState(false);
	const close: MenuItem[] = closeVerbsOf(row).map((verb) => ({ label: verb.label, danger: true, onSelect: () => setClosing(true) }));
	const menuItems: MenuItem[] = [...verbItemsOf(row, controls), ...settingItemsOf(row, controls), ...rewriteItemsOf(row, controls), ...close, copyNumberItem(row), { label: "Close tab", onSelect: () => stage.close() }];
	const toWorkers = row.isMine && row.canSendToWorkers ? VERB.toWorkers(row.number) : null;
	return (
		<div className="relative flex h-[50px] min-w-0 flex-none items-center gap-[10px] border-b border-line pl-5 pr-3 phone:gap-[6px] phone:pl-2 phone:pr-2">
			<span className="flex min-w-0 items-center gap-2 text-note text-muted">
				<span className="font-semibold text-ink phone:hidden">Pull requests</span>
				<span className="text-faint phone:hidden">›</span>
				<Link href={row.url} label={`#${row.number} on GitHub`} className="font-mono">#{row.number}</Link>
			</span>
			<span className="flex-1" />
			<span className="inline-flex min-w-0 items-center gap-[6px] overflow-hidden whitespace-nowrap text-note text-muted">
				{row.pending ? <Loader size="sm" label="Pending" /> : <StateDot state={row.state} />}
				<span className="truncate">{row.pending ? `Pending ${row.pending}` : word}</span>
			</span>
			{toWorkers === null ? null : <VerbPress verb={toWorkers} pr={row.number} controls={controls} />}
			{row.isMine ? <span className="phone:hidden"><VerbPress verb={VERB.setDraft(row)} pr={row.number} controls={controls} /></span> : null}
			<IconButton name="split" label="Open beside" size={16} onClick={() => stage.open(String(row.number), "beside")} />
			<MenuButton items={menuItems} label="More" size={16} />
			{isClosing ? <CloseConfirm row={row} controls={controls} onDone={() => setClosing(false)} /> : null}
		</div>
	);
}

function PlainSide({ row, rows, sessions, leaseSessions, repository, controls, stage, words, onWords, onExplain, explanation, explaining, explainError }: {
	readonly row: Row;
	readonly rows: readonly Row[];
	readonly sessions: readonly TendBoardSession[];
	readonly leaseSessions: readonly OtherSession[];
	readonly repository: string;
	readonly controls: Controls;
	readonly stage: Stage;
	readonly words: string;
	readonly onWords: (words: string) => void;
	readonly onExplain: () => void;
	readonly explanation: PrExplanation | null;
	readonly explaining: boolean;
	readonly explainError: string | null;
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
			{row.actionError ? <div className="mt-4"><OutcomeNotice row={row} /></div> : null}
			{row.departure === null ? null : <SentToWorkers departure={row.departure} stage={stage} />}
			<WorkersLine workers={row.workers} sessions={sessions} stage={stage} />
			{row.lease === null ? null : <LeaseLine row={row} lease={row.lease} sessions={leaseSessions} controls={controls} stage={stage} />}
			{hoverVerbsOf(row).map((verb) => {
				const failure = failureOf(controls, row.number)(verb);
				return failure ? <div role="alert" key={verb.id} className="mt-3 text-note text-red">{failure}</div> : null;
			})}
			{row.pending ? <div role="status" className="mt-5 flex flex-wrap items-center gap-2 text-note text-muted"><span>{pendingNote(row)}</span>{row.leaseSession === null || stage.openSession === undefined ? null : <LeaseHolderLink session={row.leaseSession} stage={stage} />}</div> : <>
			{row.isMine && isWorkersWord(row) ? <WorkerCard row={row} press={primary === null ? null : <VerbPress verb={primary} pr={row.number} controls={controls} kind="primary" />} /> : null}
			{row.isMine && row.next !== null ? <NextCard next={row.next} then={row.then} gates={row.gates} press={primary === null || isWorkersWord(row) ? null : <VerbPress verb={primary} pr={row.number} controls={controls} kind="primary" instruction={words} onRun={sent} />} /> : null}
			{row.isMine ? null : <LeadCard row={row} controls={controls} instruction={words} onRun={sent} />}
			<Gates gates={row.gates} {...(row.isMine ? { land: <AutoMergeSwitch row={row} controls={controls} /> } : {})} />
			{row.commentsNeedingNoWork.map((line) => <div key={line} className="mt-3 text-note text-muted">{line}</div>)}
			{row.followupsForSpec.map((line) => <div key={line} className="mt-3 text-note text-muted">{line}</div>)}
			{row.botPause === null ? null : <BotFindings row={row} findings={row.botPause.findings} controls={controls} />}
			{row.rulings.length === 0 ? null : <div className="mt-3 text-note text-muted">Rulings: {row.rulings.join(" · ")}</div>}
			{row.preview === null ? null : <div data-preview-round className="mt-3 text-note text-muted">{row.preview}</div>}
			{row.mergeRules.length === 0 ? null : (
				<div data-merge-rules className="mt-3 text-note text-muted">
					<div>Before this merges</div>
					{row.mergeRules.map((rule) => <div key={rule.words}>{rule.met ? "✓" : "○"} {rule.words}</div>)}
					{row.mergeRulesNotice === null ? null : <div>{row.mergeRulesNotice}</div>}
				</div>
			)}
			{row.isMine ? <DraftSwitch row={row} controls={controls} /> : null}
			<Work row={row} onExplain={onExplain} explanation={explanation} busy={explaining} error={explainError} />
			<DraftCard row={row} controls={controls} />
			</>}
		</div>
	);
}

function HeldHeader({ row, controls }: { readonly row: Row; readonly controls: Controls }) {
	return (
		<div className="grid gap-1">
			<h1 className="m-0 text-pane-title font-semibold leading-[1.35] text-ink">
				<Link href={row.url} label={`#${row.number} on GitHub`} className="mr-2 font-mono text-faint">#{row.number}</Link>
				{row.title}
			</h1>
			{row.actionError ? <OutcomeNotice row={row} /> : null}
		</div>
	);
}

const pendingNote = (row: Row): string => {
	const worker = row.pending === "review" ? "reviewer" : "fixer";
	if (row.waits.length === 0) return `Preparing the ${worker}. Pending until the worker starts.`;
	return `Queued: ${row.waits.join(", ")}. The ${worker} starts once that clears; Stop lets the press go.`;
};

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
