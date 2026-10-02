/**
 * The checks widget the station keeps on each PR conversation's board: placed
 * by the station's own tick, refreshed as the checks move, never on a PR that
 * keeps no conversation. Phrased over the world and the running station.
 */

import { afterEach, describe, expect, test } from "bun:test";

import { renderHeld } from "./checks";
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

describe("the checks widget", () => {
	test("a PR with a conversation gets the widget on that conversation's PR board, saying its checks, head and freshness", async () => {
		const tend = await standing({ prs: [withConversation(7)] });

		await tend.tick();

		const [widget, ...others] = tend.widgetsOn("author-7");
		expect(others).toEqual([]);
		expect(widget!.id).toBe("pr-checks");
		expect(widget!.html).toContain("green");
		expect(widget!.html).toContain("2 passed");
		expect(widget!.html).toContain(`head ${headOf(7).slice(0, 7)}`);
		expect(widget!.html).toContain("live · PR checks · updated 12:04 UTC");
	});

	test("the card wears the board's own state colours, handed in as --tend-board-*, and no colour of its own", async () => {
		const tend = await standing({ prs: [withConversation(7, { ci: "running" }), withConversation(8, { ci: "failing", failingChecks: ["unit"] })] });

		await tend.tick();

		const running = tend.widgetsOn("author-7")[0]!.html;
		expect(running).toContain("background:var(--tend-board-amber)");
		expect(running).toContain("background:var(--tend-board-green)");
		const failing = tend.widgetsOn("author-8")[0]!.html;
		expect(failing).toContain("background:var(--tend-board-brick)");
		for (const html of [running, failing]) expect(html).not.toMatch(/(?:background|color|fill|stroke)[^;"]*#[0-9a-f]{3,8}/i);
	});

	test("the PR board the widget starts is named for the pull request", async () => {
		const tend = await standing({ prs: [withConversation(7)] });

		await tend.tick();

		expect(tend.prBoardNameOf("author-7")).toBe("Pull request #7");
	});

	test("the widget follows the checks as they move", async () => {
		const tend = await standing({ prs: [withConversation(7, { ci: "running" })] });
		await tend.tick();
		expect(tend.widgetsOn("author-7")[0]!.html).toContain("1 running · 1 passed");

		tend.github(7, { ci: "failing", failingChecks: ["unit"] });
		await tend.tick();

		const { html } = tend.widgetsOn("author-7")[0]!;
		expect(html).toContain("red");
		expect(html).toContain("1 failed · 1 passed");
		expect(html).toContain("updated 12:08 UTC");
	});

	test("settled checks are not read again on every tick", async () => {
		const tend = await standing({ prs: [withConversation(7)] });
		await tend.tick();

		await tend.tick();

		expect(tend.checksReads()).toBe(1);
	});

	test("a PR with no conversation gets no widget and costs no read", async () => {
		const tend = await standing({ prs: [mine(8)] });

		await tend.tick();

		expect(tend.checksReads()).toBe(0);
	});

	test("an archived conversation is left alone", async () => {
		const tend = await standing({ prs: [mine(9, { remembered: { session: { id: "author-9", state: "archived", role: "fix" } } })] });

		await tend.tick();

		expect(tend.widgetsOn("author-9")).toEqual([]);
		expect(tend.checksReads()).toBe(0);
	});
});

const heldReview = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({
	number,
	ci: "running",
	remembered: { session: { id: `reviewer-${number}`, state: "resting", role: "review" }, draft: { event: "APPROVE", why: "19 checks still running at filing", heldFor: ["ci-pending"] } },
	...over,
});

describe("the PR-state widget on a held PR", () => {
	test("a held PR's conversation gets the PR-state card as wide as a board section: its number and head, the call, the gates, the checks, the merge and the queue", async () => {
		const tend = await standing({ prs: [heldReview(7)] });

		await tend.tick();

		const [widget, ...others] = tend.widgetsOn("reviewer-7");
		expect(others).toEqual([]);
		expect(widget).toMatchObject({ id: "pr-checks", w: 720, h: 228 });
		const { html } = widget!;
		expect(html).toContain(`#7 · head ${headOf(7).slice(0, 7)}`);
		expect(html).toContain("Nothing needed · you can step in");
		expect(html).toContain("CI · running");
		expect(html).toContain("Rebase · ");
		expect(html).toContain("Merge · auto merge off");
		expect(html).toContain("held for · CI has not finished at this head");
		expect(html).toContain("1 running · 1 passed");
		expect(html).toContain("no conflicts with main");
		expect(html).toContain("not queued");
		expect(html).toContain("live · PR state · updated 12:04 UTC");
		expect(html).not.toMatch(/(?:background|color|fill|stroke|border)[^;"]*#[0-9a-f]{3,8}/i);
	});

	test("a PR with no call on its desk keeps the small checks card", async () => {
		const tend = await standing({ prs: [withConversation(8), heldReview(7)] });

		await tend.tick();

		const [widget] = tend.widgetsOn("author-8");
		expect(widget).toMatchObject({ id: "pr-checks", w: 260, h: 132 });
		expect(widget!.html).toContain("live · PR checks");
		expect(widget!.html).not.toContain("Merge queue");
	});

	test("red CI names the failing check and marks the CI gate as the one holding", async () => {
		const tend = await standing({ prs: [heldReview(7, { ci: "failing", failingChecks: ["unit"] })] });

		await tend.tick();

		const { html } = tend.widgetsOn("reviewer-7")[0]!;
		expect(html).toContain("unit failed");
		expect(html).toContain("CI · ✕ failing");
		expect(html).toContain("border:1px solid var(--tend-board-brick);font-weight:600");
	});

	test("the merge queue's position, the reason it dropped the PR, and a conflict are said", async () => {
		const tend = await standing({ prs: [
			heldReview(7, { ci: "green", isQueued: true, queuePosition: 2 }),
			heldReview(8, { ci: "green", dequeuedReason: "CI failed in the queue" }),
			heldReview(9, { ci: "green", hasConflicts: true }),
		] });

		await tend.tick();

		expect(tend.widgetsOn("reviewer-7")[0]!.html).toContain("queued · position 2");
		expect(tend.widgetsOn("reviewer-8")[0]!.html).toContain("removed · CI failed in the queue");
		expect(tend.widgetsOn("reviewer-9")[0]!.html).toContain("conflicts with main");
	});

	test("a move in the merge or the queue redraws the card though its checks have settled", async () => {
		const tend = await standing({ prs: [heldReview(7, { ci: "green" })] });
		await tend.tick();
		await tend.tick();
		expect(tend.checksReads()).toBe(1);
		expect(tend.widgetsOn("reviewer-7")[0]!.html).toContain("not queued");

		tend.github(7, { isQueued: true, queuePosition: 3 });
		await tend.tick();
		expect(tend.widgetsOn("reviewer-7")[0]!.html).toContain("queued · position 3");

		tend.github(7, { isQueued: false, dequeuedReason: "CI failed in the queue" });
		await tend.tick();
		expect(tend.widgetsOn("reviewer-7")[0]!.html).toContain("removed · CI failed in the queue");

		tend.github(7, { dequeuedReason: undefined, hasConflicts: true });
		await tend.tick();
		const { html } = tend.widgetsOn("reviewer-7")[0]!;
		expect(html).toContain("conflicts with main");
		expect(html).toContain("updated 12:20 UTC");
	});

	test("a long gate value is cut with an ellipsis inside its chip, the whole of it in the chip's title, and the chips wrap inside the card", () => {
		const branch = "shaochong/the-5596-weekly-security-audit-of-every-dependency-in-the-monorepo";
		const html = renderHeld({
			checks: { head: headOf(7), passed: 2, failing: [], pending: 0, skipped: 0 },
			state: { number: 7, base: "main", call: "Nothing needed", heldFor: [], hasConflicts: false, review: "review required", queue: { kind: "none" }, gates: [
				{ id: "review", tone: "warn", facts: ["asked @REDDITARUN", "Global reviewers"] },
				{ id: "rebase", tone: "ok", facts: [branch] },
			] },
		});

		expect(html).toContain(`title="Rebase · ${branch}"`);
		expect(html).toContain('title="Review · asked @REDDITARUN · Global reviewers"');
		expect(html).toContain(`max-width:100%;padding:2px 8px`);
		expect(html).toContain(`<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Rebase · ${branch}</span>`);
		expect(html).toContain('<div style="display:flex;flex-wrap:wrap;gap:6px;min-width:0;max-width:100%">');
		expect(html).not.toMatch(/(?:background|color|fill|stroke|border)[^;"]*#[0-9a-f]{3,8}/i);
	});
});
