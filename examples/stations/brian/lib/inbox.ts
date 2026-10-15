import type { LifeState } from "tend/kit";

import { ticketFinder } from "./conversation-naming";
import { groupBy } from "./group-by";
import type { Items } from "./item-shapes";

/* One inbox for every station: what needs Brian first, then what runs, then
   the rest; inside a tier, one cell per Linear project in the index's order,
   the rows without one last. Stations hand over their trees and four
   one-liners; Tend core only ever sees the resolved rows. */

export type Attention = "needs" | "running" | "idle";
export const ATTENTION_ORDER: readonly Attention[] = ["needs", "running", "idle"];
export const ATTENTION_LABEL: Readonly<Record<Attention, string>> = { needs: "Needs you", running: "Running", idle: "Idle" };

export type Project = { readonly id: string; readonly name: string };
export type TicketKey = string;

export type ProjectIndex = {
	readonly prefixes: readonly string[];
	readonly projects: readonly Project[];
	readonly projectOf: (key: TicketKey) => Project | null;
};

export const NO_PROJECTS: ProjectIndex = { prefixes: [], projects: [], projectOf: () => null };

const PREFIX_OF_KEY = /^([A-Za-z][A-Za-z0-9]*)-\d+$/;

const indexOf = (prefixes: readonly string[], projects: readonly Project[], keyed: ReadonlyMap<TicketKey, Project>): ProjectIndex =>
	prefixes.length === 0 && projects.length === 0 ? NO_PROJECTS : { prefixes, projects, projectOf: (key) => keyed.get(key.toUpperCase()) ?? null };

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
	const projects: Project[] = [];
	const keyed = new Map<TicketKey, Project>();
	const keys: string[] = [];
	for (const item of items.items) {
		keys.push(item.key);
		if (item.kind !== "project") continue;
		const project = { id: item.id, name: item.title };
		projects.push(project);
		for (const ticket of item.tickets) {
			keys.push(ticket.key);
			keyed.set(ticket.key.toUpperCase(), project);
		}
	}
	const prefixes = [...new Set(keys.flatMap((key) => {
		const match = key.match(PREFIX_OF_KEY);
		return match === null ? [] : [match[1]!.toUpperCase()];
	}))];
	return indexOf(prefixes, projects, keyed);
};

/** A pull request's ticket by the builder that opened it, as Backlog last
 *  published: the ticket items in `repository` that name the PR's number. */
export const builtTicketsOf = (items: Items, repository: string): ((number: number) => TicketKey | null) => {
	const built = new Map<number, TicketKey>();
	for (const item of items.items) {
		if (item.kind !== "ticket" || repository === "" || item.repository !== repository) continue;
		for (const number of item.prs ?? []) if (!built.has(number)) built.set(number, item.key.toUpperCase());
	}
	return (number) => built.get(number) ?? null;
};

/** The first ticket key across the texts, upper-cased, among the index's
 *  prefixes only: no prefixes, no match. */
export const ticketKeyOf = (prefixes: readonly string[], ...texts: readonly (string | null | undefined)[]): TicketKey | null => {
	if (prefixes.every((prefix) => prefix.trim().length === 0)) return null;
	const finder = ticketFinder(prefixes);
	for (const text of texts) {
		if (text === null || text === undefined) continue;
		const key = finder.inBranch(text) ?? finder.inText(text);
		if (key !== undefined) return key;
	}
	return null;
};

export type Filing<T> = {
	/** The tree's members, root first. */
	readonly membersOf: (item: T) => readonly T[];
	readonly attentionOf: (item: T) => Attention;
	readonly ticketOf: (item: T) => TicketKey | null;
	/** The station's own order inside a cell. */
	readonly within: (a: T, b: T) => number;
	/** Whether the item stands first in its tier, ahead of every project. */
	readonly leadsPage: (item: T) => boolean;
	readonly index: ProjectIndex;
};
export type Filed<T> = { readonly item: T; readonly attention: Attention; readonly ticket: TicketKey | null; readonly project: Project | null };
export type InboxCell<T> = { readonly project: Project | null; readonly rows: readonly Filed<T>[]; readonly headed: boolean };
export type InboxTier<T> = { readonly attention: Attention; readonly count: number; readonly cells: readonly InboxCell<T>[] };
export type Inbox<T> = { readonly tiers: readonly InboxTier<T>[]; readonly flat: readonly Filed<T>[] };

const rankOf = (attention: Attention): number => ATTENTION_ORDER.indexOf(attention);

