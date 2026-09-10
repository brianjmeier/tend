/**
 * This context's desks are keyed by PR number, and every way into a session
 * opens a desk now (DK-09) — so its `Desk` must tell a key that names a
 * worker from one that names a pull request, and answer the first with that
 * worker's conversation instead of staging a PR that does not exist.
 */

import "../../lib/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { sessionKey, TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit";

import { Desk } from "./tend.view";

afterEach(cleanup);

type Session = TendViewRuntime["context"]["sessions"][number];
const lane: Session = {
	id: "w-lane",
	displayName: "#3075 · fixing the registry",
	alive: true,
	machine: "dev-brian",
	terminal: "zellij",
	mail: { revision: 0, count: 0 },
	card: { context: null, agent: null },
	conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
} as unknown as Session;

const runtime: TendViewRuntime = {
	context: { id: "prs", title: "Pull requests", updatedRevision: 0, draw: null, view: null, pendingVersion: null, sessions: [lane], frame: null } as unknown as TendViewRuntime["context"],
	titleId: "prs-title",
};

const closed: string[] = [];
const stage: RegionStage = { key: null, open: () => {}, close: () => closed.push("closed") };

function FakeConversation({ sessionId }: { readonly sessionId: string }) {
	return <div data-conversation={sessionId} />;
}

type DeskArgs = Parameters<typeof Desk>[0]
const deskProps = (staged: string): DeskArgs => ({
	draw: null,
	sessions: [lane],
	frame: null,
	dispatch: async () => ({}),
	stage,
	staged,
	Conversation: FakeConversation,
} as unknown as DeskArgs);

describe("the Pull requests desk", () => {
	test("a key that names a session is that worker's conversation, not a PR that does not exist", () => {
		const view = render(
			<TendViewProvider runtime={runtime}>
				<Desk {...deskProps(sessionKey(lane.id))} />
			</TendViewProvider>,
		);
		expect(view.container.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe(lane.id);
		expect(view.queryByText(/is not on the board/)).toBeNull();
	});

	test("a key that names a session the context no longer holds says so, with the way back", () => {
		const view = render(
			<TendViewProvider runtime={runtime}>
				<Desk {...deskProps(sessionKey("w-gone"))} />
			</TendViewProvider>,
		);
		expect(view.getByText("This worker is no longer on the board")).toBeDefined();
		expect(view.container.querySelector("[data-conversation]")).toBeNull();
	});
});
