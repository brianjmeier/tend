/**
 * Proposals stack on a ticket (DAY-03 ruling 2): the desk draws each one
 * waiting — the lane's held spec, then every held write — with its own Post
 * and Discard, dispatched by the proposal's id.
 */

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "../../../../../packages/renderer/test-support/render";

import { TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit";

import { Desk } from "./tend.view";
import { drawOf } from "./testing/board";
import { NOW, type World } from "./testing/world";
import type { BacklogDrawLike } from "./presentation";

afterEach(() => { cleanup(); });

const world: World = { tickets: [{ id: "THE-2", title: "Deadline digest", status: "backlog", remembered: { draft: { body: "## Spec\nDigest it." } } }] };

const withStack = (draw: BacklogDrawLike): BacklogDrawLike => ({
	...draw,
	rows: draw.rows.map((row) => ({ ...row, stacked: [
		{ stackId: "p1", kind: "create", tickets: [{ title: "Daily digest", body: "" }, { title: "Weekly digest", body: "" }], why: "two PRs" },
		{ stackId: "p2", kind: "update", id: "THE-2", patch: { assignee: "u-alan" }, why: "Alan takes it, said in grooming" },
	] })),
});

test("each waiting proposal is its own card, and its Post and Discard name it", async () => {
	const dispatched: { action: string; input: unknown }[] = [];
	const draw = withStack(drawOf(world));
	const stage: RegionStage = { key: "THE-2", open: () => {}, close: () => {} };
	const runtime = { station: { id: "backlog", title: "Backlog", updatedRevision: 0, draw, view: null, pendingVersion: null, sessions: [], frame: null }, titleId: "t", now: Date.parse(NOW) } as unknown as TendViewRuntime;
	const view = render(
		<TendViewProvider runtime={runtime}>
			<Desk draw={draw} sessions={[]} frame={null} dispatch={async (action, input) => { dispatched.push({ action, input }); return {}; }} stage={stage} staged="THE-2" Conversation={() => null} />
		</TendViewProvider>,
	);
	const cards = [...view.container.querySelectorAll("[data-draft]")].map((card) => card.getAttribute("data-proposal"));
	expect(cards).toEqual(["draft", "p1", "p2"]);
	const reassign = view.container.querySelector("[data-proposal='p2']") as HTMLElement;
	fireEvent.click(within(reassign).getByRole("button", { name: /Post/ }));
	const split = view.container.querySelector("[data-proposal='p1']") as HTMLElement;
	fireEvent.click(within(split).getByRole("button", { name: /Discard/ }));
	await new Promise((resolve) => setTimeout(resolve, 0));
	expect(dispatched.filter((each) => each.action !== "refresh")).toEqual([{ action: "post", input: { id: "THE-2", proposal: "p2" } }, { action: "discard", input: { id: "THE-2", proposal: "p1" } }]);
});
