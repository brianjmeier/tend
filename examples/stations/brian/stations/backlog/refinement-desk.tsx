import { Chip, type DeskProps, EmptyState, Icon, IconButton, Plate } from "tend/kit";

import type { RefinementProject, RefinementTicket } from "./lib/refinement-items";
import type { BacklogDrawLike, DrawnRow } from "./presentation";
import { byProjectOf, PROPOSAL_WORD, SPEC_WORD, specStateOfRow, summaryFacts } from "./refinement-view";

/* The REFINEMENT desk (DAY-03): the backlog read by project, not by sprint. With a prep standing, one plate per project Brian put in it — its summary as the plate's facts, the glyph to its agent beside —, each ticket with its spec state, blockers, the questions still open and the proposal waiting for Post; the presenting agent's glyph opens its board. With none, the listed tickets by project. */

const clock = (at: number): string => new Date(at).toLocaleString([], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const SPEC_TONE = { none: "neutral", speccing: "amber", specced: "green" } as const;

function TicketLine({ ticket, open }: { readonly ticket: RefinementTicket; readonly open: (key: string) => void }) {
	return (
		<div data-refinement-ticket={ticket.key} className="grid grid-cols-[88px_minmax(0,1fr)_auto] items-start gap-3 border-b border-line px-[10px] py-2">
			<span className="font-mono text-fact text-muted">{ticket.key}</span>
			<span className="flex min-w-0 flex-col gap-1">
				<span className="truncate text-row-title text-ink">{ticket.title}</span>
				{ticket.assignee === "" ? null : <span data-assignee="" className="inline-flex items-center gap-1 text-meta text-muted"><Icon name="users" size={11} />{ticket.assignee}</span>}
				{ticket.blockedBy.length === 0 ? null : <span data-blocked="" className="text-meta text-amber">Blocked by {ticket.blockedBy.join(", ")}</span>}
				{ticket.questions.map((question) => <span key={question} data-question="" className="text-meta text-muted">? {question}</span>)}
			</span>
			<span className="inline-flex items-center gap-2">
				<Chip mono={false} tone={SPEC_TONE[ticket.spec]}>{SPEC_WORD[ticket.spec]}</Chip>
				{ticket.proposals.map((proposal, index) => <Chip key={`${proposal}:${index}`} mono={false} tone="amber" data-proposal={proposal}>{PROPOSAL_WORD[proposal]}</Chip>)}
				<IconButton name="arrow_ur" label={`Open ${ticket.key}`} size={14} tone="faint" onClick={() => open(ticket.key)} />
			</span>
		</div>
	);
}

function ProjectPlate({ project, stage }: { readonly project: RefinementProject; readonly stage: DeskProps["stage"] }) {
	const agent = project.agent;
	return (
		<section data-refinement-project={project.name} className="mt-2">
			<Plate
				label={project.name}
				count={project.tickets.length}
				facts={summaryFacts(project.summary)}
				{...(agent === null ? {} : { verbs: <IconButton name="brain" label={`Talk to the ${project.name} agent`} size={14} disabled={!agent.isAlive} onClick={() => stage.openSession?.(agent.sessionId, "beside")} /> })}
			/>
			{project.tickets.map((ticket) => <TicketLine key={ticket.key} ticket={ticket} open={(key) => stage.open(key)} />)}
		</section>
	);
}

function RowLine({ row, open }: { readonly row: DrawnRow; readonly open: (key: string) => void }) {
	const spec = specStateOfRow(row);
	return <TicketLine ticket={{ key: row.id, title: row.title, spec, blockedBy: [...row.blockedBy], questions: [], assignee: row.isMine ? "You" : "", proposals: [] }} open={open} />;
}

export function RefinementDesk({ draw, stage }: Pick<DeskProps<BacklogDrawLike>, "draw" | "stage">) {
	const refinement = draw === null ? undefined : draw.refinement;
	if (refinement === undefined || refinement.meeting === null) {
		const projects = byProjectOf(draw?.rows ?? []);
		return (
			<div data-refinement-desk="" className="flex min-h-0 flex-1 flex-col overflow-auto px-2 pb-4">
				<p className="m-0 px-[10px] pt-3 text-meta text-muted">By project · no refinement prep stands. Day reminds you before the meeting, and you choose its projects there.</p>
				{projects.length === 0 ? <EmptyState icon="map">No tickets under this filter</EmptyState> : null}
				{projects.map((group) => (
					<section key={group.project} data-refinement-project={group.project} className="mt-2">
						<Plate label={group.project} count={group.rows.length} />
						{group.rows.map((row) => <RowLine key={row.id} row={row} open={(key) => stage.open(key)} />)}
					</section>
				))}
			</div>
		);
	}
	const { meeting, presenter } = refinement;
	return (
		<div data-refinement-desk="" className="flex min-h-0 flex-1 flex-col overflow-auto px-2 pb-4">
			<div className="flex items-center gap-2 px-[10px] pt-3">
				<span className="min-w-0 flex-1 text-pane-title font-medium text-ink">{meeting.title} · {clock(meeting.start)}</span>
				{refinement.isFollowedUp ? <Chip mono={false} tone="accent">Read after the meeting</Chip> : null}
				{presenter === null ? null : <IconButton name="shapes" label="Open the presenting agent's board" size={14} disabled={!presenter.isAlive} onClick={() => stage.openSession?.(presenter.sessionId, "beside")} />}
			</div>
			{refinement.projects.map((project) => <ProjectPlate key={project.name} project={project} stage={stage} />)}
		</div>
	);
}
