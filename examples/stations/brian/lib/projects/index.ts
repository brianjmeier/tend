import type { SessionPeerRef, SessionRef } from "tend";

import { ticketFinder } from "../conversation-naming";
import { groupBy } from "../group-by";
import type { Items } from "../item-shapes";
import { isLeadRef, PROJECT_LEAD_KIND } from "../lead-ref";

export type Project = { readonly id: string; readonly name: string };
export type TicketKey = string;

/** What the index says of a ticket's project: the project Linear names,
 *  Linear's word that it is in none, or nothing, for a ticket it does not list. */
export type TicketProject = { readonly kind: "project"; readonly project: Project } | { readonly kind: "none" } | { readonly kind: "unknown" };

const UNKNOWN: TicketProject = { kind: "unknown" };
const NONE: TicketProject = { kind: "none" };
const inProject = (project: Project): TicketProject => ({ kind: "project", project });

export type ProjectIndex = {
	readonly prefixes: readonly string[];
	readonly projects: readonly Project[];
	readonly projectOf: (key: TicketKey) => TicketProject;
	readonly projectWithId: (id: string) => Project | null;
};

export const NO_PROJECTS: ProjectIndex = { prefixes: [], projects: [], projectOf: () => UNKNOWN, projectWithId: () => null };

/** A ticket's project, when the index names one. */
export const projectIn = (index: ProjectIndex, key: TicketKey): Project | null => {
	const found = index.projectOf(key);
	return found.kind === "project" ? found.project : null;
};

const PREFIX_OF_KEY = /^([A-Za-z][A-Za-z0-9]*)-\d+$/;

const projectsKeyed = (keyed: ReadonlyMap<TicketKey, TicketProject>): Project[] =>
	[...keyed.values()].flatMap((found) => (found.kind === "project" ? [found.project] : []));

const indexOf = (prefixes: readonly string[], projects: readonly Project[], keyed: ReadonlyMap<TicketKey, TicketProject>): ProjectIndex => {
	if (prefixes.length === 0 && projects.length === 0 && keyed.size === 0) return NO_PROJECTS;
	const byId = new Map([...projectsKeyed(keyed), ...projects].map((project) => [project.id, project]));
	return {
		prefixes,
		projects,
		projectOf: (key) => keyed.get(key.toUpperCase()) ?? UNKNOWN,
		projectWithId: (id) => byId.get(id) ?? null,
	};
};

const indexedProject = (byId: ReadonlyMap<string, Project>, project: string | null): TicketProject[] => {
	if (project === null) return [NONE];
	const known = byId.get(project);
	return known === undefined ? [] : [inProject(known)];
};

const prefixesOf = (keys: readonly string[]): string[] => [...new Set(keys.flatMap((key) => {
	const match = key.match(PREFIX_OF_KEY);
	return match === null ? [] : [match[1]!.toUpperCase()];
}))];

/** The published index when Backlog sends one; else the filtered project
 *  items, which resolve only the tickets the current filter lists. */
export const projectIndexOf = (items: Items): ProjectIndex => {
	if (items.index !== undefined) {
		const projects = items.index.projects.map(({ id, name }) => ({ id, name }));
		const byId = new Map(projects.map((project) => [project.id, project]));
		const keyed = new Map(items.index.tickets.flatMap(({ key, project }) => indexedProject(byId, project).map((found) => [key.toUpperCase(), found] as const)));
		return indexOf(items.index.prefixes.map((prefix) => prefix.toUpperCase()), projects, keyed);
	}
	const grouped = items.items.flatMap((item) => (item.kind === "project" ? [{ project: { id: item.id, name: item.title }, tickets: item.tickets }] : []));
	const keyed = new Map(grouped.flatMap(({ project, tickets }) => tickets.map((ticket) => [ticket.key.toUpperCase(), inProject(project)] as const)));
	const keys = items.items.flatMap((item) => [item.key, ...(item.kind === "project" ? item.tickets.map((ticket) => ticket.key) : [])]);
	return indexOf(prefixesOf(keys), grouped.map(({ project }) => project), keyed);
};

/** An index over a source that names each ticket's project itself. */
export const projectIndexOfTickets = (projects: readonly Project[], tickets: readonly (readonly [TicketKey, Project])[]): ProjectIndex =>
	indexOf([], projects, new Map(tickets.map(([key, project]) => [key.toUpperCase(), inProject(project)])));

