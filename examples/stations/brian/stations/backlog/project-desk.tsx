import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ageOf, Banner, Chip, cx, type DeskProps, EmptyState, FoldedTurn, Icon, IconButton, Link, Loader, MarkdownPreview, Press, StateWord, useNow, useScreen, useStationView, useTimers } from "tend/kit";

import { messageOf } from "./lib/errors";
import { sessionIdOf } from "./lib/lead-slot";
import { projectLeadAmongPeers, projectLeadOf } from "./lib/projects";
import { caughtUp, conversationStanding, peerStanding, PROJECT_CLOSED_ACTION, PROJECT_DESK_ACTION, PROJECT_THREAD_ACTION, projectDeskOf, threadOf, withOlder, type ClosedRead, type ClosedRows, type DeskOnTicket, type DeskPeer, type DeskPrRow, type DeskRead, type DeskTicketRow, type DeskWork, type DeskWorkRead, type HeldThread, type Standing, type ThreadPage, type ThreadParty, type ThreadRow, type TicketsRead } from "./project-desk-model";
import { projectFilterKey, type BacklogDrawLike } from "./presentation";
import type { PROJECT_LEAD_ACTION } from "./project-lead";
import type { TicketRead } from "./desk-tickets";

const READ_AGAIN_MS = 30_000;
const READ_BACK_PAGES = 5;

type Stage = DeskProps["stage"];

type Older = { readonly kind: "idle" } | { readonly kind: "reading" } | { readonly kind: "failed"; readonly why: string };

function StandingMark({ standing }: { readonly standing: Standing }) {
	return (
		<span data-standing={standing.dot} className="w-[88px] flex-none">
			<StateWord state={standing.dot}>{standing.word}</StateWord>
		</span>
	);
}

function WorkLine({ work, stage, showTicket }: { readonly work: DeskWork; readonly stage: Stage; readonly showTicket: boolean }) {
	const open = stage.openSession === undefined ? null : () => stage.openSession?.(work.id, "beside");
	return (
		<li data-work={work.id} className="flex min-w-0 items-center gap-2 py-[3px]">
			<StandingMark standing={work.standing} />
			<button type="button" disabled={open === null} onClick={open ?? undefined} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent p-0 text-left text-ui text-ink hover:text-accent-text disabled:cursor-default">
				{showTicket && work.ticket !== null ? <span className="flex-none font-mono text-fact text-faint">{work.ticket}</span> : null}
				{work.name === null ? <span className="min-w-0 truncate font-mono text-fact">{work.callsign}</span> : <span className="min-w-0 truncate">{work.name}</span>}
			</button>
			<Chip mono={false} className="flex-none">{work.station}</Chip>
			{work.name === null ? null : <span className="flex-none font-mono text-fact text-faint phone:hidden">{work.callsign}</span>}
		</li>
	);
}

function TicketHead({ row, stage, closed }: { readonly row: DeskTicketRow; readonly stage: Stage; readonly closed: boolean }) {
	const name = (
		<>
			<span className="flex-none font-mono text-fact font-normal text-faint">{row.key}</span>
			<span data-ticket-title="" className={cx("min-w-0 truncate text-ui font-medium", closed ? "text-muted" : "text-ink")}>{row.title}</span>
		</>
	);
	const look = "flex min-w-0 flex-1 items-center gap-2 text-left no-underline";
	switch (row.opens.kind) {
		case "desk":
			return <button type="button" className={cx(look, "cursor-pointer rounded-press border-0 bg-transparent p-0 hover:bg-hover")} onClick={() => stage.open(row.key)}>{name}</button>;
		case "linear":
			return <Link href={row.opens.url} label={`${row.key} in Linear`} className={look}>{name}</Link>;
		case "none":
			return <span className={look}>{name}</span>;
	}
}

const PR_LOOK = "flex min-w-0 flex-1 items-center gap-2 text-ui text-ink no-underline hover:text-accent-text";

