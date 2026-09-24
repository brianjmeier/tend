/**
 * What a station publishes of its items for another to name things by: one
 * durable file its own tick writes — tickets and projects, each with an
 * opaque id, the key it prints, a title and done or not, a project's
 * tickets inside it, the source's label, and when it was read — bounded,
 * so a reader never holds more than a page's worth, and stamped, so a
 * reader tells a stale file from an empty one. What `resolve-name` answers
 * rides the same item shape.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	boundedItems,
	decodeResolved,
	ITEMS_AT_MOST,
	itemsPath,
	NO_ITEMS,
	publishItems,
	readItems,
	TICKETS_AT_MOST,
	TITLE_AT_MOST,
	type Item,
	type Items,
} from "./published-items";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});
const directory = (): string => {
	const path = mkdtempSync(join(tmpdir(), "tend-items-"));
	garbage.push(path);
	return path;
};

const AT = Date.parse("2026-09-21T13:10:00Z");
const ticket = (id: string, isDone = false): Item => ({ kind: "ticket", id, key: id, title: `Ticket ${id}`, isDone });
const PROJECT: Item = {
	kind: "project",
	id: "p-day",
	key: "",
	title: "Bring the Day station to life",
	isDone: false,
	tickets: [{ id: "ONE-1", key: "ONE-1", title: "Agree the scope", isDone: true }],
};
const ITEMS: Items = { source: "Tracker · ONE", publishedAt: AT, items: [ticket("ONE-1", true), ticket("ONE-2"), PROJECT] };

describe("the published items", () => {
	test("live in the publisher's own state root", () => {
		expect(itemsPath({ XDG_STATE_HOME: "/state" }, "backlog")).toBe("/state/tend/backlog/items.json");
	});

	test("are read back as they were published, stamp and source with them", async () => {
		const path = join(directory(), "items.json");
		await publishItems(path, ITEMS);
		expect(await readItems(path)).toEqual(ITEMS);
	});

	test("nothing published reads as none: no source, no stamp, no items", async () => {
		expect(await readItems(join(directory(), "items.json"))).toEqual(NO_ITEMS);
		expect(NO_ITEMS).toEqual({ source: "", publishedAt: 0, items: [] });
	});

	test("a file that does not read as published items reads as none, never a crash", async () => {
		const path = join(directory(), "items.json");
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: "yesterday", items: [] }));
		expect(await readItems(path)).toEqual(NO_ITEMS);
		writeFileSync(path, "{ not json");
		expect(await readItems(path)).toEqual(NO_ITEMS);
	});

	test("are bounded on the way out: so many items, so many tickets in a project, a title one clipped line", () => {
		const many = Array.from({ length: ITEMS_AT_MOST + 5 }, (_, index) => ticket(`ONE-${index}`));
		const crowded: Item = { ...PROJECT, title: `${"A long project ".repeat(20)}  `, tickets: Array.from({ length: TICKETS_AT_MOST + 3 }, (_, index) => ({ id: `ONE-${index}`, key: `ONE-${index}`, title: "t", isDone: false })) };
		const bounded = boundedItems({ ...ITEMS, items: [crowded, ...many] });
		expect(bounded.items).toHaveLength(ITEMS_AT_MOST);
		const project = bounded.items[0]!;
		expect(project.kind === "project" ? project.tickets : []).toHaveLength(TICKETS_AT_MOST);
		expect(project.title.length).toBeLessThanOrEqual(TITLE_AT_MOST);
		expect(project.title.endsWith("…")).toBe(true);
		expect(boundedItems({ ...ITEMS, items: [{ ...ticket("ONE-9"), title: "Two\nlines" }] }).items[0]!.title).toBe("Two lines");
	});

	test("a file holding more than the bound is refused on the way in", async () => {
		const path = join(directory(), "items.json");
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: Array.from({ length: ITEMS_AT_MOST + 1 }, (_, index) => ticket(`ONE-${index}`)) }));
		expect(await readItems(path)).toEqual(NO_ITEMS);
	});
});

describe("what resolve-name answers", () => {
	test("an item, with the source that named it, or none", () => {
		expect(decodeResolved({ item: PROJECT, source: "Tracker · ONE" })).toEqual({ item: PROJECT, source: "Tracker · ONE" });
		expect(decodeResolved({ item: null, source: "Tracker · ONE" })).toEqual({ item: null, source: "Tracker · ONE" });
	});

	test("an answer that is not one reads as none", () => {
		expect(decodeResolved({ item: { kind: "meeting" }, source: "x" })).toEqual({ item: null, source: "" });
		expect(decodeResolved("ONE-1")).toEqual({ item: null, source: "" });
	});
});
