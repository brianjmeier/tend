import type { DigestPr } from "./review-digest";

/**
 * A PR stack is GitHub's branch graph, not a Tend worker/fold stack.
 *
 * An open PR is the parent of another when the child's base branch is exactly
 * the parent's head branch. We only infer that edge for same-author,
 * same-repository rows with a unique head branch. Ambiguity, forks, and cycles
 * stay standalone: failing to draw a relationship is safer than coordinating
 * writes against the wrong branch.
 */

type PullRequestStack = {
	id: string;
	rootPr: number;
	/** Deterministic topological order: every parent precedes its children. */
	prs: number[];
};

export type PullRequestStackPosition = {
	id: string;
	rootPr: number;
	parentPr: number | null;
	index: number;
	level: number;
	size: number;
	prs: number[];
};

type PullRequestStackTopology = {
	stacks: PullRequestStack[];
	byPr: ReadonlyMap<number, PullRequestStackPosition>;
};

type StackablePullRequest = Pick<
	DigestPr,
	"pr" | "author" | "headRefName" | "baseRefName" | "isCrossRepository"
>;

const branch = (value: string | undefined): string | null => {
	const trimmed = value?.trim() ?? "";
	return trimmed === "" ? null : trimmed;
};

const cyclicPullRequests = (parentByPr: ReadonlyMap<number, number>): Set<number> => {
	const cyclic = new Set<number>();
	for (const start of parentByPr.keys()) {
		const path: number[] = [];
		const indexOf = new Map<number, number>();
		let cursor: number | undefined = start;
		while (cursor !== undefined) {
			const seenAt = indexOf.get(cursor);
			if (seenAt !== undefined) {
				for (const pr of path.slice(seenAt)) cyclic.add(pr);
				break;
			}
			indexOf.set(cursor, path.length);
			path.push(cursor);
			cursor = parentByPr.get(cursor);
		}
	}
	return cyclic;
};

export const buildPullRequestStacks = (
	prs: readonly StackablePullRequest[],
): PullRequestStackTopology => {
	const eligible = prs.filter(
		(pr) =>
			pr.isCrossRepository !== true &&
			branch(pr.headRefName) !== null &&
			branch(pr.baseRefName) !== null,
	);
	const byPr = new Map(eligible.map((pr) => [pr.pr, pr]));
	const byHead = new Map<string, StackablePullRequest[]>();
	for (const pr of eligible) {
		const head = branch(pr.headRefName)!;
		byHead.set(head, [...(byHead.get(head) ?? []), pr]);
	}

	const candidateParents = new Map<number, number>();
	for (const child of eligible) {
		const candidates = (byHead.get(branch(child.baseRefName)!) ?? []).filter(
			(parent) =>
				parent.pr !== child.pr &&
				parent.author.toLowerCase() === child.author.toLowerCase(),
		);
		if (candidates.length === 1) candidateParents.set(child.pr, candidates[0]!.pr);
	}

	/* A cycle makes every edge touching it untrustworthy. Removing both the
	 * cycle and its incoming edges prevents a dependent row from being filed
	 * under an arbitrary member of an invalid graph. */
	const cyclic = cyclicPullRequests(candidateParents);
	const parentByPr = new Map<number, number>();
	for (const [child, parent] of candidateParents) {
		if (!cyclic.has(child) && !cyclic.has(parent)) parentByPr.set(child, parent);
	}

	const childrenByPr = new Map<number, number[]>();
	for (const [child, parent] of parentByPr) {
		childrenByPr.set(parent, [...(childrenByPr.get(parent) ?? []), child]);
	}
	for (const children of childrenByPr.values()) children.sort((left, right) => left - right);

	const connected = new Set<number>([...parentByPr.keys(), ...parentByPr.values()]);
	const roots = [...connected]
		.filter((pr) => !parentByPr.has(pr))
		.sort((left, right) => left - right);
	const stacks: PullRequestStack[] = [];
	const positions = new Map<number, PullRequestStackPosition>();
	for (const rootPr of roots) {
		const ordered: number[] = [];
		const levels = new Map<number, number>();
		const visit = (pr: number, level: number): void => {
			ordered.push(pr);
			levels.set(pr, level);
			for (const child of childrenByPr.get(pr) ?? []) visit(child, level + 1);
		};
		visit(rootPr, 0);
		if (ordered.length < 2) continue;
		const stack: PullRequestStack = {
			id: `pr-stack:${rootPr}`,
			rootPr,
			prs: ordered,
		};
		stacks.push(stack);
		for (const [index, pr] of ordered.entries()) {
			positions.set(pr, {
				id: stack.id,
				rootPr,
				parentPr: parentByPr.get(pr) ?? null,
				index,
				level: levels.get(pr) ?? 0,
				size: ordered.length,
				prs: [...ordered],
			});
		}
	}

	return { stacks, byPr: positions };
};

/** Keep every visible slice of a stack contiguous and parent-first. The
 * stack occupies the position of whichever member the existing ordering put
 * first, so applying this after project/age sorting changes only dependency
 * order, not the board's broader filing idea. */
export const stackOrder = <T extends { readonly pr: number }>(
	rows: readonly T[],
	topology: Pick<PullRequestStackTopology, "byPr">,
): T[] => {
	const rowByPr = new Map(rows.map((row) => [row.pr, row]));
	const emitted = new Set<number>();
	const ordered: T[] = [];
	for (const row of rows) {
		if (emitted.has(row.pr)) continue;
		const stack = topology.byPr.get(row.pr);
		if (stack === undefined) {
			ordered.push(row);
			emitted.add(row.pr);
			continue;
		}
		for (const pr of stack.prs) {
			const member = rowByPr.get(pr);
			if (member === undefined || emitted.has(pr)) continue;
			ordered.push(member);
			emitted.add(pr);
		}
	}
	return ordered;
};

/** Root-to-parent ancestry for dependency gates. Siblings share a writer but
 * are not predecessors: a failed branch must not falsely block another branch
 * whose own ancestors completed. */
export const stackAncestors = (
	pr: number,
	topology: Pick<PullRequestStackTopology, "byPr">,
): number[] => {
	const ancestors: number[] = [];
	let parent = topology.byPr.get(pr)?.parentPr ?? null;
	while (parent !== null) {
		ancestors.unshift(parent);
		parent = topology.byPr.get(parent)?.parentPr ?? null;
	}
	return ancestors;
};