function PrName({ pr, showTicket }: { readonly pr: DeskPrRow; readonly showTicket: boolean }) {
	return (
		<>
			{showTicket && pr.ticket !== null ? <span className="flex-none font-mono text-fact text-faint">{pr.ticket}</span> : null}
			<span className="flex-none font-mono text-fact text-faint">#{pr.number}</span>
			<span className="min-w-0 truncate">{pr.title}</span>
		</>
	);
}

function PrOpening({ pr, stage, showTicket }: { readonly pr: DeskPrRow; readonly stage: Stage; readonly showTicket: boolean }) {
	const { openDesk } = stage;
	if (openDesk === undefined) return <Link href={pr.url} label={`#${pr.number} on GitHub`} className={PR_LOOK}><PrName pr={pr} showTicket={showTicket} /></Link>;
	return (
		<button type="button" aria-label={`Open #${pr.number}`} onClick={() => openDesk(pr.desk, "beside")} className={cx(PR_LOOK, "cursor-pointer rounded-press border-0 bg-transparent p-0 text-left")}>
			<PrName pr={pr} showTicket={showTicket} />
		</button>
	);
}

function PrLine({ pr, stage, showTicket }: { readonly pr: DeskPrRow; readonly stage: Stage; readonly showTicket: boolean }) {
	return (
		<li data-pr={pr.number} className="flex min-w-0 items-center gap-2 py-[3px]">
			<StandingMark standing={pr.standing} />
			<PrOpening pr={pr} stage={stage} showTicket={showTicket} />
		</li>
	);
}

function OnTicketLines({ on, stage, showTicket }: { readonly on: DeskOnTicket; readonly stage: Stage; readonly showTicket: boolean }) {
	return (
		<>
			{on.work.map((work) => <WorkLine key={work.id} work={work} stage={stage} showTicket={showTicket} />)}
			{on.prs.map((pr) => <PrLine key={pr.number} pr={pr} stage={stage} showTicket={showTicket} />)}
		</>
	);
}

function TicketLine({ row, stage, closed }: { readonly row: DeskTicketRow; readonly stage: Stage; readonly closed: boolean }) {
	const facts = [row.facts.status, row.facts.priority, ...(row.facts.cycle === null ? [] : [row.facts.cycle])];
	return (
		<li data-ticket={row.key} className="flex min-w-0 flex-col gap-1 border-t border-line py-[10px]">
			<div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
				<TicketHead row={row} stage={stage} closed={closed} />
				<span data-ticket-facts="" className="flex-none whitespace-nowrap text-note text-muted phone:w-full">{facts.join(" · ")}</span>
			</div>
			{row.work.length + row.prs.length === 0 ? null : (
				<ul className="m-0 list-none pl-[2px] pt-1">
					<OnTicketLines on={row} stage={stage} showTicket={false} />
				</ul>
			)}
		</li>
	);
}

function SectionHead({ title, count }: { readonly title: string; readonly count: number }) {
	return (
		<div className="flex items-baseline gap-3 pb-2">
			<h2 className="m-0 text-row-title font-semibold text-ink">{title}</h2>
			<span className="font-mono text-fact text-faint">{count}</span>
		</div>
	);
}

function ClosedBody({ closed, stage }: { readonly closed: ClosedRows; readonly stage: Stage }) {
	switch (closed.kind) {
		case "unasked":
		case "asking":
			return <div className="py-2"><Loader label="Reading the closed tickets" /></div>;
		case "unread":
			return <p role="alert" className="m-0 py-2 text-note text-red">{closed.why}</p>;
		case "read":
			return closed.rows.length === 0 ? <p className="m-0 py-2 text-meta text-muted">No closed tickets.</p> : (
				<ul data-project-closed="" className="m-0 mt-1 list-none p-0">
					{closed.rows.map((row) => <TicketLine key={row.key} row={row} stage={stage} closed />)}
				</ul>
			);
	}
}

