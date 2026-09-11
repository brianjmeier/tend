/**
 * Needs you's order (redesign ruling 3): the people waiting on Brian come
 * before his own PRs, each group by wait, longest first — one flat order by
 * wait put an 8-day red PR of his above a reviewer who asked yesterday.
 */

import { describe, expect, test } from "bun:test";

import { filedOrder, needsYouOrder } from "./filed-order";

const row = (pr: number, rowKind: string, waitingHours: number | null) => ({ pr, rowKind, head: { waitingHours } });

describe("needsYouOrder", () => {
	test("others' asks first by wait, then Brian's own by wait; a Your-call is his; ties keep the board's order", () => {
		const rows = [row(3119, "yours", 8 * 24), row(3473, "market", 30), row(3467, "stop", null), row(3394, "market", 50), row(3075, "yours", 30), row(3419, "market", 9)];
		expect(needsYouOrder(rows).map((entry) => entry.pr)).toEqual([3394, 3473, 3419, 3119, 3075, 3467]);
		/* Equal waits: the site's order. */
		expect(needsYouOrder([row(2, "yours", 5), row(1, "yours", 5)]).map((entry) => entry.pr)).toEqual([2, 1]);
	});

	test("filedOrder still files by project, project-less last", () => {
		const rows = [{ pr: 1, project: null }, { pr: 2, project: "B" }, { pr: 3, project: "A" }, { pr: 4, project: "B" }];
		expect(filedOrder(rows).map((entry) => entry.pr)).toEqual([2, 4, 3, 1]);
	});
});
