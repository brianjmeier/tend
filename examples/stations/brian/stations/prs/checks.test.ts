/**
 * The PR monitor: the station's own tick reads a PR's checks while it keeps a
 * conversation, publishes them into the draw with the merge and the queue
 * the store already read, and takes an older station's `pr-checks` card off
 * each conversation's board once — it draws nothing on a board itself.
 * Phrased over the world and the running station.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { tendOf, type Tend } from "./testing/tend";
import { headOf, ME, type World, type WorldPull } from "./testing/world";

const stands: Tend[] = [];
afterEach(() => {
	for (const tend of stands.splice(0)) tend.dispose();
});
const standing = async (world: World): Promise<Tend> => {
	const tend = await tendOf(world);
	stands.push(tend);
	return tend;
};

const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", ...over });
const withConversation = (number: number, over: Partial<WorldPull> = {}): WorldPull =>
	mine(number, { remembered: { session: { id: `author-${number}`, state: "resting", role: "fix" } }, ...over });

describe("the monitor's reading in the draw", () => {
	test("a PR with a conversation is read live: its checks at the head, when, and the merge and the queue the store read", async () => {
		const tend = await standing({ prs: [withConversation(7)] });

		await tend.tick();

		expect(tend.readings()[7]).toEqual({
			checks: { kind: "live", at: tend.now(), checks: { head: headOf(7), passed: 2, failing: [], pending: 0, skipped: 0 } },
			base: "main",
			hasConflicts: false,
			queue: { kind: "none" },
		});
	});

	test("the reading follows the checks as they move, naming a red one", async () => {
		const tend = await standing({ prs: [withConversation(7, { ci: "running" })] });
		await tend.tick();
		expect(tend.readings()[7]!.checks).toMatchObject({ kind: "live", checks: { passed: 1, pending: 1 } });

		tend.github(7, { ci: "failing", failingChecks: ["unit"] });
		await tend.tick();

		expect(tend.readings()[7]!.checks).toEqual({ kind: "live", at: tend.now(), checks: { head: headOf(7), passed: 1, failing: ["unit"], pending: 0, skipped: 0 } });
	});

	test("settled checks are not read again on every tick", async () => {
		const tend = await standing({ prs: [withConversation(7)] });
		await tend.tick();

		await tend.tick();

		expect(tend.checksReads()).toBe(1);
	});

	test("a move in the merge or the queue reaches the reading though the checks have settled, at no extra read", async () => {
		const tend = await standing({ prs: [withConversation(7)] });
		await tend.tick();

		tend.github(7, { isQueued: true, queuePosition: 3 });
		await tend.tick();
		expect(tend.readings()[7]).toMatchObject({ queue: { kind: "queued", position: 3 } });

		tend.github(7, { isQueued: false, dequeuedReason: "CI failed in the queue", hasConflicts: true });
		await tend.tick();
		expect(tend.readings()[7]).toMatchObject({ hasConflicts: true, queue: { kind: "removed", reason: "CI failed in the queue" } });
		expect(tend.checksReads()).toBe(1);
	});

	test("a PR with no conversation costs no read: its reading has no checks of the monitor's, and the store's merge and queue", async () => {
		const tend = await standing({ prs: [mine(8, { hasConflicts: true })] });

		await tend.tick();

		expect(tend.checksReads()).toBe(0);
		expect(tend.readings()[8]).toEqual({ checks: { kind: "unread" }, base: "main", hasConflicts: true, queue: { kind: "none" } });
	});

	test("an archived conversation is not read for", async () => {
		const tend = await standing({ prs: [mine(9, { remembered: { session: { id: "author-9", state: "archived", role: "fix" } } })] });

		await tend.tick();

		expect(tend.checksReads()).toBe(0);
		expect(tend.readings()[9]!.checks).toEqual({ kind: "unread" });
	});
});

describe("the board is the agent's", () => {
	test("the monitor draws nothing on a conversation's board", async () => {
		const tend = await standing({ prs: [withConversation(7, { ci: "failing", failingChecks: ["unit"] })] });

		await tend.tick();
		await tend.tick();

		expect(tend.boardPatches()).toEqual([]);
		expect(tend.prBoardOf("author-7")).toEqual([]);
	});

	test("an older station's `pr-checks` card is taken off once; the drawing stays, and a card drawn after is left alone", async () => {
		const tend = await standing({ prs: [withConversation(7)] });
		const note = { id: "held-why", kind: "text", x: 0, y: 0, text: "Why it did not land" } as const;
		const card = { id: "pr-checks", kind: "html", x: 640, y: 0, w: 720, h: 228, html: "<div>live · PR state</div>" } as const;
		tend.drawOnPrBoard("author-7", [note, card]);

		await tend.tick();
		expect(tend.prBoardOf("author-7")).toEqual([note]);
		expect(tend.boardPatches()).toEqual([{ session: "author-7", board: "pr", ops: [{ op: "remove", id: "pr-checks" }] }]);

		tend.drawOnPrBoard("author-7", [note, card]);
		await tend.tick();
		expect(tend.prBoardOf("author-7")).toEqual([note, card]);
		expect(tend.boardPatches()).toHaveLength(1);
		expect(tend.monitorFailures()).toEqual([]);
	});
});