function ClosedTickets({ closed, onAsk, stage }: { readonly closed: ClosedRows; readonly onAsk: () => void; readonly stage: Stage }) {
	const [open, setOpen] = useState(false);
	const toggle = () => {
		if (!open) onAsk();
		setOpen(!open);
	};
	return (
		<div className="border-t border-line pt-2">
			<button type="button" aria-expanded={open} onClick={toggle} className="inline-flex cursor-pointer items-center gap-2 rounded-press border-0 bg-transparent px-1 py-[3px] text-ui text-muted hover:bg-hover hover:text-ink">
				<Icon name={open ? "chevron_d" : "chevron_r"} size={12} />
				Closed
				{closed.kind === "read" ? <span className="font-mono text-fact text-faint">{closed.rows.length}</span> : null}
			</button>
			{open ? <ClosedBody closed={closed} stage={stage} /> : null}
		</div>
	);
}

function WorkSection({ work, onAskClosed, stage }: { readonly work: DeskWorkRead; readonly onAskClosed: () => void; readonly stage: Stage }) {
	if (work.kind === "unread") {
		return (
			<section data-project-tickets="" aria-label="Sessions" className="mt-[22px]">
				<SectionHead title="Sessions" count={work.sessions.length + work.prs.length} />
				<p role="alert" className="m-0 pb-2 text-note text-red">{work.why}</p>
				<ul className="m-0 list-none border-t border-line p-0 pt-1">
					<OnTicketLines on={{ work: work.sessions, prs: work.prs }} stage={stage} showTicket />
				</ul>
			</section>
		);
	}
	return (
		<>
			<section data-project-tickets="" aria-label="Tickets" className="mt-[22px]">
				<SectionHead title="Tickets" count={work.tickets.length} />
				{work.tickets.length === 0 ? <p className="m-0 border-t border-line py-2 text-meta text-muted">No open tickets.</p> : (
					<ul className="m-0 list-none p-0">
						{work.tickets.map((row) => <TicketLine key={row.key} row={row} stage={stage} closed={false} />)}
					</ul>
				)}
				<ClosedTickets closed={work.closed} onAsk={onAskClosed} stage={stage} />
			</section>
			{work.elsewhere.work.length + work.elsewhere.prs.length === 0 ? null : (
				<section data-project-elsewhere="" aria-label="Other tickets" className="mt-[22px]">
					<SectionHead title="Other tickets" count={work.elsewhere.work.length + work.elsewhere.prs.length} />
					<ul className="m-0 list-none border-t border-line p-0 pt-1">
						<OnTicketLines on={work.elsewhere} stage={stage} showTicket />
					</ul>
				</section>
			)}
		</>
	);
}

const ASK_LEAD: typeof PROJECT_LEAD_ACTION = "projectLead";

type Lead = { readonly kind: "standing"; readonly id: string; readonly callsign: string; readonly standing: Standing } | { readonly kind: "opening"; readonly id: string };

type Asking = { readonly kind: "idle" } | { readonly kind: "asking" } | { readonly kind: "failed"; readonly why: string };

function LeadComposer({ projectName, onAsk }: { readonly projectName: string; readonly onAsk: (words: string) => Promise<void> }) {
	const [words, setWords] = useState("");
	const [asking, setAsking] = useState<Asking>({ kind: "idle" });
	const busy = asking.kind === "asking";
	const send = async () => {
		const said = words.trim();
		if (said === "" || busy) return;
		setAsking({ kind: "asking" });
		try {
			await onAsk(said);
			setWords("");
			setAsking({ kind: "idle" });
		} catch (error) {
			setAsking({ kind: "failed", why: messageOf(error) });
		}
	};
	return (
		<div className="flex flex-col gap-[6px]">
			<div className="border-t border-line" aria-busy={busy || undefined}>
				<textarea
					className="block w-full resize-none border-0 bg-transparent px-[14px] pb-1 pt-3 font-sans text-pane-title font-normal text-ink outline-none placeholder:text-faint"
					rows={Math.min(6, Math.max(1, words.split("\n").length))}
					value={words}
					placeholder={`Ask the lead about ${projectName}`}
					onInput={(event) => setWords((event.target as HTMLTextAreaElement).value)}
					onKeyDown={(event) => {
						if (event.key === "Enter" && !event.shiftKey) {
							event.preventDefault();
							void send();
						}
					}}
				/>
				<div className="flex items-center gap-1 px-2 pb-2 pt-1">
					<span className="flex-1" />
					<Press kind="primary" size="comfortable" icon="send" busy={busy} disabled={words.trim() === ""} onClick={() => void send()}>
						Ask
					</Press>
				</div>
			</div>
			{asking.kind === "failed" ? <div role="alert" className="text-note text-red">{asking.why}</div> : null}
		</div>
	);
}

