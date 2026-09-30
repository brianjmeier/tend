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
	BLOCKERS_AT_MOST,
	boundedItems,
	decodeFiledAndSpeccing,
	decodeBlocking,
	decodeReblocked,
	decodeUnblocked,
	decodeWithdrawn,
	decodeWithdrawTicket,
	decodeFileAndSpec,
	decodeResolved,
	FILE_AND_SPEC,
	fileAndSpecOf,
	FILE_TICKET,
	ITEMS_AT_MOST,
	itemsPath,
	NO_ITEMS,
	publishItems,
	readItems,
	REBLOCK,
	REQUEST_AT_MOST_BYTES,
	TICKETS_AT_MOST,
	TITLE_AT_MOST,
	UNBLOCK,
	WITHDRAW_TICKET,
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
const ticket = (id: string, isDone = false): Extract<Item, { kind: "ticket" }> => ({ kind: "ticket", id, key: id, title: `Ticket ${id}`, isDone, url: `https://tracker.example/${id}`, repository: "tend" });
const PROJECT: Item = {
	kind: "project",
	id: "p-day",
	key: "",
	title: "Bring the Day station to life",
	isDone: false,
	url: "",
	repository: "tend",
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

	test("an item carries the link its source opens it at, or none; a file written before items had links reads each as none", async () => {
		const path = join(directory(), "items.json");
		const { url: _, ...unlinked } = ticket("ONE-3") as Item & { url: string };
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: [unlinked] }));
		expect((await readItems(path)).items).toEqual([{ ...ticket("ONE-3"), url: "" }]);
	});

	test("an item carries the repository its publisher works it in, or none; a file written before items had repositories reads each as none", async () => {
		const path = join(directory(), "items.json");
		const { repository: _, ...unplaced } = ticket("ONE-3") as Item & { repository: string };
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: [unplaced, { ...ticket("ONE-4"), repository: "" }] }));
		expect((await readItems(path)).items).toEqual([{ ...ticket("ONE-3"), repository: "" }, { ...ticket("ONE-4"), repository: "" }]);
	});

	test("a repository that is not one short line is refused on the way in", async () => {
		const path = join(directory(), "items.json");
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: [{ ...ticket("ONE-3"), repository: "two\nlines" }] }));
		expect(await readItems(path)).toEqual(NO_ITEMS);
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: [{ ...ticket("ONE-3"), repository: "r".repeat(201) }] }));
		expect(await readItems(path)).toEqual(NO_ITEMS);
	});

	test("a link that is not a web address is refused on the way in", async () => {
		const path = join(directory(), "items.json");
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: [{ ...ticket("ONE-3"), url: "javascript:alert(1)" }] }));
		expect(await readItems(path)).toEqual(NO_ITEMS);
	});

	test("a ticket says, when its publisher says, how far its spec stands, the session it is being specced in and the open tickets that block it; read back as published", async () => {
		const path = join(directory(), "items.json");
		const said: Items = {
			...ITEMS,
			items: [
				{ ...ticket("ONE-5"), spec: "speccing", specSessionId: "s-conversation", blockedBy: ["ONE-6"] },
				{ ...ticket("ONE-6"), spec: "specced", blockedBy: [] },
				{ ...ticket("ONE-7"), spec: "none", blockedBy: [] },
			],
		};
		await publishItems(path, said);
		expect(await readItems(path)).toEqual(said);
	});

	test("a ticket whose spec conversation waits on Brian says so; read back as published, and a word that is not true or false is refused", async () => {
		const path = join(directory(), "items.json");
		const said: Items = { ...ITEMS, items: [{ ...ticket("ONE-5"), spec: "speccing", specSessionId: "s-conversation", isSpecWaiting: true, blockedBy: [] }] };
		await publishItems(path, said);
		expect(await readItems(path)).toEqual(said);
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: [{ ...ticket("ONE-3"), isSpecWaiting: "yes" }] }));
		expect(await readItems(path)).toEqual(NO_ITEMS);
	});

	test("a file written before tickets said their spec or blockers reads without them: the reader cannot tell, and says nothing", async () => {
		const path = join(directory(), "items.json");
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: [ticket("ONE-3")] }));
		const [read] = (await readItems(path)).items;
		expect(read).toEqual(ticket("ONE-3"));
		expect(read).not.toHaveProperty("spec");
		expect(read).not.toHaveProperty("blockedBy");
	});

	test("a spec state that is not none, speccing or specced, a spec session that is not one short line, or a blocker that is not a key is refused on the way in", async () => {
		const path = join(directory(), "items.json");
		const refused = async (over: Record<string, unknown>) => {
			writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: [{ ...ticket("ONE-3"), ...over }] }));
			return readItems(path);
		};
		expect(await refused({ spec: "started" })).toEqual(NO_ITEMS);
		expect(await refused({ spec: "speccing", specSessionId: "two\nlines" })).toEqual(NO_ITEMS);
		expect(await refused({ blockedBy: "ONE-4" })).toEqual(NO_ITEMS);
		expect(await refused({ blockedBy: ["k".repeat(65)] })).toEqual(NO_ITEMS);
	});

	test("a ticket's blockers are bounded on the way out", () => {
		const blockedBy = Array.from({ length: BLOCKERS_AT_MOST + 4 }, (_, index) => `ONE-${index}`);
		const [bounded] = boundedItems({ ...ITEMS, items: [{ ...ticket("ONE-3"), blockedBy }] }).items;
		expect(bounded?.kind === "ticket" ? bounded.blockedBy : []).toHaveLength(BLOCKERS_AT_MOST);
	});

	test("a file holding more than the bound is refused on the way in", async () => {
		const path = join(directory(), "items.json");
		writeFileSync(path, JSON.stringify({ source: "Tracker · ONE", publishedAt: new Date(AT).toISOString(), items: Array.from({ length: ITEMS_AT_MOST + 1 }, (_, index) => ticket(`ONE-${index}`)) }));
		expect(await readItems(path)).toEqual(NO_ITEMS);
	});
});