/** A pull request's ticket by the builder that opened it, as Backlog last
 *  published: the ticket items in `repository` that name the PR's number. */
export const builtTicketsOf = (items: Items, repository: string): ((number: number) => TicketKey | null) => {
	const named = items.items.flatMap((item) =>
		item.kind === "ticket" && repository !== "" && item.repository === repository ? (item.prs ?? []).map((number) => [number, item.key.toUpperCase()] as const) : [],
	);
	const built = new Map(named.reverse());
	return (number) => built.get(number) ?? null;
};

/** The first ticket key across the texts, upper-cased, among the index's
 *  prefixes only: no prefixes, no match. */
export const ticketKeyOf = (prefixes: readonly string[], ...texts: readonly (string | null | undefined)[]): TicketKey | null => {
	if (prefixes.every((prefix) => prefix.trim().length === 0)) return null;
	const finder = ticketFinder(prefixes);
	const keyIn = (text: string | null | undefined): TicketKey | undefined =>
		text === null || text === undefined ? undefined : finder.inBranch(text) ?? finder.inText(text);
	for (const text of texts) {
		const key = keyIn(text);
		if (key !== undefined) return key;
	}
	return null;
};

export const PROJECT_REF_KIND = "project";

export type ProjectRef = {
	readonly kind: typeof PROJECT_REF_KIND;
	readonly id: string;
	readonly target: ProjectDeskTarget;
};

const PROJECT_DESK = "project:";

/** Backlog's desk for one project. */
export const projectDeskOf = (project: Pick<Project, "id">): string => `${PROJECT_DESK}${project.id}`;

export type ProjectDeskTarget = { readonly station: string; readonly desk: string };

/** Backlog's desk for `project` on the Backlog station `backlog`. */
export const projectDeskTarget = (project: Pick<Project, "id">, backlog: string): ProjectDeskTarget => ({ station: backlog, desk: projectDeskOf(project) });

/** The project a project desk names; null for any other desk. */
export const projectOfDesk = (desk: string): string | null =>
	desk.startsWith(PROJECT_DESK) && desk.length > PROJECT_DESK.length ? desk.slice(PROJECT_DESK.length) : null;

/** The ref a session on `ticket` wears for its project, opening the project's
 *  desk on the Backlog station `backlog`. */
export const projectRefOf = (index: ProjectIndex, ticket: TicketKey | null, backlog: string): ProjectRef | null =>
	ticketProjectRef(ticket === null ? null : projectIn(index, ticket), backlog);

/** The ref a session on a ticket wears when the ticket names its own
 *  project, as Backlog's source does. */
export const ticketProjectRef = (project: Project | null, backlog: string): ProjectRef | null =>
	project === null ? null : { kind: PROJECT_REF_KIND, id: project.id, target: projectDeskTarget(project, backlog) };

const isProjectRef = (ref: SessionPeerRef): boolean => ref.kind === PROJECT_REF_KIND;

/** The project ref a session wears, as it wears it. */
export const projectOfSession = <R extends SessionPeerRef>(refs: readonly R[]): R | null =>
	refs.find(isProjectRef) ?? null;

export type ProjectLeadRef = {
	readonly kind: typeof PROJECT_LEAD_KIND;
	readonly id: string;
	readonly target: ProjectDeskTarget;
};

/** The refs a project's lead wears: the project ref every member wears,
 *  and the role that names it the project's lead, which keeps every stamp
 *  off it. Both open the project's desk on the Backlog station `backlog`. */
export const projectLeadRefsOf = (project: Pick<Project, "id">, backlog: string): [ProjectRef, ProjectLeadRef] => {
	const target = projectDeskTarget(project, backlog);
	return [{ kind: PROJECT_REF_KIND, id: project.id, target }, { kind: PROJECT_LEAD_KIND, id: project.id, target }];
};

/** The project a session leads; null for a session leading none. */
export const projectLedBy = (refs: readonly SessionPeerRef[]): string | null => refs.find((ref) => ref.kind === PROJECT_LEAD_KIND)?.id ?? null;