function LeadSection({ projectName, lead, onAsk, Conversation }: { readonly projectName: string; readonly lead: Lead | null; readonly onAsk: (words: string) => Promise<void>; readonly Conversation: DeskProps["Conversation"] }) {
	return (
		<section data-project-lead={lead === null ? "none" : "standing"} aria-label="Project lead" className="mt-[22px] flex min-h-0 flex-1 flex-col">
			<div className="flex min-w-0 items-baseline gap-3 pb-2">
				<h2 className="m-0 inline-flex items-center gap-2 text-row-title font-semibold text-ink">
					<Icon name="sparkles" size={14} />
					Project lead
				</h2>
				{lead?.kind !== "standing" ? null : (
					<>
						<span data-standing={lead.standing.dot}><StateWord state={lead.standing.dot}>{lead.standing.word}</StateWord></span>
						<span className="font-mono text-fact text-faint">{lead.callsign}</span>
					</>
				)}
			</div>
			{lead === null ? (
				<LeadComposer projectName={projectName} onAsk={onAsk} />
			) : (
				<div className="flex min-h-[480px] flex-1 flex-col border-t border-line">
					<Conversation key={lead.id} sessionId={lead.id} />
				</div>
			)}
		</section>
	);
}

function PartyChip({ party, onOpen }: { readonly party: ThreadParty; readonly onOpen: (() => void) | null }) {
	return (
		<button
			type="button"
			data-session-chip={party.id}
			title={party.callsign}
			disabled={onOpen === null}
			onClick={onOpen ?? undefined}
			className="inline-flex min-w-0 cursor-pointer items-center gap-[4px] rounded-chip border-0 bg-accent-wash py-px pl-[5px] pr-[7px] text-meta leading-[1.4] text-accent-text hover:underline disabled:cursor-default disabled:no-underline"
		>
			<Icon name="users" size={11} />
			<span className="min-w-0 truncate">{party.callsign}</span>
		</button>
	);
}

function ThreadLine({ row, now, open, onToggle, stage }: { readonly row: ThreadRow; readonly now: number; readonly open: boolean; readonly onToggle: () => void; readonly stage: Stage }) {
	const openSession = stage.openSession;
	const party = (
		<span className="inline-flex min-w-0 items-center gap-1">
			<PartyChip party={row.from} onOpen={openSession === undefined ? null : () => openSession(row.from.id, "beside")} />
			<span className="flex-none text-faint">→</span>
			<PartyChip party={row.to} onOpen={openSession === undefined ? null : () => openSession(row.place.session, "beside", { atMail: row.place.revision })} />
		</span>
	);
	return (
		<li data-message={row.id} data-place-session={row.place.session} data-place-revision={row.place.revision} className="min-w-0">
			<FoldedTurn icon={row.delivery === "steer" ? "send" : "inbox"} verb={row.delivery === "steer" ? "Steer" : "Queued"} party={party} gist={row.gist} word={<time dateTime={row.at}>{ageOf(row.at, now)}</time>} open={open} onToggle={onToggle}>
				<MarkdownPreview text={row.body} padded={false} className="min-w-0 [overflow-wrap:anywhere]" />
			</FoldedTurn>
		</li>
	);
}

