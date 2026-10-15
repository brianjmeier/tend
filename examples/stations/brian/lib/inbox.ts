import type { LifeState } from "tend/kit";

import { groupBy } from "./group-by";
import { projectCellsOf, type Project, type ProjectCell } from "./projects";

/* One inbox for every station: what needs Brian first, then what runs, then
   the rest; inside a tier, one cell per Linear project in the index's order,
   the rows without one last. Stations hand over their trees and four
   one-liners; Tend core only ever sees the resolved rows. */

export type Attention = "needs" | "running" | "idle";
export const ATTENTION_ORDER: readonly Attention[] = ["needs", "running", "idle"];
export const ATTENTION_LABEL: Readonly<Record<Attention, string>> = { needs: "Needs you", running: "Running", idle: "Idle" };

export type Filing<T> = {
	/** The tree's members, root first. */
	readonly membersOf: (item: T) => readonly T[];
	readonly attentionOf: (item: T) => Attention;
	/** The tree's project, as its station filed its root. */
	readonly projectOf: (item: T) => Project | null;
	/** The station's own order inside a cell. */
	readonly within: (a: T, b: T) => number;
	/** Whether the item stands first in its tier, ahead of every project. */
	readonly leadsPage: (item: T) => boolean;
	/** The order the project cells take. */
	readonly projects: readonly Project[];
};
export type Filed<T> = { readonly item: T; readonly attention: Attention; readonly project: Project | null };
export type InboxCell<T> = ProjectCell<Filed<T>>;
export type InboxTier<T> = { readonly attention: Attention; readonly count: number; readonly cells: readonly InboxCell<T>[] };
export type Inbox<T> = { readonly tiers: readonly InboxTier<T>[]; readonly flat: readonly Filed<T>[] };

const rankOf = (attention: Attention): number => ATTENTION_ORDER.indexOf(attention);

const mostUrgent = (attentions: readonly Attention[]): Attention =>
	attentions.reduce((best, next) => (rankOf(next) < rankOf(best) ? next : best), "idle");

const LEADS = Symbol("leads the page");

/** A tree files whole by its most urgent member, under its root's project. */
export const inboxOf = <T>(trees: readonly T[], filing: Filing<T>): Inbox<T> => {
	const leaders = new Set(trees.filter(filing.leadsPage));
	const filed = trees.map((item): Filed<T> => ({
		item,
		attention: mostUrgent(filing.membersOf(item).map(filing.attentionOf)),
		project: leaders.has(item) ? null : filing.projectOf(item),
	}));
	const sortedCell = (cell: InboxCell<T>): InboxCell<T> => ({ ...cell, rows: [...cell.rows].sort((a, b) => filing.within(a.item, b.item)) });
	const byAttention = groupBy(filed, (row) => row.attention);
	const tiers = ATTENTION_ORDER.flatMap((attention): InboxTier<T>[] => {
		const rows = byAttention.get(attention) ?? [];
		if (rows.length === 0) return [];
		const leading = rows.filter((row) => leaders.has(row.item));
		const projectCells = projectCellsOf(rows.filter((row) => !leaders.has(row.item)), (row) => row.project, filing.projects).map(sortedCell);
		const cells = leading.length === 0 ? projectCells : [sortedCell({ project: null, rows: leading, headed: false }), ...projectCells];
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
