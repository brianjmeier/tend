/**
 * The page's five plates (redesign ruling 1) and how a stack files across
 * them: a tree goes whole to the most urgent plate any member sits on, the
 * child nested under its base, the folder spine counting what it holds —
 * so a red base and its green child are one folder under Needs you, never
 * a row in Needs you and a row in Yours (ruling 13).
 */

import { describe, expect, test } from "bun:test";

import { filterStackRoots, pullRequestStackScreen, SCREEN_PLATES, stackNodeCount, stackNodeCountWhere, type StackScreenRow } from "./pr-stack-screen";

type Row = StackScreenRow & { readonly pr: number };

const stack = (id: string, prs: number[], pr: number, parentPr: number | null): StackScreenRow["stack"] => ({
	id,
	prs,
	index: prs.indexOf(pr),
	parentPr,
	rootPr: prs[0]!,
	level: parentPr === null ? 0 : 1,
	size: prs.length,
});
const lone = (pr: number): Row => ({ pr, stack: null });
const empty = <T extends Row = Row>() => Object.fromEntries(SCREEN_PLATES.map((plate) => [plate, [] as T[]])) as Record<(typeof SCREEN_PLATES)[number], T[]>;

describe("the stack screen", () => {
	test("the page is five plates, in this order", () => {
		expect(SCREEN_PLATES).toEqual(["needsYou", "working", "yours", "volunteers", "later"]);
	});

	test("a tree files under its most urgent member: the green child of a red #3075 sits inside its folder under Needs you, and Yours does not list it again", () => {
		const root: Row = { pr: 3075, stack: stack("s", [3075, 3131], 3075, null) };
		const child: Row = { pr: 3131, stack: stack("s", [3075, 3131], 3131, 3075) };
		const screen = pullRequestStackScreen<Row>({ ...empty(), needsYou: [root], yours: [child, lone(3080)] });
		expect(screen.needsYou.map((node) => [node.row.pr, node.contains, node.children.map((leaf) => leaf.row.pr)])).toEqual([[3075, 1, [3131]]]);
		expect(screen.yours.map((node) => node.row.pr)).toEqual([3080]);
		expect(stackNodeCount(screen.needsYou)).toBe(2);
	});

	test("a plate's count is its own rows (ledger 315): the folder's spine counts the child, the plate does not", () => {
		type Plated = Row & { readonly plate: "needsYou" | "yours" };
		const root: Plated = { pr: 3075, plate: "needsYou", stack: stack("s", [3075, 3131], 3075, null) };
		const child: Plated = { pr: 3131, plate: "yours", stack: stack("s", [3075, 3131], 3131, 3075) };
		const screen = pullRequestStackScreen<Plated>({ ...empty<Plated>(), needsYou: [root], yours: [child, { ...lone(3080), plate: "yours" }] });
		expect(stackNodeCount(screen.needsYou)).toBe(2);
		expect(stackNodeCountWhere(screen.needsYou, (row) => row.plate === "needsYou")).toBe(1);
		/* The inverse: a Needs-you child under a root of his counts for Needs
		   you, and the root — inside Needs you's folder — for neither plate. */
		const mine: Plated = { pr: 10, plate: "yours", stack: stack("t", [10, 11], 10, null) };
		const asked: Plated = { pr: 11, plate: "needsYou", stack: stack("t", [10, 11], 11, 10) };
		const inverse = pullRequestStackScreen<Plated>({ ...empty<Plated>(), needsYou: [asked], yours: [mine] });
		expect(inverse.needsYou.map((node) => [node.row.pr, node.children.map((leaf) => leaf.row.pr)])).toEqual([[10, [11]]]);
		expect(stackNodeCountWhere(inverse.needsYou, (row) => row.plate === "needsYou")).toBe(1);
		expect(stackNodeCountWhere(inverse.yours, (row) => row.plate === "yours")).toBe(0);
	});

	test("a with-author root whose child asked Brian is one folder under Needs you; a later root alone stays Later", () => {
		const root: Row = { pr: 10, stack: stack("t", [10, 11], 10, null) };
		const child: Row = { pr: 11, stack: stack("t", [10, 11], 11, 10) };
		const screen = pullRequestStackScreen<Row>({ ...empty(), needsYou: [child], later: [root, lone(3467)] });
		expect(screen.needsYou.map((node) => [node.row.pr, node.children.map((leaf) => leaf.row.pr)])).toEqual([[10, [11]]]);
		expect(screen.later.map((node) => node.row.pr)).toEqual([3467]);
	});

	test("plates keep their input order, and a PR listed twice draws once", () => {
		const screen = pullRequestStackScreen<Row>({ ...empty(), needsYou: [lone(3394), lone(3473)], volunteers: [lone(3303), lone(3394)] });
		expect(screen.needsYou.map((node) => node.row.pr)).toEqual([3394, 3473]);
		expect(screen.volunteers.map((node) => node.row.pr)).toEqual([3303]);
	});

	test("a search keeps the whole tree when any card inside matches", () => {
		const root: Row = { pr: 10, stack: stack("t", [10, 11], 10, null) };
		const child: Row = { pr: 11, stack: stack("t", [10, 11], 11, 10) };
		const screen = pullRequestStackScreen<Row>({ ...empty(), yours: [root, child, lone(12)] });
		expect(filterStackRoots(screen.yours, new Set([11])).map((node) => node.row.pr)).toEqual([10]);
		expect(filterStackRoots(screen.yours, new Set([12])).map((node) => node.row.pr)).toEqual([12]);
	});
});