function ThreadSection({ rows, older, olderStanding, onOlder, stage }: { readonly rows: readonly ThreadRow[]; readonly older: string | null; readonly olderStanding: Older; readonly onOlder: () => void; readonly stage: Stage }) {
	const now = useNow();
	const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
	const toggle = (id: string) => setOpened((held) => {
		const next = new Set(held);
		if (!next.delete(id)) next.add(id);
		return next;
	});
	return (
		<section data-project-thread="" aria-label="Thread" className="mt-[22px] min-w-0">
			<SectionHead title="Thread" count={rows.length} />
			<div className="border-t border-line pt-2">
				{older === null ? null : (
					<div className="flex flex-wrap items-center gap-2 pb-1">
						<Press kind="quiet" size="sm" icon="clock" busy={olderStanding.kind === "reading"} onClick={onOlder}>Older messages</Press>
						{olderStanding.kind === "failed" ? <span role="alert" className="text-note text-red">{olderStanding.why}</span> : null}
					</div>
				)}
				{rows.length === 0 ? <p className="m-0 text-meta text-muted">No messages yet.</p> : (
					<ol className="m-0 list-none p-0">
						{rows.map((row) => <ThreadLine key={row.id} row={row} now={now} open={opened.has(row.id)} onToggle={() => toggle(row.id)} stage={stage} />)}
					</ol>
				)}
			</div>
		</section>
	);
}

const leadOf = (standing: ReturnType<typeof useStationView>["sessions"], peers: readonly DeskPeer[], project: string, opened: string | null): Lead | null => {
	const session = projectLeadOf(standing, project);
	if (session !== null) return { kind: "standing", id: session.id, callsign: session.callsign, standing: conversationStanding(session) };
	const elsewhere = projectLeadAmongPeers(peers, project);
	if (elsewhere !== null) return { kind: "standing", id: elsewhere.id, callsign: elsewhere.callsign, standing: peerStanding(elsewhere) };
	return opened === null ? null : { kind: "opening", id: opened };
};

