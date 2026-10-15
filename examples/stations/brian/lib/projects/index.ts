import type { SessionPeerRef, SessionRef } from "tend";

import { ticketFinder } from "../conversation-naming";
import { quietly } from "../errors";
import { groupBy } from "../group-by";
import type { Items } from "../item-shapes";
import { isLeadRef } from "../lead-ref";
import { renameSession, type IdentityChange, type Renaming } from "../session-identity";

export type Project = { readonly id: string; readonly name: string };
export type TicketKey = string;

export type ProjectIndex = {
	readonly prefixes: readonly string[];
	readonly projects: readonly Project[];
	readonly projectOf: (key: TicketKey) => Project | null;
	readonly projectWithId: (id: string) => Project | null;
};

export const NO_PROJECTS: ProjectIndex = { prefixes: [], projects: [], projectOf: () => null, projectWithId: () => null };

const PREFIX_OF_KEY = /^([A-Za-z][A-Za-z0-9]*)-\d+$/;

const indexOf = (prefixes: readonly string[], projects: readonly Project[], keyed: ReadonlyMap<TicketKey, Project>): ProjectIndex => {
	if (prefixes.length === 0 && projects.length === 0 && keyed.size === 0) return NO_PROJECTS;
	const byId = new Map([...keyed.values(), ...projects].map((project) => [project.id, project]));
	return {
		prefixes,
		projects,
		projectOf: (key) => keyed.get(key.toUpperCase()) ?? null,
		projectWithId: (id) => byId.get(id) ?? null,
	};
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
		const keyed = new Map(items.index.tickets.flatMap(({ key, project }) => {
			const known = byId.get(project);
			return known === undefined ? [] : [[key.toUpperCase(), known] as const];
		}));
		return indexOf(items.index.prefixes.map((prefix) => prefix.toUpperCase()), projects, keyed);
	}
	const grouped = items.items.flatMap((item) => (item.kind === "project" ? [{ project: { id: item.id, name: item.title }, tickets: item.tickets }] : []));
	const keyed = new Map(grouped.flatMap(({ project, tickets }) => tickets.map((ticket) => [ticket.key.toUpperCase(), project] as const)));
	const keys = items.items.flatMap((item) => [item.key, ...(item.kind === "project" ? item.tickets.map((ticket) => ticket.key) : [])]);
	return indexOf(prefixesOf(keys), grouped.map(({ project }) => project), keyed);
};

/** An index over a source that names each ticket's project itself. */
export const projectIndexOfTickets = (projects: readonly Project[], tickets: readonly (readonly [TicketKey, Project])[]): ProjectIndex =>
	indexOf([], projects, new Map(tickets.map(([key, project]) => [key.toUpperCase(), project])));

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
	readonly target: { readonly station: string; readonly desk: string };
};

/** Backlog's desk for one project. */
export const projectDeskOf = (project: Pick<Project, "id">): string => `project:${project.id}`;

/** The ref a session on `ticket` wears for its project, opening the project's
 *  desk on the Backlog station `backlog`. */
export const projectRefOf = (index: ProjectIndex, ticket: TicketKey | null, backlog: string): ProjectRef | null =>
	ticketProjectRef(ticket === null ? null : index.projectOf(ticket), backlog);

/** The ref a session on a ticket wears when the ticket names its own
 *  project, as Backlog's source does. */
export const ticketProjectRef = (project: Project | null, backlog: string): ProjectRef | null =>
	project === null ? null : { kind: PROJECT_REF_KIND, id: project.id, target: { station: backlog, desk: projectDeskOf(project) } };

const isProjectRef = (ref: SessionPeerRef): boolean => ref.kind === PROJECT_REF_KIND;

/** The project ref a session wears, as it wears it. */
export const projectOfSession = <R extends SessionPeerRef>(refs: readonly R[]): R | null =>
	refs.find(isProjectRef) ?? null;

const TICKET_REF_KIND = "ticket";

/** `refs` wearing `project` once, after what they carry. A station lead's
 *  refs never wear one. */
export const wearingProject = <R extends SessionPeerRef>(refs: readonly R[], project: R | null): R[] =>
	project === null || refs.some(isLeadRef) || refs.some((ref) => ref.kind === project.kind && ref.id === project.id) ? [...refs] : [...refs, project];

/** The ticket a session's ticket ref names. */
export const ticketOfRefs = (refs: readonly SessionPeerRef[]): TicketKey | null => refs.find((ref) => ref.kind === TICKET_REF_KIND)?.id ?? null;

type Worn = { readonly id: string; readonly refs?: readonly SessionRef[] };

const projectsToWear = <S extends Worn>(sessions: readonly S[], index: ProjectIndex, backlog: string, otherTicketOf: (session: S) => TicketKey | null): { session: S; project: ProjectRef }[] =>
	sessions.flatMap((session) => {
		const worn = session.refs ?? [];
		const ticket = projectOfSession(worn) === null ? ticketOfRefs(worn) ?? otherTicketOf(session) : null;
		const project = projectRefOf(index, ticket, backlog);
		return project === null || wearingProject<SessionRef>(worn, project).length === worn.length ? [] : [{ session, project }];
	});

const wearingProjectOnce =
	(project: ProjectRef): IdentityChange =>
	(identity) => (projectOfSession(identity.refs) === null ? { ...identity, refs: wearingProject<SessionRef>(identity.refs, project) } : identity);

/** Each session that wears no project yet is renamed to wear the one its
 *  ticket ref's ticket, else `otherTicketOf`'s, belongs to, every ref kept,
 *  over whatever another rename landed meanwhile; a refused rename waits
 *  for the next pass. */
export const stampProjects = async <S extends Worn>(sessions: Renaming, onBoard: readonly S[], index: ProjectIndex, backlog: string, otherTicketOf: (session: S) => TicketKey | null): Promise<void> => {
	for (const { session, project } of projectsToWear(onBoard, index, backlog, otherTicketOf)) await quietly(renameSession(sessions, session.id, wearingProjectOnce(project)));
};

export const NO_OTHER_TICKET = (): null => null;

/** Stamps a session as it arrives: by its ticket ref alone. */
export const stampArrival = (sessions: Renaming, session: Worn, indexOf: () => Promise<ProjectIndex>, backlog: string): Promise<unknown> =>
	quietly(indexOf().then((index) => stampProjects(sessions, [session], index, backlog, NO_OTHER_TICKET)));

export type ProjectFacts = { readonly refs: readonly SessionPeerRef[]; readonly ticket: TicketKey | null };

const projectWorn = (index: ProjectIndex, refs: readonly SessionPeerRef[]): Project | null =>
	refs.filter(isProjectRef).map((ref) => index.projectWithId(ref.id)).find((project) => project !== null) ?? null;

/** A row's project: the first project ref its session wears that the index
 *  can name, else its ticket's. */
export const projectFiled = (index: ProjectIndex, { refs, ticket }: ProjectFacts): Project | null =>
	projectWorn(index, refs) ?? (ticket === null ? null : index.projectOf(ticket));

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