const mostUrgent = (attentions: readonly Attention[]): Attention =>
	attentions.reduce((best, next) => (rankOf(next) < rankOf(best) ? next : best), "idle");

const NO_PROJECT = Symbol("no project");
const LEADS = Symbol("leads the page");

/** A tree files whole by its most urgent member, under its root's ticket. */
export const inboxOf = <T>(trees: readonly T[], filing: Filing<T>): Inbox<T> => {
	const projectOf = (ticket: TicketKey | null): Project | null => (ticket === null ? null : filing.index.projectOf(ticket));
	const leaders = new Set(trees.filter(filing.leadsPage));
	const filed = trees.map((item): Filed<T> => {
		const ticket = filing.ticketOf(item);
		return {
			item,
			attention: mostUrgent(filing.membersOf(item).map(filing.attentionOf)),
			ticket,
			project: leaders.has(item) ? null : projectOf(ticket),
		};
	});
	const placeOf = new Map(filing.index.projects.map((project, place) => [project.id, place]));
	const cellOrder = (project: Project | null): number =>
		project === null ? Number.POSITIVE_INFINITY : placeOf.get(project.id) ?? filing.index.projects.length;
	const cellOf = (members: readonly Filed<T>[]): InboxCell<T> => {
		const project = members[0]!.project;
		const sorted = [...members].sort((a, b) => filing.within(a.item, b.item));
		return { project, rows: sorted, headed: project !== null && sorted.length >= 2 };
	};
	const byAttention = groupBy(filed, (row) => row.attention);
	const tiers = ATTENTION_ORDER.flatMap((attention): InboxTier<T>[] => {
		const rows = byAttention.get(attention) ?? [];
		if (rows.length === 0) return [];
		const grouped = groupBy(rows, (row) => (leaders.has(row.item) ? LEADS : row.project?.id ?? NO_PROJECT));
		const leading = grouped.get(LEADS) ?? [];
		const projectCells = [...grouped.entries()].filter(([key]) => key !== LEADS).map(([, members]) => cellOf(members))
			.sort((a, b) => cellOrder(a.project) - cellOrder(b.project));
		const cells = leading.length === 0 ? projectCells : [cellOf(leading), ...projectCells];
		return [{ attention, count: rows.length, cells }];
	});
	return { tiers, flat: tiers.flatMap((tier) => tier.cells.flatMap((cell) => cell.rows)) };
};

export const LIFE_OF_ATTENTION: Readonly<Record<Attention, LifeState>> = { needs: "needs", running: "working", idle: "resting" };

export type NavigationTarget = { readonly session: string } | { readonly desk: string };
/** A filed row as the sidebar shows it; `state` defaults to its attention's. */
export type NavigationRowSeed = { readonly id: string; readonly title: string; readonly state?: LifeState; readonly sessionId?: string; readonly target: NavigationTarget };
export type NavigationRow = NavigationRowSeed & { readonly state: LifeState; readonly parent?: string };

const SHOWN: readonly Attention[] = ["needs", "running"];

export const projectRowId = (project: Project): string => `project:${project.id}`;

/** Sidebar rows for what needs Brian or runs, one per tree root: a tree's
 *  other members nest by the session tree, never under a project. A project
 *  row stands only over two or more shown rows, in its most urgent child's
 *  state. */
export const navigationOf = <T>(
	inbox: Inbox<T>,
	seedOf: (filed: Filed<T>) => NavigationRowSeed,
	projectTarget: (project: Project, first: NavigationRowSeed) => NavigationTarget,
): NavigationRow[] => {
	const shown = inbox.flat.filter((filed) => SHOWN.includes(filed.attention));
	const shared = groupBy(shown.filter((filed) => filed.project !== null), (filed) => filed.project!.id);
	const rows: NavigationRow[] = [];
	const placed = new Set<string>();
	for (const filed of shown) {
		const seed = seedOf(filed);
		const row = { ...seed, state: seed.state ?? LIFE_OF_ATTENTION[filed.attention] };
		const siblings = filed.project === null ? [] : shared.get(filed.project.id) ?? [];
		if (filed.project === null || siblings.length < 2) {
			rows.push(row);
			continue;
		}
		const parent = projectRowId(filed.project);
		if (!placed.has(parent)) {
			placed.add(parent);
			rows.push({
				id: parent,
				title: filed.project.name,
				state: LIFE_OF_ATTENTION[mostUrgent(siblings.map((sibling) => sibling.attention))],
				target: projectTarget(filed.project, seed),
			});
		}
		rows.push({ ...row, parent });
	}
	return rows;
};