export function ProjectDesk({ project, draw, dispatch, stage, Conversation }: { readonly project: string; readonly draw: BacklogDrawLike | null; readonly dispatch: DeskProps["dispatch"]; readonly stage: Stage; readonly Conversation: DeskProps["Conversation"] }) {
	const screen = useScreen();
	const now = useNow();
	const station = useStationView();
	const [opened, setOpened] = useState<string | null>(null);
	const timers = useTimers();
	const [read, setRead] = useState<DeskRead | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [thread, setThread] = useState<HeldThread | null>(null);
	const threadRef = useRef<HeldThread | null>(null);
	const hold = useCallback((next: HeldThread) => {
		threadRef.current = next;
		setThread(next);
	}, []);
	const [olderStanding, setOlderStanding] = useState<Older>({ kind: "idle" });
	const [closed, setClosed] = useState<ClosedRead>({ kind: "unasked" });
	const dispatchRef = useRef(dispatch);
	dispatchRef.current = dispatch;
	const readBefore = useCallback(async (before: string) => (await dispatchRef.current(PROJECT_THREAD_ACTION, { project, before })) as ThreadPage, [project]);
	const readNow = useCallback(async (tickets: TicketRead) => {
		try {
			const answer = (await dispatchRef.current(PROJECT_DESK_ACTION, { project, tickets })) as DeskRead;
			if (answer.kind === "known") hold(await caughtUp(threadRef.current, answer.thread, readBefore, READ_BACK_PAGES));
			setRead(answer);
			setFailure(null);
		} catch (error) {
			setFailure(messageOf(error));
		}
	}, [project, hold, readBefore]);
	useEffect(() => {
		let live = true;
		let handle: unknown = null;
		const again = () => {
			void readNow("cached").finally(() => {
				if (live) handle = timers.setTimeout(again, READ_AGAIN_MS);
			});
		};
		again();
		return () => {
			live = false;
			timers.clearTimeout(handle);
		};
	}, [readNow, timers]);
	const onPage = useMemo(() => new Set((draw?.rows ?? []).map((row) => row.id)), [draw]);
	const rows = useMemo(() => threadOf(thread?.messages ?? []), [thread]);
	const older = thread?.older ?? null;
	const readOlder = async () => {
		if (older === null) return;
		setOlderStanding({ kind: "reading" });
		try {
			const page = await readBefore(older);
			const held = threadRef.current;
			if (held !== null) hold(withOlder(held, page));
			setOlderStanding({ kind: "idle" });
		} catch (error) {
			setOlderStanding({ kind: "failed", why: messageOf(error) });
		}
	};
	const askClosed = () => {
		if (closed.kind !== "unasked" && closed.kind !== "unread") return;
		setClosed({ kind: "asking" });
		dispatchRef.current(PROJECT_CLOSED_ACTION, { project, tickets: "cached" }).then(
			(answer) => setClosed(answer as TicketsRead),
			(error: unknown) => setClosed({ kind: "unread", why: messageOf(error) }),
		);
	};
	const askLead = async (words: string) => {
		const sessionId = sessionIdOf(await dispatchRef.current(ASK_LEAD, { project, words }));
		if (sessionId !== null) setOpened(sessionId);
	};
	const retry = <Banner tone="lost" onRetry={() => void readNow("fresh")}>{failure}</Banner>;
	if (read === null && failure === null) return <div className="flex flex-1 items-center justify-center py-10"><Loader label="Reading the project" /></div>;
	if (read === null) return retry;
	const desk = projectDeskOf(read, closed, onPage);
	if (desk.kind === "unknown") {
		return (
			<EmptyState icon="list" verb={<Press kind="quiet" size="sm" icon="back" onClick={() => stage.close()}>Back to the board</Press>}>
				Backlog knows no open project {desk.project}
			</EmptyState>
		);
	}
	const facts = [
		...(desk.work.kind === "byTicket" ? [{ label: "Open tickets", value: String(desk.work.tickets.length) }] : []),
		{ label: "Sessions", value: String(desk.live) },
		{ label: "Messages", value: older === null ? String(rows.length) : `${rows.length}+` },
		...(desk.prsReadAt === null ? [] : [{ label: "Pull requests read", value: `${ageOf(desk.prsReadAt, now)} ago` }]),
	];
	return (
		<div data-project-desk={desk.project.id} className="flex min-h-0 flex-1 flex-col">
			<div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3 phone:pl-4">
				<span className="flex min-w-0 items-center gap-2 text-note text-muted">
					<span className="font-semibold text-ink">Backlog</span>
					<span className="text-faint">›</span>
					<span className="truncate">{desk.project.name}</span>
				</span>
				<span className="flex-1" />
				<IconButton name="search" label={`Filter Backlog by ${desk.project.name}`} size={14} onClick={() => stage.open(projectFilterKey(desk.project))} />
				<IconButton name="refresh" label="Read again" size={14} onClick={() => void readNow("fresh")} />
				<IconButton name="x" label="Close" size={16} onClick={() => stage.close()} />
			</div>
			{failure === null ? null : retry}
			<div className="min-h-0 flex-1 overflow-y-auto">
				<div className={cx("mx-auto flex min-h-full w-[800px] max-w-full flex-col px-5 pb-8 pt-[26px]", screen.kind === "phone" && "px-4 pt-4")}>
					<h1 className="m-0 text-[21px] font-semibold leading-[1.3] text-ink">{desk.project.name}</h1>
					<dl data-facts="" className="m-0 mt-[6px] flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-note text-muted">
						{facts.map((fact) => (
							<div key={fact.label} className="inline-flex items-center gap-[6px]"><dt className="text-faint">{fact.label}</dt><dd className="m-0">{fact.value}</dd></div>
						))}
					</dl>
					<WorkSection work={desk.work} onAskClosed={askClosed} stage={stage} />
					<ThreadSection rows={rows} older={older} olderStanding={olderStanding} onOlder={() => void readOlder()} stage={stage} />
					<LeadSection projectName={desk.project.name} lead={leadOf(station.sessions, read.kind === "known" ? read.peers : [], desk.project.id, opened)} onAsk={askLead} Conversation={Conversation} />
				</div>
			</div>
		</div>
	);
}