describe("file-ticket", () => {
	test("asks the publisher to file some words as a ticket of its own; its answer rides the same shape as resolve-name's", () => {
		expect(FILE_TICKET).toBe("file-ticket");
		expect(decodeResolved({ item: ticket("ONE-7"), source: "Tracker · ONE" })).toEqual({ item: ticket("ONE-7"), source: "Tracker · ONE" });
	});
});

describe("file-and-spec", () => {
	test("asks the publisher to file a ticket and open a spec conversation about it: the title one clipped line, notes and repository only when they say something", () => {
		expect(FILE_AND_SPEC).toBe("file-and-spec");
		expect(fileAndSpecOf({ title: "  A calmer\nheader ", notes: " The header shouts. ", repository: " tend " })).toEqual({ title: "A calmer header", notes: "The header shouts.", repository: "tend" });
		expect(fileAndSpecOf({ title: "A calmer header", notes: "  ", repository: "" })).toEqual({ title: "A calmer header" });
		expect(() => fileAndSpecOf({ title: " " })).toThrow("A ticket's title needs some words.");
	});

	test("an input that would not fit a request is refused on the way out, saying so", () => {
		expect(() => fileAndSpecOf({ title: "A calmer header", notes: "n".repeat(REQUEST_AT_MOST_BYTES) })).toThrow("A file-and-spec request carries at most 16 KiB: say less in the notes.");
	});

	test("the publisher reads back what a reader sent, and none for anything else", () => {
		const sent = fileAndSpecOf({ title: "A calmer header", notes: "The header shouts." });
		expect(decodeFileAndSpec(JSON.parse(JSON.stringify(sent)))).toEqual(sent);
		expect(decodeFileAndSpec({ title: "" })).toBeNull();
		expect(decodeFileAndSpec({ title: "Two\nlines" })).toBeNull();
		expect(decodeFileAndSpec({ title: "A calmer header", notes: 7 })).toBeNull();
		expect(decodeFileAndSpec({ title: "A calmer header", repository: "two\nlines" })).toBeNull();
		expect(decodeFileAndSpec({ title: "A calmer header", notes: "n".repeat(REQUEST_AT_MOST_BYTES) })).toBeNull();
		expect(decodeFileAndSpec("A calmer header")).toBeNull();
	});

	test("its answer names the ticket filed, in resolve-name's shape, and the conversation's session; an answer that is not one reads as none", () => {
		expect(decodeFiledAndSpeccing({ item: ticket("ONE-8"), source: "Tracker · ONE", sessionId: "sess-4" })).toEqual({ item: ticket("ONE-8"), source: "Tracker · ONE", sessionId: "sess-4" });
		expect(decodeFiledAndSpeccing({ item: ticket("ONE-8"), source: "Tracker · ONE" })).toBeNull();
		expect(decodeFiledAndSpeccing({ item: null, source: "Tracker · ONE", sessionId: "sess-4" })).toBeNull();
		expect(decodeFiledAndSpeccing({ item: PROJECT, source: "Tracker · ONE", sessionId: "sess-4" })).toBeNull();
	});
});

