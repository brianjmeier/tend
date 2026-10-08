import { describe, expect, test } from "bun:test";

import { decodeItems, encodeItems, NO_ITEMS, type Items } from "./item-shapes";
import { builtTicketsOf, inboxOf, navigationOf, NO_PROJECTS, projectIndexOf, ticketKeyOf, type Attention, type Filing, type ProjectIndex } from "./inbox";

type Row = { id: string; attention: Attention; ticket: string | null; age: number; children?: Row[] };

const membersOf = (row: Row): Row[] => [row, ...(row.children ?? []).flatMap(membersOf)];

const indexed: Items = {
	source: "Linear · ENG",
	publishedAt: 0,
	items: [],
	index: {
		prefixes: ["ENG"],
		projects: [{ id: "p-namer", name: "Worker namer" }, { id: "p-inbox", name: "Inbox" }],
		tickets: [{ key: "ENG-1", project: "p-namer" }, { key: "ENG-2", project: "p-namer" }, { key: "ENG-3", project: "p-inbox" }, { key: "ENG-4", project: "p-inbox" }],
	},
};

const filingOf = (index: ProjectIndex = projectIndexOf(indexed)): Filing<Row> => ({
	membersOf,
	attentionOf: (row) => row.attention,
	ticketOf: (row) => row.ticket,
	within: (a, b) => a.age - b.age,
	index,
});

const row = (id: string, attention: Attention, ticket: string | null = null, age = 0, children?: Row[]): Row => ({ id, attention, ticket, age, ...(children === undefined ? {} : { children }) });

const shape = (rows: readonly Row[], index?: ProjectIndex) =>
	inboxOf(rows, filingOf(index)).tiers.map((tier) => ({
		attention: tier.attention,
		count: tier.count,
		cells: tier.cells.map((cell) => ({ project: cell.project?.name ?? null, headed: cell.headed, rows: cell.rows.map((filed) => filed.item.id) })),
	}));

describe("ticketKeyOf", () => {
	test("matches only the index's prefixes", () => {
		expect(ticketKeyOf(["ENG"], "Bump UTF-8 handling", "Use GPT-5 for SHA-256 checks")).toBeNull();
		expect(ticketKeyOf(["ENG"], "the UTF-8 branch", "gpt-5", "sha-256")).toBeNull();
	});

	test("finds a Linear branch's key, upper-cased", () => {
		expect(ticketKeyOf(["ENG"], "brian/eng-4932-namer-finds-the-ticket")).toBe("ENG-4932");
		expect(ticketKeyOf(["eng"], "eng-4932")).toBe("ENG-4932");
	});

	test("takes the first text that names a ticket", () => {
		expect(ticketKeyOf(["ENG"], null, "main", undefined, "ENG-12 Namer finds the ticket", "ENG-13")).toBe("ENG-12");
	});

	test("no prefixes, no match", () => {
		expect(ticketKeyOf([], "brian/eng-4932-namer", "ENG-4932")).toBeNull();
		expect(ticketKeyOf([" "], "ENG-4932")).toBeNull();
	});
});

describe("projectIndexOf", () => {
	test("the published index resolves keys to projects in its order", () => {
		const index = projectIndexOf(indexed);
		expect(index.prefixes).toEqual(["ENG"]);
		expect(index.projects.map((project) => project.name)).toEqual(["Worker namer", "Inbox"]);
		expect(index.projectOf("eng-3")).toEqual({ id: "p-inbox", name: "Inbox" });
		expect(index.projectOf("ENG-99")).toBeNull();
	});

	test("survives publishing", () => {
		const read = decodeItems(JSON.parse(JSON.stringify(encodeItems(indexed))));
		expect(projectIndexOf(read).projectOf("ENG-1")?.name).toBe("Worker namer");
	});

	test("without an index the project items resolve what the filter lists", () => {
		const index = projectIndexOf({
			source: "Linear · ENG",
			publishedAt: 0,
			items: [
				{ kind: "ticket", id: "OPS-7", key: "OPS-7", title: "Rotate keys", isDone: false, url: "", repository: "" },
				{ kind: "project", id: "p-day", key: "", title: "Day", isDone: false, url: "", repository: "", tickets: [{ id: "ENG-1", key: "ENG-1", title: "Agree the scope", isDone: true }] },
			],
		});
		expect(index.prefixes).toEqual(["OPS", "ENG"]);
		expect(index.projectOf("ENG-1")?.name).toBe("Day");
		expect(index.projectOf("OPS-7")).toBeNull();
	});

	test("nothing published is no projects", () => {
		const index = projectIndexOf(NO_ITEMS);
		expect(index.prefixes).toEqual([]);
		expect(ticketKeyOf(index.prefixes, "brian/eng-1-scope")).toBeNull();
	});
});

