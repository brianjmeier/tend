/**
 * The checks widget the station keeps on each PR conversation's board: placed
 * by the station's own tick, refreshed as the checks move, never on a PR that
 * keeps no conversation. Phrased over the world and the running station.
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
