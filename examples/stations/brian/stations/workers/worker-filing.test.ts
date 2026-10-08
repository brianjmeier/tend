import { describe, expect, test } from "bun:test";

import { NO_PROJECTS, projectIndexOf } from "./lib/inbox";
import type { Items } from "./lib/item-shapes";
import { workerTicketOf, workersFiled } from "./worker-filing";

const PREFIXES = ["ENG"];
const onBranch = (branch: string) => ({ mode: "isolated" as const, cwd: "/clones/x", repository: "tend", branch });

describe("workerTicketOf", () => {
	test("a Backlog-born builder files by its launch ref, though its branch is the default one", () => {
		expect(workerTicketOf(PREFIXES, { launchTicket: "ENG-1", workspace: onBranch("main"), goal: "Build ticket ENG-1" })).toBe("ENG-1");
	});
	test("a clone on a ticket branch files by its branch, over what the namer read", () => {
		expect(workerTicketOf(PREFIXES, { workspace: onBranch("brian/eng-4932-shared-inbox"), ticket: "ENG-12", goal: "Shared inbox" })).toBe("ENG-4932");
	});
	test("with refs and branch silent the namer's ticket stands, and only then the goal", () => {
		expect(workerTicketOf(PREFIXES, { workspace: onBranch("main"), ticket: "ENG-12", goal: "Fix ENG-80" })).toBe("ENG-12");
		expect(workerTicketOf(PREFIXES, { workspace: { mode: "conversation" }, goal: "Fix ENG-80 today" })).toBe("ENG-80");
	});
	test("without a known prefix nothing in the branch or goal is a ticket", () => {
		expect(workerTicketOf([], { workspace: onBranch("brian/eng-4932-x"), goal: "Bump UTF-8 handling for GPT-5" })).toBeNull();
	});
});

describe("workersFiled", () => {
	const items: Items = {
		source: "Linear · ENG",
		publishedAt: 0,
		items: [],
		index: { prefixes: ["ENG"], projects: [{ id: "p-namer", name: "Namer" }, { id: "p-inbox", name: "Inbox" }, { id: "p-quiet", name: "Quiet" }], tickets: [{ key: "ENG-1", project: "p-inbox" }, { key: "ENG-2", project: "p-namer" }] },
	};

	test("each Worker and loose session files by slot; only projects some row names are listed, in the index's order", () => {
		const filed = workersFiled(
			[
				{ slot: "w-inbox", launchTicket: "ENG-1", goal: "Build" },
				{ slot: "w-orphan", goal: "Fix ENG-77" },
				{ slot: "w-none", goal: "Look around" },
			],
			[{ id: "s-loose", displayName: "ENG-2 Name the ticket" }],
			projectIndexOf(items),
		);
		expect(filed).toEqual({
			filed: {
				"w-inbox": { ticket: "ENG-1", project: { id: "p-inbox", name: "Inbox" } },
				"w-orphan": { ticket: "ENG-77" },
				"session:s-loose": { ticket: "ENG-2", project: { id: "p-namer", name: "Namer" } },
			},
			projects: [{ id: "p-namer", name: "Namer" }, { id: "p-inbox", name: "Inbox" }],
		});
	});

	test("with no index a ref still names the ticket and nothing has a project", () => {
		expect(workersFiled([{ slot: "w", launchTicket: "ENG-1", goal: "Fix ENG-2" }], [], NO_PROJECTS)).toEqual({ filed: { w: { ticket: "ENG-1" } }, projects: [] });
	});
});