/** The session among `sessions` leading the project `project`. */
export const projectLeadOf = <S extends { readonly refs?: readonly SessionPeerRef[] }>(sessions: readonly S[], project: string): S | null =>
	sessions.find((session) => projectLedBy(session.refs ?? []) === project) ?? null;

/** The unarchived session among a project's peers leading it, wherever it
 *  stands. */
export const projectLeadAmongPeers = <P extends { readonly archived: boolean; readonly refs: readonly SessionPeerRef[] }>(peers: readonly P[], project: string): P | null =>
	projectLeadOf(peers.filter((peer) => !peer.archived), project);

export const TICKET_REF_KIND = "ticket";

/** `refs` wearing `project` once, after what they carry. A station lead's
 *  refs never wear one. */
export const wearingProject = <R extends SessionPeerRef>(refs: readonly R[], project: R | null): R[] =>
	project === null || refs.some(isLeadRef) || refs.some((ref) => ref.kind === project.kind && ref.id === project.id) ? [...refs] : [...refs, project];

/** A ref pointing at the Backlog station `backlog`, at the desk its id
 *  names, unless it already points somewhere. */
const withTarget = <R extends SessionRef>(ref: R, backlog: string): R => ({ ...ref, target: ref.target ?? { station: backlog, desk: ref.id } });

/** The ref a session on `ticket` wears, opening the ticket's desk on the
 *  Backlog station `backlog`: the shape Backlog's own builders wear. */
export const ticketRefOf = (ticket: TicketKey, backlog: string): SessionRef => withTarget({ kind: TICKET_REF_KIND, id: ticket }, backlog);

export type LinkedTicket = { readonly id: TicketKey; readonly url: string | null; readonly project: Project | null };

/** The refs a session started on `ticket` wears: the ticket's ref with its
 *  link, opening its desk on the Backlog station `backlog`, then its project's. */
export const refsOnTicket = (ticket: LinkedTicket, backlog: string): SessionRef[] =>
	wearingProject<SessionRef>([{ ...ticketRefOf(ticket.id, backlog), ...(ticket.url === null ? {} : { url: ticket.url }) }], ticketProjectRef(ticket.project, backlog));

/** The ticket a session's ticket ref names. */
export const ticketOfRefs = (refs: readonly SessionPeerRef[]): TicketKey | null => refs.find((ref) => ref.kind === TICKET_REF_KIND)?.id ?? null;

/** `refs` wearing `ticket`'s ref pointing at Backlog: the ref it carries
 *  for that ticket gains a target it lacks, and one carrying no ticket ref
 *  gains one. A ref for another ticket is left as it is. */
const wearingTicket = (refs: readonly SessionRef[], ticket: TicketKey, backlog: string): SessionRef[] => {
	const carried = ticketOfRefs(refs);
	if (carried === null) return [...refs, ticketRefOf(ticket, backlog)];
	return refs.map((ref) => (ref.kind === TICKET_REF_KIND && ref.id === ticket ? withTarget(ref, backlog) : ref));
};

/** `refs` following what the index says of their ticket's project: that
 *  project in place of any other, no project once Linear says it is in
 *  none, and as they are when the index does not know. A lead's refs are
 *  kept as they are. */
const followingProject = (refs: readonly SessionRef[], found: TicketProject, backlog: string): SessionRef[] => {
	if (refs.some(isLeadRef) || found.kind === "unknown") return [...refs];
	if (found.kind === "none") return refs.filter((ref) => !isProjectRef(ref));
	return wearingProject(refs.filter((ref) => !isProjectRef(ref) || ref.id === found.project.id), ticketProjectRef(found.project, backlog));
};

/** `refs` of a sub-Worker on no ticket: its parent's project in place of
 *  any it wears, none when its parent wears none. A lead's are kept. */
export const wornUnderParent = <R extends SessionPeerRef>(refs: readonly R[], project: R | null): R[] =>
	refs.some(isLeadRef) ? [...refs] : wearingProject(refs.filter((ref) => !isProjectRef(ref) || ref.id === project?.id), project);

/** `refs` of a session on `ticket`: its ticket ref pointing at Backlog and
 *  the project the index names for the ticket now, in place of one it left. */
export const wornOnTicket = (refs: readonly SessionRef[], ticket: TicketKey, index: ProjectIndex, backlog: string): SessionRef[] =>
	followingProject(wearingTicket(refs, ticket, backlog), index.projectOf(ticket), backlog);