describe("withdraw-ticket", () => {
	test("asks the publisher to withdraw a ticket it filed for the asker, by the key it printed; anything else is none", () => {
		expect(WITHDRAW_TICKET).toBe("withdraw-ticket");
		expect(decodeWithdrawTicket({ key: "ONE-8" })).toEqual({ key: "ONE-8" });
		expect(decodeWithdrawTicket({ key: "" })).toBeNull();
		expect(decodeWithdrawTicket({ key: "ONE\n8" })).toBeNull();
		expect(decodeWithdrawTicket({ key: "k".repeat(65) })).toBeNull();
		expect(decodeWithdrawTicket({ key: "ONE-8", also: "ONE-9" })).toBeNull();
		expect(decodeWithdrawTicket("ONE-8")).toBeNull();
	});

	test("its answer names the ticket withdrawn; an answer that is not one reads as none", () => {
		expect(decodeWithdrawn({ withdrawn: "ONE-8" })).toEqual({ withdrawn: "ONE-8" });
		expect(decodeWithdrawn({ withdrawn: "" })).toBeNull();
		expect(decodeWithdrawn({ key: "ONE-8" })).toBeNull();
	});
});

describe("unblock and reblock", () => {
	test("ask the publisher to take away, or put back, what makes one ticket block another, by both keys; anything else is none", () => {
		expect([UNBLOCK, REBLOCK]).toEqual(["unblock", "reblock"]);
		expect(decodeBlocking({ key: "ONE-13", blockedBy: "ONE-11" })).toEqual({ key: "ONE-13", blockedBy: "ONE-11" });
		expect(decodeBlocking({ key: "ONE-13", blockedBy: "ONE-13" })).toBeNull();
		expect(decodeBlocking({ key: "ONE-13" })).toBeNull();
		expect(decodeBlocking({ key: "ONE-13", blockedBy: "ONE\n11" })).toBeNull();
		expect(decodeBlocking({ key: "ONE-13", blockedBy: "ONE-11", also: "x" })).toBeNull();
	});

	test("their answers name the ticket; an answer that is not one reads as none", () => {
		expect(decodeUnblocked({ unblocked: "ONE-13" })).toEqual({ unblocked: "ONE-13" });
		expect(decodeUnblocked({ reblocked: "ONE-13" })).toBeNull();
		expect(decodeReblocked({ reblocked: "ONE-13" })).toEqual({ reblocked: "ONE-13" });
		expect(decodeReblocked({ reblocked: "" })).toBeNull();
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
