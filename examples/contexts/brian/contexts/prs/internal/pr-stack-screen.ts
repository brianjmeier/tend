import type { PullRequestStackPosition } from "./pr-stacks";

/** The branch relationship a board row needs in order to become a card tree. */
export type StackScreenRow = {
	readonly pr: number;
	readonly stack?: PullRequestStackPosition | null;
};

/** One visible PR card and the cards contained by it. */
export type PullRequestStackNode<Row extends StackScreenRow> = {
	row: Row;
	children: PullRequestStackNode<Row>[];
	/** Every descendant, recursively: the number printed on the folder spine. */
	contains: number;
};

/* A tree is filed by its most urgent member. This is what keeps an active base
 * and its queued descendants in one folder instead of splitting the stack
 * between Working and Yours. Individual cards still say their own state. The
 * page is five plates (redesign ruling 1): Needs you · Working · Yours ·
 * Volunteers · Later — Later one folded plate for waiting-on-others, with
 * their author, drafts and muted (ruling 5), each row naming its fold in
 * `laterGroup` for the plate's inline counts (ruling 4). A stack whose root
 * sits with its author but whose child asked Brian files under Needs you;
 * a PR Brian muted claims nothing, so a stack with one unmuted member files
 * where that member does (PR-07). Ten plates by obligation were rejected:
 * a taxonomy, and most printed 0. */
export const SCREEN_PLATES = ["needsYou", "working", "yours", "volunteers", "later"] as const;

export type ScreenPlate = (typeof SCREEN_PLATES)[number];

type PullRequestStackScreen<Row extends StackScreenRow> = Record<ScreenPlate, PullRequestStackNode<Row>[]>;

type ScreenInput<Row extends StackScreenRow> = Record<ScreenPlate, readonly Row[]>;

type Located<Row extends StackScreenRow> = {
	row: Row;
	plate: ScreenPlate;
	order: number;
};

const groupKey = (row: StackScreenRow): string => row.stack?.id ?? `pr:${row.pr}`;

const rowOrder = (located: Located<StackScreenRow>): number =>
	located.row.stack?.index ?? located.order;

/**
 * Turn the flat board projection into the same kind of nested card forest the
 * Workers context draws. Each PR is placed once. A stack tree moves as a unit
 * to the highest-priority plate occupied by any of its members.
 */
export const pullRequestStackScreen = <Row extends StackScreenRow>(
	input: ScreenInput<Row>,
): PullRequestStackScreen<Row> => {
	const screen = Object.fromEntries(SCREEN_PLATES.map((plate) => [plate, [] as PullRequestStackNode<Row>[]])) as PullRequestStackScreen<Row>;
	const located: Located<Row>[] = [];
	const placed = new Set<number>();
	let order = 0;
	for (const plate of SCREEN_PLATES) {
		for (const row of input[plate]) {
			/* The board should already be disjoint. Remaining defensive here makes
			 * a stale hot-reload projection display one card, never two. */
			if (placed.has(row.pr)) continue;
			placed.add(row.pr);
			located.push({ row, plate, order: order++ });
		}
	}

	const groups = new Map<string, Located<Row>[]>();
	for (const item of located) {
		const key = groupKey(item.row);
		groups.set(key, [...(groups.get(key) ?? []), item]);
	}

	for (const members of groups.values()) {
		const destination = SCREEN_PLATES.find((plate) => members.some((member) => member.plate === plate))!;
		const nodes = new Map<number, PullRequestStackNode<Row>>();
		for (const member of members) {
			nodes.set(member.row.pr, { row: member.row, children: [], contains: 0 });
		}
		const roots: PullRequestStackNode<Row>[] = [];
		for (const member of [...members].sort((left, right) => rowOrder(left) - rowOrder(right))) {
			const node = nodes.get(member.row.pr)!;
			const parentPr = member.row.stack?.parentPr ?? null;
			const parent = parentPr === null ? undefined : nodes.get(parentPr);
			if (parent === undefined || parent === node) roots.push(node);
			else parent.children.push(node);
		}
		const count = (node: PullRequestStackNode<Row>, path: Set<number>): number => {
			if (path.has(node.row.pr)) {
				node.children = [];
				return 0;
			}
			const next = new Set(path).add(node.row.pr);
			node.contains = node.children.reduce(
				(total, child) => total + 1 + count(child, next),
				0,
			);
			return node.contains;
		};
		for (const root of roots) count(root, new Set());
		screen[destination].push(...roots);
	}
	return screen;
};

export const stackNodeCount = <Row extends StackScreenRow>(
	roots: readonly PullRequestStackNode<Row>[],
): number => roots.reduce((total, root) => total + 1 + root.contains, 0);

/** The plate's own count (ledger 315): the nodes — roots and descendants —
 *  whose row `keep` accepts, i.e. the rows filed here on their own account.
 *  A folder rides to its most urgent member's plate whole, so its other
 *  members stand inside but are not the plate's: `Needs you 5`, not 6, when
 *  the green #3131 nests under the red #3075. */
export const stackNodeCountWhere = <Row extends StackScreenRow>(
	roots: readonly PullRequestStackNode<Row>[],
	keep: (row: Row) => boolean,
): number =>
	roots.reduce((total, node) => total + (keep(node.row) ? 1 : 0) + stackNodeCountWhere(node.children, keep), 0);

/** Keep a whole tree when any card inside matches. Search stays useful without
 * stripping the ancestry that explains where the matching PR sits. */
export const filterStackRoots = <Row extends StackScreenRow>(
	roots: readonly PullRequestStackNode<Row>[],
	matches: ReadonlySet<number>,
): PullRequestStackNode<Row>[] => {
	const hasMatch = (node: PullRequestStackNode<Row>): boolean =>
		matches.has(node.row.pr) || node.children.some(hasMatch);
	return roots.filter(hasMatch);
};