describe("builtTicketsOf", () => {
	const built: Items = {
		source: "Linear · ENG",
		publishedAt: 0,
		items: [
			{ kind: "ticket", id: "eng-5", key: "eng-5", title: "Namer", isDone: false, url: "", repository: "monorepo", prs: [212, 215] },
			{ kind: "ticket", id: "ENG-6", key: "ENG-6", title: "Elsewhere", isDone: false, url: "", repository: "tend", prs: [300] },
			{ kind: "ticket", id: "ENG-7", key: "ENG-7", title: "Nowhere", isDone: false, url: "", repository: "", prs: [400] },
		],
	};

	test("names the ticket whose builder opened the PR in that repository, upper-cased", () => {
		const ticketOf = builtTicketsOf(built, "monorepo");
		expect(ticketOf(212)).toBe("ENG-5");
		expect(ticketOf(215)).toBe("ENG-5");
		expect(ticketOf(300)).toBeNull();
		expect(ticketOf(400)).toBeNull();
	});

	test("survives publishing; nothing published names nothing", () => {
		expect(builtTicketsOf(decodeItems(JSON.parse(JSON.stringify(encodeItems(built)))), "tend")(300)).toBe("ENG-6");
		expect(builtTicketsOf(NO_ITEMS, "monorepo")(212)).toBeNull();
		expect(builtTicketsOf(built, "")(400)).toBeNull();
	});
});

describe("inboxOf", () => {
	test("tiers run needs, running, idle; cells follow the index; the project-less cell is last", () => {
		const rows = [
			row("idle-loose", "idle"),
			row("run-inbox", "running", "ENG-3"),
			row("needs-loose", "needs"),
			row("needs-inbox", "needs", "ENG-4"),
			row("needs-namer", "needs", "ENG-1"),
			row("needs-unknown", "needs", "ENG-99"),
		];
		expect(shape(rows)).toEqual([
			{ attention: "needs", count: 4, cells: [
				{ project: "Worker namer", headed: false, rows: ["needs-namer"] },
				{ project: "Inbox", headed: false, rows: ["needs-inbox"] },
				{ project: null, headed: false, rows: ["needs-loose", "needs-unknown"] },
			] },
			{ attention: "running", count: 1, cells: [{ project: "Inbox", headed: false, rows: ["run-inbox"] }] },
			{ attention: "idle", count: 1, cells: [{ project: null, headed: false, rows: ["idle-loose"] }] },
		]);
	});

	test("a cell is headed only at two rows or more, and orders by the station's rule", () => {
		const rows = [row("later", "needs", "ENG-1", 9), row("sooner", "needs", "ENG-2", 1), row("alone", "needs", "ENG-3")];
		expect(shape(rows)[0]!.cells).toEqual([
			{ project: "Worker namer", headed: true, rows: ["sooner", "later"] },
			{ project: "Inbox", headed: false, rows: ["alone"] },
		]);
	});

	test("a tree files whole by its most urgent member, under its root's ticket", () => {
		const stack = row("root", "idle", "ENG-3", 0, [row("child", "running", "ENG-1", 0, [row("grandchild", "needs", "ENG-1")])]);
		const inbox = inboxOf([stack], filingOf());
		expect(inbox.flat).toEqual([{ item: stack, attention: "needs", ticket: "ENG-3", project: { id: "p-inbox", name: "Inbox" } }]);
	});

	test("with no projects every row is a project-less cell", () => {
		expect(shape([row("a", "needs", "ENG-1"), row("b", "needs", "ENG-3")], NO_PROJECTS)).toEqual([
			{ attention: "needs", count: 2, cells: [{ project: null, headed: false, rows: ["a", "b"] }] },
		]);
	});
});

describe("navigationOf", () => {
	const seedOf = ({ item }: { item: Row }) => ({ id: item.id, title: item.id, target: { desk: `pr:${item.id}` } });
	const navigation = (rows: readonly Row[]) =>
		navigationOf(inboxOf(rows, filingOf()), seedOf, (project, first) => ({ desk: `project:${project.id}:${first.id}` }));

	test("shows needs and running only, in their life states", () => {
		expect(navigation([row("a", "needs"), row("b", "running"), row("c", "idle")])).toEqual([
			{ id: "a", title: "a", state: "needs", target: { desk: "pr:a" } },
			{ id: "b", title: "b", state: "working", target: { desk: "pr:b" } },
		]);
	});

	test("a project row stands over two shown rows, in its most urgent child's state", () => {
		const rows = [row("a", "running", "ENG-1"), row("b", "needs", "ENG-2"), row("c", "idle", "ENG-1"), row("d", "running", "ENG-3"), row("e", "idle", "ENG-4")];
		expect(navigation(rows)).toEqual([
			{ id: "project:p-namer", title: "Worker namer", state: "needs", target: { desk: "project:p-namer:b" } },
			{ id: "b", title: "b", state: "needs", target: { desk: "pr:b" }, parent: "project:p-namer" },
			{ id: "a", title: "a", state: "working", target: { desk: "pr:a" }, parent: "project:p-namer" },
			{ id: "d", title: "d", state: "working", target: { desk: "pr:d" } },
		]);
	});

	test("a tree's other members never get a project row", () => {
		const supervisor = row("supervisor", "running", "ENG-1", 0, [row("helper", "needs", "ENG-2")]);
		const rows = navigation([supervisor, row("other", "running", "ENG-2")]);
		expect(rows.map((shown) => [shown.id, "parent" in shown ? shown.parent : null])).toEqual([
			["project:p-namer", null],
			["supervisor", "project:p-namer"],
			["other", "project:p-namer"],
		]);
	});

	test("a station's own state wins over its attention's", () => {
		const rows = navigationOf(inboxOf([row("a", "needs")], filingOf()), ({ item }) => ({ id: item.id, title: item.id, state: "broken", target: { session: item.id } }), () => ({ desk: "none" }));
		expect(rows).toEqual([{ id: "a", title: "a", state: "broken", target: { session: "a" } }]);
	});
});