export type OnTickets<S> = { readonly byTicket: ReadonlyMap<TicketKey, readonly S[]>; readonly elsewhere: readonly S[] };

/** Rows filed under the listed ticket `ticketOf` names, in the tickets'
 *  order; a row on no listed ticket stands elsewhere. */
export const filedOnTickets = <S>(rows: readonly S[], keys: readonly TicketKey[], ticketOf: (row: S) => TicketKey | null): OnTickets<S> => {
	const listed = new Set(keys.map((key) => key.toUpperCase()));
	const keyOf = (row: S): TicketKey | null => ticketOf(row)?.toUpperCase() ?? null;
	const isListed = (row: S): boolean => listed.has(keyOf(row) ?? "");
	const filed = groupBy(rows.filter(isListed), keyOf);
	return {
		byTicket: new Map(keys.map((key) => [key, filed.get(key.toUpperCase()) ?? []])),
		elsewhere: rows.filter((row) => !isListed(row)),
	};
};

/** Sessions filed under the listed ticket their ticket ref names. */
export const onTickets = <S extends { readonly refs: readonly SessionPeerRef[] }>(sessions: readonly S[], keys: readonly TicketKey[]): OnTickets<S> =>
	filedOnTickets(sessions, keys, (session) => ticketOfRefs(session.refs));

export const PR_REF_KIND = "pr";

const PR_ID = /^#(\d+)$/;

/** The pull requests a session's `pr` refs name, by number. */
export const prsWorn = (refs: readonly SessionPeerRef[]): number[] =>
	[...new Set(refs.flatMap((ref) => {
		const match = ref.kind === PR_REF_KIND ? PR_ID.exec(ref.id) : null;
		return match === null ? [] : [Number(match[1])];
	}))];

export type ProjectFacts = { readonly refs: readonly SessionPeerRef[]; readonly ticket: TicketKey | null };

const projectWorn = (index: ProjectIndex, refs: readonly SessionPeerRef[]): Project | null =>
	refs.filter(isProjectRef).map((ref) => index.projectWithId(ref.id)).find((project) => project !== null) ?? null;

/** A row's project: the first project ref its session wears that the index
 *  can name, else its ticket's. */
export const projectFiled = (index: ProjectIndex, { refs, ticket }: ProjectFacts): Project | null =>
	projectWorn(index, refs) ?? (ticket === null ? null : projectIn(index, ticket));

/** The projects some row files under, in `order`: what a draw carries. */
export const projectsNamed = (order: readonly Project[], filed: readonly { readonly project: Project | null }[]): Project[] => {
	const named = new Set(filed.flatMap(({ project }) => (project === null ? [] : [project.id])));
	return order.filter((project) => named.has(project.id));
};

export type ProjectCell<R> = { readonly rows: readonly R[] } & (
	| { readonly headed: true; readonly project: Project }
	| { readonly headed: false; readonly project: Project | null }
);

const NO_PROJECT = Symbol("no project");

/** The key a cell stands under among a tier's cells: its project's id, or,
 *  for a cell on no project (the rows leading the page, the rows filed under
 *  none), its place. */
export const projectCellKey = (cell: { readonly project: Project | null }, place: number): string =>
	cell.project === null ? `none:${place}` : cell.project.id;

/** One cell per project in `order`, a project `order` does not list after
 *  them, the rows without one last; a cell is headed only at two rows. */
export const projectCellsOf = <R>(rows: readonly R[], projectOf: (row: R) => Project | null, order: readonly Project[]): ProjectCell<R>[] => {
	const placeOf = new Map(order.map((project, place) => [project.id, place]));
	const cellOrder = (project: Project | null): number =>
		project === null ? Number.POSITIVE_INFINITY : placeOf.get(project.id) ?? order.length;
	return [...groupBy(rows, (row) => projectOf(row)?.id ?? NO_PROJECT).values()]
		.map((members): ProjectCell<R> => {
			const project = projectOf(members[0]!);
			return project !== null && members.length >= 2 ? { project, rows: members, headed: true } : { project, rows: members, headed: false };
		})
		.sort((a, b) => cellOrder(a.project) - cellOrder(b.project));
};
