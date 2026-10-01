import { useEffect, useMemo, useRef, useState } from "react";
import { Chip, type Controls, cx, type DeskProps, EmptyState, Icon, IconButton, type IconName, Link, Loader, MenuButton, type MenuItem, Press, Prose, StateDot, useStationView, useControls, useNow, useScreen } from "tend/kit";

import { AskAnswer } from "./lib/ask-answer";
import { shapeOf } from "./lib/asks";
import { ticketRows } from "./command-center";
import { dotClassOf, RefChip } from "./marks";
import type { LaneName, Proposal, Session } from "./memory";
import { flatten, pageOf } from "./page";
import { ageOf, assigneeWord, detailOf, PLATE_LABEL, PRIORITY_WORD, prRefOf, stateFactOf, STATUS_WORD, type BacklogDrawLike, type DrawnRow } from "./presentation";
import { dispatchOn, keepVerbOf, leadOf, runWithWords, startVerbOf, useHands, verbKey, verbOn, VerbPress, type Hands, type Stage } from "./verbs";

/* The DESK of one ticket: crumb · plate · state word · #PR · Open beside · ⋯; title · facts · the Next card · Sub-issues · Spec · Ticket · the spec conversation with the crew strip in its head, or the composer whose press is Spec or Start. The view decides; this file is kit pieces over it. */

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

/** The lane's held spec, named `draft` (store.ts), then every write stacked on the ticket by its own id. */
const LANE_DRAFT = "draft";
type Waiting = { readonly which: string; readonly proposal: Proposal };
const waitingOf = (row: DrawnRow): Waiting[] => [
	...(row.draft === null || "stackId" in row.draft ? [] : [{ which: LANE_DRAFT, proposal: row.draft }]),
	...row.stacked.map((stacked) => ({ which: stacked.stackId, proposal: stacked })),
];

/** Every proposal waiting for Brian — the drafted spec, a held write, several at once — each with its own Post and Discard. */
function DraftCards({ row, controls }: { readonly row: DrawnRow; readonly controls: Controls }) {
	return <>{waitingOf(row).map((waiting) => <DraftCard key={waiting.which} row={row} waiting={waiting} controls={controls} />)}</>;
}

function DraftCard({ row, waiting, controls }: { readonly row: DrawnRow; readonly waiting: Waiting; readonly controls: Controls }) {
	const draft = waiting.proposal;
	const words = proposalWordsOf(draft);
	const input = { id: row.id, proposal: waiting.which };
	const post = verbOn(row, `post:${waiting.which}`, "Post", "send", { action: "post", input });
	const discard = verbOn(row, `discard:${waiting.which}`, "Discard", "x", { danger: true, action: "discard", input });
	return (
		<section data-draft={row.id} data-proposal={waiting.which} aria-label={`${words.title} for ${row.id}`} className="mt-5 grid gap-2 rounded-card border border-line-strong bg-card px-4 py-3">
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
	const split = verbOn(row, "split", "Split", "shapes", { action: "spec", input: { id: row.id, instruction: SPLIT_INSTRUCTION } });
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
					{children.map((child) => {
						const lead = leadOf(child);
						return (
							<li key={child.id} data-sub-issue={child.id} className="flex items-center gap-3 border-t border-line py-2">
								<StateDot state={child.state} />
								<button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left" onClick={() => stage.open(child.id)}>
									<span className="font-mono text-fact text-faint">{child.id}</span>
									<span className="truncate text-ui text-ink">{child.title}</span>
									<span className="truncate text-meta text-muted">{child.headline}</span>
								</button>
								{child.whyNot.start.length === 0 && child.press !== "start" && !isBuilding(child) ? <VerbPress verb={startVerbOf(child)} id={child.id} controls={controls} /> : null}
								{lead === null ? null : <VerbPress verb={lead} id={child.id} controls={controls} />}
								<Press kind="quiet" size="comfortable" icon="chevron_r" onClick={() => stage.open(child.id)}>Open</Press>
							</li>
						);
					})}
				</ul>
			)}
		</section>
	);
}

const hoursSince = (at: string, now: number): number => Math.max(0, now - Date.parse(at)) / 3_600_000;

/** The Spec card's standing: when the spec was posted, else whether one stands. */
const specStandingOf = (row: DrawnRow, now: number): string => {
	const spec = row.spec;
	if (spec !== null) return `posted to Linear ${ageOf(hoursSince(spec.at, now)) ?? "just now"} ago`;
	return row.isSpecced ? "specced" : "no spec";
};

/** What stands where no spec was posted yet. */
const specNoteOf = (row: DrawnRow): string => (row.isSpecced ? "The spec stands on the ticket." : "Nothing posted yet — Spec writes one.");

/** The posted spec: the spec worker's last comment on the ticket, and when it was posted — and, on a ticket changed since, Spec stands. */
function SpecCard({ row, now, controls }: { readonly row: DrawnRow; readonly now: number; readonly controls: Controls }) {
	const spec = row.spec;
	return (
		<section data-spec="" aria-label="Spec" className="mt-[22px]">
			<div className="flex items-center gap-3">
				<h2 className="m-0 text-row-title font-semibold text-ink">Spec</h2>
				<span className="font-mono text-fact text-faint">{specStandingOf(row, now)}</span>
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
	...(row.cycle === null ? [] : [{ label: "Cycle", value: String(row.cycle) }]),
	...(children.length === 0 ? [] : [{ label: "Sub-issues", value: countWithBuilding(children) }]),
	{ label: "Assignee", value: row.isMine ? assigneeWord("me") : "Someone else" },
];

export function TicketDesk({ draw, dispatch, staged, stage, Conversation }: DeskProps<BacklogDrawLike>) {
	const station = useStationView();
	const screen = useScreen();
	const controls = useControls(async (action, input) => { const result = await dispatch(action, input); if (action === "notNow") stage.close(); return result; });
	const onBoard = useMemo(() => new Set(station.sessions.map((session) => session.id)), [station.sessions]);
	const hands = useHands(stage);
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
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
	const menuItems: MenuItem[] = ticketRows(row, [], { dispatch: dispatchOn(controls, row.id), open: (id, how) => stage.open(id, how), openPr: hands.openPr, openOutside: hands.openOutside, copy: hands.copy }).map((item) => ({ label: item.title, onSelect: () => { item.onSelect(); } }));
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
				<MenuButton items={[...menuItems, { label: "Close", onSelect: () => stage.close() }]} label="More" size={16} />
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
					<DraftCards row={row} controls={controls} />
					<SubIssues row={row} children={children} controls={controls} stage={stage} />
					<SpecCard row={row} now={now} controls={controls} />
					<section data-ticket-body="" aria-label="Ticket" className="mt-[22px]">
						<div className="flex items-baseline gap-3">
							<h2 className="m-0 text-row-title font-semibold text-ink">Ticket</h2>
							{row.url === null ? null : <Link href={row.url} variant="accent" leaves label={`Open ${row.id} in Linear`} className="font-mono text-fact">Open in Linear</Link>}
						</div>
						<Prose>{row.body === "" ? "No description." : row.body}</Prose>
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
	const verb = row.isSpecced && row.plate === "now" ? startVerbOf(row) : verbOn(row, "spec", "Spec", "pencil");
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
