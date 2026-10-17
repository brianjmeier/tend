import { describe, expect, test } from "bun:test";

import { NO_PROJECTS, projectIndexOf, ticketKeysAmong } from "./lib/projects";
import type { Items } from "./lib/item-shapes";
import { workerTicketOf, workersFiled } from "./worker-filing";

const KEYS = ticketKeysAmong(["THE"]);
const onBranch = (branch: string) => ({ mode: "isolated" as const, cwd: "/clones/x", repository: "tend", branch });

describe("workerTicketOf", () => {
	test("a Backlog-born builder files by its launch ref, though its branch is the default one", () => {
		expect(workerTicketOf(KEYS, { launchTicket: "THE-1", workspace: onBranch("main"), goal: "Build ticket THE-1" })).toBe("THE-1");
	});
	test("a clone on a ticket branch files by its branch, over what the namer read", () => {
		expect(workerTicketOf(KEYS, { workspace: onBranch("brian/the-4932-shared-inbox"), ticket: "THE-12", goal: "Shared inbox" })).toBe("THE-4932");
	});
	test("with refs and branch silent the namer's ticket stands, and only then the goal", () => {
		expect(workerTicketOf(KEYS, { workspace: onBranch("main"), ticket: "THE-12", goal: "Fix THE-80" })).toBe("THE-12");
		expect(workerTicketOf(KEYS, { workspace: { mode: "conversation" }, goal: "Fix THE-80 today" })).toBe("THE-80");
	});
	test("without a known prefix nothing in the branch or goal is a ticket", () => {
		expect(workerTicketOf(ticketKeysAmong([]), { workspace: onBranch("brian/the-4932-x"), goal: "Bump UTF-8 handling for GPT-5" })).toBeNull();
	});
});

describe("workersFiled", () => {
	const items: Items = {
		source: "Linear · ENG",
		publishedAt: 0,
		items: [],
		index: { prefixes: ["THE"], projects: [{ id: "p-namer", name: "Namer" }, { id: "p-inbox", name: "Inbox" }, { id: "p-quiet", name: "Quiet" }], tickets: [{ key: "THE-1", project: "p-inbox" }, { key: "THE-2", project: "p-namer" }] },
	};

	test("a session's project ref files it under that project, over its ticket and with none", () => {
		const filed = workersFiled(
			[{ slot: "w-ref", sessionId: "s-ref", launchTicket: "THE-1", goal: "Build" }, { slot: "w-bare", sessionId: "s-bare", goal: "Look around" }],
			[{ id: "s-ref", refs: [{ kind: "project", id: "p-namer" }] }, { id: "s-bare", refs: [{ kind: "project", id: "p-quiet" }] }, { id: "s-loose", displayName: "Nobody's", refs: [{ kind: "project", id: "p-inbox" }] }],
			projectIndexOf(items),
		);
		expect(filed).toEqual({
			filed: {
				"w-ref": { ticket: "THE-1", project: { id: "p-namer", name: "Namer" } },
				"w-bare": { ticket: null, project: { id: "p-quiet", name: "Quiet" } },
				"session:s-loose": { ticket: null, project: { id: "p-inbox", name: "Inbox" } },
			},
			projects: [{ id: "p-namer", name: "Namer" }, { id: "p-inbox", name: "Inbox" }, { id: "p-quiet", name: "Quiet" }],
		});
	});

	test("each Worker and loose session files by slot; only projects some row names are listed, in the index's order", () => {
		const filed = workersFiled(
			[
				{ slot: "w-inbox", sessionId: "s-inbox", launchTicket: "THE-1", goal: "Build" },
				{ slot: "w-orphan", sessionId: null, goal: "Fix THE-77" },
				{ slot: "w-none", sessionId: null, goal: "Look around" },
			],
			[{ id: "s-inbox", displayName: "worker:w-inbox" }, { id: "s-loose", displayName: "THE-2 Name the ticket" }],
			projectIndexOf(items),
		);
		expect(filed).toEqual({
			filed: {
				"w-inbox": { ticket: "THE-1", project: { id: "p-inbox", name: "Inbox" } },
				"w-orphan": { ticket: "THE-77", project: null },
				"session:s-loose": { ticket: "THE-2", project: { id: "p-namer", name: "Namer" } },
			},
			projects: [{ id: "p-namer", name: "Namer" }, { id: "p-inbox", name: "Inbox" }],
		});
	});

	test("with no index a ref still names the ticket and nothing has a project", () => {
		expect(workersFiled([{ slot: "w", sessionId: null, launchTicket: "THE-1", goal: "Fix THE-2" }], [], NO_PROJECTS)).toEqual({ filed: { w: { ticket: "THE-1", project: null } }, projects: [] });
	});
});
