/** The ledger's filing order: rows keep their order within a project, projects
 *  keep the order of their first row, and the project-less rows file last —
 *  the order the grouped sections read in, now that the tiles pack one grid
 *  and each carries its project. */
export const filedOrder = <T extends {
	readonly pr: number;
	readonly project: string | null;
	readonly stack?: { readonly prs: readonly number[] } | null;
}>(rows: readonly T[]): T[] => {
	const rank = new Map<string, number>();
	for (const row of rows) {
		if (row.project !== null && !rank.has(row.project)) rank.set(row.project, rank.size);
	}
	const rankOf = (row: T): number =>
		row.project === null ? Number.POSITIVE_INFINITY : (rank.get(row.project) ?? 0);
	const filed = rows
		.map((row, index) => ({ row, index }))
		.sort((left, right) => rankOf(left.row) - rankOf(right.row) || left.index - right.index)
		.map(({ row }) => row);
	/* A stack is one visual tree even when ticket filing would split its rows.
	 * It occupies the first member's filed position; each tile still prints its
	 * own project, so the exception remains visible rather than hidden. */
	const byPr = new Map(filed.map((row) => [row.pr, row]));
	const emitted = new Set<number>();
	const ordered: T[] = [];
	for (const row of filed) {
		if (emitted.has(row.pr)) continue;
		if (row.stack !== null && row.stack !== undefined) {
			for (const pr of row.stack.prs) {
				const member = byPr.get(pr);
				if (member === undefined || emitted.has(pr)) continue;
				ordered.push(member);
				emitted.add(pr);
			}
			continue;
		}
		ordered.push(row);
		emitted.add(row.pr);
	}
	return ordered;
};

/** Needs you's order (redesign ruling 3): other people's asks first — a
 *  market row is a reviewer waiting on Brian — then his own PRs and the
 *  calls his workers parked on him; each group by wait, longest first, ties
 *  in the board's order. One flat order by wait was rejected: it put an
 *  8-day red PR of Brian's above a reviewer who asked yesterday. */
export const needsYouOrder = <T extends {
	readonly rowKind: string;
	readonly head: { readonly waitingHours: number | null };
}>(rows: readonly T[]): T[] =>
	rows
		.map((row, index) => ({ row, index }))
		.sort(
			(left, right) =>
				Number(left.row.rowKind !== "market") - Number(right.row.rowKind !== "market") ||
				(right.row.head.waitingHours ?? 0) - (left.row.head.waitingHours ?? 0) ||
				left.index - right.index,
		)
		.map(({ row }) => row);
