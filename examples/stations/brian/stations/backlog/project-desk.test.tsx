import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "../../../../../packages/renderer/test-support/render";
import { TendViewProvider, TimersContext, type KitTimers, type TendViewRuntime } from "tend/kit";

import { setScreenWidth } from "../../testing/test-dom";
import { Desk } from "./region";
import type { BacklogDrawLike } from "./presentation";
import { drawOf } from "./testing/board";
import { NOW } from "./testing/world";

afterEach(() => { cleanup(); setScreenWidth(1440); });

const PROJECT_REF = { kind: "project", id: "p1", target: { station: "backlog", desk: "project:p1" } };
const LEAD_REFS = [PROJECT_REF, { kind: "project-lead", id: "p1", target: { station: "backlog", desk: "project:p1" } }];
const leadSession = {
	id: "lead-p1", callsign: "still-heron", identityRevision: 0, displayName: "Lead · Deadlines", refs: LEAD_REFS, alive: true, machine: "m", terminal: "zellij",
	mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
};

const QUIET: KitTimers = { now: () => Date.parse(NOW), setTimeout: () => null, clearTimeout: () => {} };

const drawWith = (leads: Readonly<Record<string, string>>): BacklogDrawLike => ({
	...drawOf({ now: NOW, tickets: [{ id: "THE-1", title: "Read this ticket", status: "backlog" }] }),
	projects: [{ id: "p1", name: "Deadlines" }],
	leads,
});

const runtimeOf = (draw: BacklogDrawLike, sessions: readonly object[]): TendViewRuntime => ({
	station: { id: "backlog", title: "Backlog", updatedRevision: 0, draw, view: null, sessions, frame: null } as unknown as TendViewRuntime["station"],
	titleId: "backlog-title", now: Date.parse(NOW),
});

const mount = (draw: BacklogDrawLike, sessions: readonly object[] = []) => {
	const asked: [string, object][] = [];
	const mounts: string[] = [];
	const dispatch = async (action: string, input: object) => {
		asked.push([action, input]);
		return { sessionId: "lead-new" };
	};
	const stage = { key: "project:p1", open: () => {}, close: () => {}, openSession: () => {} };
	const Conversation = ({ sessionId }: { readonly sessionId: string }) => {
		if (!mounts.includes(sessionId)) mounts.push(sessionId);
		return <div data-conversation={sessionId} />;
	};
	const tree = (drawn: BacklogDrawLike, standing: readonly object[]) => (
		<TimersContext.Provider value={QUIET}>
			<TendViewProvider runtime={runtimeOf(drawn, standing)}>
				<Desk draw={drawn} sessions={[]} frame={null} dispatch={dispatch} stage={stage} staged="project:p1" Conversation={Conversation} />
			</TendViewProvider>
		</TimersContext.Provider>
	);
	const view = render(tree(draw, sessions));
	return { view, asked, mounts, again: (drawn: BacklogDrawLike, standing: readonly object[]) => view.rerender(tree(drawn, standing)) };
};

const settled = () => act(async () => { await Promise.resolve(); });

test("the project desk is the lead's desk alone, full width: its conversation, and nothing of tickets, sessions or mail beside it", async () => {
	const { view, asked } = mount(drawWith({ p1: "lead-p1" }), [leadSession]);
	await settled();
	expect(view.container.querySelector("[data-project-lead='standing'] [data-conversation]")?.getAttribute("data-conversation")).toBe("lead-p1");
	expect(view.container.querySelector("[data-project-tickets], [data-project-thread], [data-facts], [data-ticket], [data-work]")).toBeNull();
	expect(view.container.querySelector(".w-\\[800px\\]")).toBeNull();
	expect(asked).toEqual([]);
});

test("while the station view briefly lacks the lead, its conversation stays mounted: the lead stands as long as the station names it", async () => {
	const { view, mounts, again } = mount(drawWith({ p1: "lead-p1" }), [leadSession]);
	await settled();
	const first = view.container.querySelector("[data-conversation='lead-p1']");
	again(drawWith({ p1: "lead-p1" }), []);
	await settled();
	again(drawWith({ p1: "lead-p1" }), [leadSession]);
	await settled();
	expect(view.container.querySelector("[data-conversation='lead-p1']")).toBe(first);
	expect(view.container.querySelector("textarea")).toBeNull();
	expect(mounts).toEqual(["lead-p1"]);
});

test("with no lead standing, the desk offers Brian's words to the project's lead; sending them asks Backlog for it and its conversation opens in place, and no press starts, wakes or proposes work", async () => {
	const { view, asked } = mount(drawWith({}));
	await settled();
	const slot = view.container.querySelector("[data-project-lead]") as HTMLElement;
	expect(slot.getAttribute("data-project-lead")).toBe("none");
	expect(slot.querySelector("[data-conversation]")).toBeNull();
	const presses = [...view.container.querySelectorAll("button")].map((button) => button.textContent?.trim() || button.getAttribute("aria-label") || "");
	expect(presses.filter((label) => /^(start|wake|finish|spec|next|pick)\b/i.test(label))).toEqual([]);
	const ask = within(slot).getByRole("button", { name: "Ask" }) as HTMLButtonElement;
	expect(ask.disabled).toBe(true);
	fireEvent.input(within(slot).getByPlaceholderText("Ask the lead about Deadlines"), { target: { value: "Is anything blocked by the review on THE-3?" } });
	fireEvent.click(ask);
	await settled();
	expect(asked).toEqual([["projectLead", { project: "p1", words: "Is anything blocked by the review on THE-3?" }]]);
	expect(view.container.querySelector("[data-project-lead] [data-conversation]")?.getAttribute("data-conversation")).toBe("lead-new");
});

test("Enter sends Brian's words to the lead, and an Enter that ends an IME composition does not", async () => {
	const { view, asked } = mount(drawWith({}));
	await settled();
	const field = within(view.container.querySelector("[data-project-lead]") as HTMLElement).getByPlaceholderText("Ask the lead about Deadlines");
	fireEvent.input(field, { target: { value: "締め切りは？" } });
	fireEvent.keyDown(field, { key: "Enter", isComposing: true });
	await settled();
	expect(asked).toEqual([]);
	fireEvent.keyDown(field, { key: "Enter" });
	await settled();
	expect(asked).toEqual([["projectLead", { project: "p1", words: "締め切りは？" }]]);
});

test("a draw from before the station named its leads offers the composer, and the desk's filter press opens Backlog's filters on this project", async () => {
	const { leads: _, ...older } = drawWith({});
	const opened: string[] = [];
	const view = render(
		<TimersContext.Provider value={QUIET}>
			<TendViewProvider runtime={runtimeOf(older, [])}>
				<Desk draw={older} sessions={[]} frame={null} dispatch={async () => ({})} stage={{ key: "project:p1", open: (key: string) => { opened.push(key); }, close: () => {} }} staged="project:p1" Conversation={() => null} />
			</TendViewProvider>
		</TimersContext.Provider>,
	);
	await settled();
	expect(view.container.querySelector("[data-project-lead='none'] textarea")).not.toBeNull();
	fireEvent.click(view.getByRole("button", { name: "Filter Backlog by Deadlines" }));
	expect(opened).toEqual(["filters?project=p1"]);
});
