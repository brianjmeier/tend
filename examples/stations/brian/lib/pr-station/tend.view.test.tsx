
import { openMenu, setScreenWidth } from "../../testing/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { type ReactNode, useEffect } from "react";
import { act, cleanup, fireEvent, render, renderOnIO, waitFor, waitForElementToBeRemoved, within } from "../../../../../packages/renderer/test-support/render";

import { type BoardFocus, sessionKey, TendViewProvider, TimersContext, type RegionStage, type TendViewRuntime } from "tend/kit";
import { manualClock } from "../../../../../packages/kit/test-support/manual-timers";
import { renderOnClock } from "../../../../../packages/kit/test-support/render-on-clock";

import PrsView, { screenOf } from "./region";
import { Desk } from "../../stations/fixers/tend.view";
import { drawOf, pullsOf } from "./testing/board";
import { tendOf } from "./testing/tend";
import { explainPr } from "./policy";
import { ALL_LANES as lanes } from "./second-pass";
import { emptyLedger } from "../rules-engine";
import { DEV, ME, NOW, type World, type WorldPull } from "./testing/world";
import type { PrsDraw } from "./station";
import type { Row } from "./view";
import { nodesOf } from "./page";
import type { Attention } from "../inbox";

afterEach(() => { cleanup(); window.localStorage.clear(); });

type Session = TendViewRuntime["station"]["sessions"][number];
const lane: Session = {
	id: "w-lane",
	displayName: "#3300 · fixing the registry",
	alive: true,
	machine: "dev-example",
	terminal: "zellij",
	mail: { revision: 0, count: 0 },
	card: { station: null, agent: null },
	conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
} as unknown as Session;

const runtime: TendViewRuntime = {
	station: { id: "fixers", title: "Pull requests", updatedRevision: 0, draw: null, view: null, sessions: [lane], frame: null } as unknown as TendViewRuntime["station"],
	titleId: "prs-title",
	now: 0,
};

const closed: string[] = [];
const stage: RegionStage = { key: null, open: () => {}, close: () => closed.push("closed") };

function FakeConversation({ sessionId, head }: { readonly sessionId: string; readonly head?: ReactNode }) {
	return <div data-conversation={sessionId}>{head === undefined ? null : <div data-conversation-head="">{head}</div>}</div>;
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

	test("a key that names a session the station no longer holds says so, with the way back", () => {
		const view = render(
			<TendViewProvider runtime={runtime}>
				<Desk {...deskProps(sessionKey("w-gone"))} />
			</TendViewProvider>,
		);
		expect(view.getByText("This worker is no longer on the board")).toBeDefined();
		expect(view.container.querySelector("[data-conversation]")).toBeNull();
	});
});


const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", waitingHours: number, ...over });
const asked3473: WorldPull = { number: 3473, requestedReviewers: [ME], waitingHours: 3473 };
const world: World = {
	now: NOW,
	prs: [
		asked3473,
		{ number: 3394, requestedReviewers: [ME], myReviewAt: "a".repeat(40), head: "b".repeat(40), waitingHours: 3394 },
		{ number: 3303, isApprovalShort: true, waitingHours: 3303 },
		{ number: 3220, requestedReviewers: ["reviewer-beta"], ci: "running", waitingHours: 3220 },
		{ number: 3467, isApproved: true, waitingHours: 3467 },
		{ number: 10, author: "reviewer-beta", branch: "feat/a", base: "main", ci: "failing", waitingHours: 10 },
		{ number: 11, author: "reviewer-beta", branch: "feat/b", base: "feat/a", requestedReviewers: [ME], waitingHours: 11 },
		mine(3300, { ci: "failing", remembered: { fix: { state: "running", sessionId: lane.id } } }),
	],
};
const draw = drawOf(world);
const prsRuntime: TendViewRuntime = { ...runtime, station: { ...runtime.station, draw } as unknown as TendViewRuntime["station"] };

const pageOf = (drawn: PrsDraw, dispatch: Parameters<typeof PrsView>[0]["dispatch"] = async () => ({})) =>
	render(
		<TendViewProvider runtime={{ ...prsRuntime, station: { ...prsRuntime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
			<PrsView draw={drawn} sessions={[]} frame={null} dispatch={dispatch} stage={stage} />
		</TendViewProvider>,
	);

const tierOf = (view: ReturnType<typeof render>, id: Attention): HTMLElement => view.container.querySelector(`[data-tier="${id}"]`) as HTMLElement;
const headerOf = (view: ReturnType<typeof render>, id: Attention): HTMLElement => tierOf(view, id).querySelector("button[aria-expanded]") as HTMLElement;
const rowsIn = (view: ReturnType<typeof render>, id: Attention): string[] => [...tierOf(view, id).querySelectorAll("[data-pr]")].map((line) => line.getAttribute("data-pr") ?? "");
const factOf = (line: HTMLElement): string | null => line.querySelector("[data-plate-fact]")?.textContent ?? null;

describe("the Pull requests page", () => {
	test("an unreadable prs.json shows the way back instead of the plates, with nothing to press", () => {
		const why = "prs.json was written by an older Tend and carries no rules ledger. Stop its workers in that build, then rename prs.json away and start this one again.";
		const view = pageOf({ ...drawOf({ now: NOW, prs: [] }), unreadable: why });
		expect(view.getByRole("status").textContent).toBe(why);
		expect(view.container.querySelector("[data-tier]")).toBeNull();
		expect(view.queryByRole("button")).toBeNull();
	});

	test("the page prints only populated tiers, each counted by its stacks; Idle folds; Needs you holds the market's asks by wait; each row off a tier's own plate names its plate", () => {
		const view = pageOf(draw);
		expect([...view.container.querySelectorAll("[data-tier]")].map((tier) => tier.getAttribute("data-tier"))).toEqual(["needs", "running", "idle"]);
		expect(view.container.querySelector("[data-plate]")).toBeNull();
		expect(headerOf(view, "needs").textContent).toBe("Needs you3");
		expect(headerOf(view, "running").textContent).toBe("Running1");
		expect(headerOf(view, "idle").textContent).toBe("Idle3");
		expect(rowsIn(view, "needs")).toEqual(["3473", "3394", "10", "11"]);
		expect(tierOf(view, "needs").querySelector('[data-pr="10"] [data-pr="11"]')).not.toBeNull();
		expect(rowsIn(view, "running")).toEqual(["3300"]);
		expect(headerOf(view, "idle").getAttribute("aria-expanded")).toBe("false");
		expect(rowsIn(view, "idle")).toEqual([]);
		expect(headerOf(view, "needs").getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(headerOf(view, "idle"));
		expect(rowsIn(view, "idle")).toEqual(["3303", "3220", "3467"]);
		const lineOf = (tier: Attention, pr: number) => tierOf(view, tier).querySelector(`[data-pr="${pr}"]`) as HTMLElement;
		for (const pr of [3473, 3394, 11]) {
			expect(lineOf("needs", pr).textContent).toContain("asked you");
			expect(factOf(lineOf("needs", pr))).toBeNull();
		}
		expect(factOf(lineOf("needs", 10))).toBe("later");
		expect(factOf(lineOf("running", 3300))).toBeNull();
		expect(factOf(lineOf("idle", 3303))).toBe("volunteers");
		expect(lineOf("idle", 3303).textContent).not.toContain("needs volunteers");
		expect(factOf(lineOf("idle", 3220))).toBe("later");
		expect(lineOf("idle", 3220).textContent).toContain("CI not green");
		expect(factOf(lineOf("idle", 3467))).toBe("later");
		expect(lineOf("idle", 3467).textContent).toContain("not asked");
	});

	test("inside a tier, a project with two PRs stands under its name with no chip on its rows; a lone project PR wears its project as a chip that opens the project's filter; a PR with no known project wears neither and files last", () => {
		const backlog = {
			source: "backlog", publishedAt: 0, items: [],
			index: {
				prefixes: ["THE"],
				projects: [{ id: "namer", name: "Worker namer" }, { id: "inbox", name: "Inbox" }],
				tickets: [{ key: "THE-4932", project: "namer" }, { key: "THE-4933", project: "namer" }, { key: "THE-80", project: "inbox" }],
			},
		} as World["backlog"];
		const asking = (number: number, over: Partial<WorldPull>): WorldPull => ({ number, requestedReviewers: [ME], waitingHours: 100 - number, ...over });
		const drawn = drawOf({ now: NOW, backlog, prs: [
			asking(1, { branch: "fix-flake" }),
			asking(2, { branch: "alan/no-ticket", title: "THE-80 Shared inbox lib" }),
			asking(3, { branch: "brian/the-4933-stamp-the-key" }),
			asking(4, { branch: "brian/the-4932-namer-finds-the-ticket" }),
		] });
		const opened: string[] = [];
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, station: { ...prsRuntime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
				<PrsView draw={drawn} sessions={[]} frame={null} dispatch={async () => ({})} stage={{ ...stage, open: (key) => opened.push(key) }} />
			</TendViewProvider>,
		);
		expect(rowsIn(view, "needs")).toEqual(["3", "4", "2", "1"]);
		expect([...tierOf(view, "needs").querySelectorAll("[data-project]")].map((cell) => cell.getAttribute("data-project"))).toEqual(["namer"]);
		const namer = tierOf(view, "needs").querySelector('[data-project="namer"]') as HTMLElement;
		expect(within(namer).getByText("Worker namer")).toBeDefined();
		expect([...namer.querySelectorAll("[data-pr]")].map((line) => line.getAttribute("data-pr"))).toEqual(["3", "4"]);
		expect(within(namer).queryByRole("button", { name: /^Show PRs in/ })).toBeNull();
		const lone = tierOf(view, "needs").querySelector('[data-pr="2"]') as HTMLElement;
		expect(lone.closest("[data-project]")).toBeNull();
		expect(within(lone).getByRole("button", { name: "Show PRs in Inbox" }).textContent).toBe("Inbox");
		const loose = tierOf(view, "needs").querySelector('[data-pr="1"]') as HTMLElement;
		expect(loose.closest("[data-project]")).toBeNull();
		expect(within(loose).queryByRole("button", { name: /^Show PRs in/ })).toBeNull();
		fireEvent.click(within(lone).getByRole("button", { name: "Show PRs in Inbox" }));
		expect(opened).toEqual(["filters?project=Inbox"]);
	});

	test("a project's header folds its PRs away yet keeps its count and its tier's dot; the fold is the person's, kept for the station across a remount; pressed again the PRs come back", () => {
		const backlog = {
			source: "backlog", publishedAt: 0, items: [],
			index: { prefixes: ["THE"], projects: [{ id: "namer", name: "Worker namer" }], tickets: [{ key: "THE-4932", project: "namer" }, { key: "THE-4933", project: "namer" }] },
		} as World["backlog"];
		const asking = (number: number, over: Partial<WorldPull>): WorldPull => ({ number, requestedReviewers: [ME], waitingHours: 100 - number, ...over });
		const drawn = drawOf({ now: NOW, backlog, prs: [
			asking(1, { branch: "fix-flake" }),
			asking(3, { branch: "brian/the-4933-stamp-the-key" }),
			asking(4, { branch: "brian/the-4932-namer-finds-the-ticket" }),
		] });
		const first = pageOf(drawn);
		const namer = (view: ReturnType<typeof render>) => tierOf(view, "needs").querySelector('[data-project="namer"]') as HTMLElement;
		const fold = (view: ReturnType<typeof render>) => within(namer(view)).getByRole("button", { name: /Worker namer/ });
		expect(fold(first).getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(fold(first));
		expect(fold(first).getAttribute("aria-expanded")).toBe("false");
		expect(namer(first).querySelectorAll("[data-pr]").length).toBe(0);
		expect(rowsIn(first, "needs")).toEqual(["1"]);
		expect(fold(first).textContent).toBe("Worker namer2");
		expect(fold(first).querySelector("[data-state]")?.getAttribute("data-state")).toBe("needs");
		first.unmount();
		const again = pageOf(drawn);
		expect(fold(again).getAttribute("aria-expanded")).toBe("false");
		expect(rowsIn(again, "needs")).toEqual(["1"]);
		fireEvent.click(fold(again));
		expect(rowsIn(again, "needs")).toEqual(["3", "4", "1"]);
	});

	test("the obligation's label stays a Filters search term though neither the row nor a tier prints it", () => {
		expect(nodesOf(screenOf(draw, "asked you"), "needs").map((node) => node.row.number)).toEqual([3473, 3394, 11]);
		expect(nodesOf(screenOf(draw, "asked you"), "idle")).toEqual([]);
		expect(nodesOf(screenOf(draw, "volunteers"), "idle").map((node) => node.row.number)).toEqual([3303]);
	});

	test("the station's mode is a header switch beside Filters, flipping its action; no off · on radios, no strip, no Filters bar under the header", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const slot = document.createElement("span");
		document.body.appendChild(slot);
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, titleActions: slot }}>
				<PrsView draw={draw} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={stage} />
			</TendViewProvider>,
		);
		const pills = within(slot);
		expect(pills.getByRole("button", { name: "Filters" })).toBeDefined();
		expect(pills.queryByRole("radiogroup")).toBeNull();
		expect(pills.queryByRole("radio")).toBeNull();
		const fixing = pills.getByRole("switch", { name: "Auto-fix" });
		expect(fixing.getAttribute("aria-checked")).toBe("false");
		expect(slot.querySelector(".uppercase")).toBeNull();
		const modes = slot.querySelector("[data-modes]") as HTMLElement;
		expect(modes.contains(fixing)).toBe(true);
		expect(modes.className.split(" ")).toEqual(expect.arrayContaining(["flex-wrap", "gap-x-6"]));
		expect(pills.getByRole("button", { name: "Refresh" })).toBeDefined();
		expect(view.container.querySelector("[data-strip]")).toBeNull();
		expect(view.container.textContent).not.toContain("switch off");
		fireEvent.click(fixing);
		await waitFor(() => expect(calls).toEqual([{ action: "fixing", input: { mode: "on" } }]));
		slot.remove();
	});

	test("the Fixers lead has its own slot atop the page: Start when none stands, Open beside once one does, and Reset asks before it starts afresh", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const opened: Array<[string, string]> = [];
		const leadSession = { ...lane, id: "sess-lead", callsign: "called-lead", displayName: "Fixers lead", refs: [{ kind: "fixers-lead", id: "lead" }] } as Session;
		const pageWith = (sessions: Session[]) => render(
			<TendViewProvider runtime={prsRuntime}>
				<PrsView draw={draw} sessions={sessions as unknown as Parameters<typeof PrsView>[0]["sessions"]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return { sessionId: action === "resetLead" ? "sess-fresh" : "sess-lead" }; }} stage={{ ...stage, openSession: (id, how) => opened.push([id, how]) }} />
			</TendViewProvider>,
		);
		const empty = pageWith([]);
		const slotOf = (view: ReturnType<typeof render>) => within(view.container.querySelector("[data-lead-slot]") as HTMLElement);
		expect(slotOf(empty).getByText("not started")).toBeDefined();
		expect(slotOf(empty).queryByRole("button", { name: "Reset" })).toBeNull();
		fireEvent.click(slotOf(empty).getByRole("button", { name: "Start" }));
		await waitFor(() => expect(opened).toEqual([["sess-lead", "beside"]]));
		cleanup();
		const standing = pageWith([leadSession]);
		const slot = slotOf(standing);
		expect(slot.getByText("Fixers lead")).toBeDefined();
		fireEvent.click(slot.getByRole("button", { name: "Reset" }));
		expect(calls.map((call) => call.action)).toEqual(["lead"]);
		fireEvent.click(standing.getByRole("button", { name: "Start afresh" }));
		await waitFor(() => expect(opened.at(-1)).toEqual(["sess-fresh", "beside"]));
		expect(calls).toEqual([{ action: "lead", input: {} }, { action: "resetLead", input: {} }]);
	});

	test("the press is on the row (ruling 9): Review is the primary press on a Needs-you market row, with Mute · ↗ · ⋯ under the pointer; a Volunteers row keeps Review in its ⋯; long overdue work reads red and says how long it waited (ruling 11)", () => {
		const view = pageOf(draw);
		const asked = tierOf(view, "needs").querySelector('[data-pr="3473"]') as HTMLElement;
		const lead = asked.querySelector("[data-lead]") as HTMLElement;
		expect(within(lead).getByRole("button", { name: "Review" }).className).toContain("bg-ink");
		openMenu(within(asked).getByRole("button", { name: "More on #3473" }));
		expect(view.getByRole("menuitem", { name: "Mute" })).toBeDefined();
		expect(within(asked).getAllByRole("link", { name: "#3473 on GitHub" })[0]).toBeDefined();
		expect(within(asked).getByRole("button", { name: "More on #3473" })).toBeDefined();
		expect(lead.contains(view.getByRole("menuitem", { name: "Mute" }))).toBe(false);
		expect(asked.querySelector("[data-landing]")).toBeNull();
		expect(within(asked).getByText("145d").className).toContain("text-red");
		expect(within(asked).getByText("145d").getAttribute("title")).toBe("waiting 145 days");
		fireEvent.click(headerOf(view, "idle"));
		const volunteer = tierOf(view, "idle").querySelector('[data-pr="3303"]') as HTMLElement;
		expect(volunteer.querySelector("[data-lead]")).toBeNull();
		openMenu(within(volunteer).getByRole("button", { name: "More on #3303" }));
		expect(view.getByRole("menuitem", { name: "Review" })).toBeDefined();
		expect(within(volunteer).getByText("138d").className).toContain("text-faint");
		expect(within(volunteer).getByText("138d").getAttribute("title")).toBeNull();
		const root = tierOf(view, "needs").querySelector('[data-pr="10"]') as HTMLElement;
		const chip = within(root).getByRole("button", { name: "Fold 1 stacked" });
		expect(chip.textContent).toBe("1 stacked");
		expect(chip.className.split(" ")).toContain("inline-flex");
		const hider = chip.closest('[class*="@max-[640px]/prs:hidden"]') as HTMLElement;
		expect(hider).not.toBe(chip);
		expect(hider.className.split(" ")).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(grid|flex|inline-flex|block|inline)$/)]));
		fireEvent.click(chip);
		expect(root.querySelector('[data-pr="11"]')).toBeNull();
		const working = tierOf(view, "running").querySelector('[data-pr="3300"]') as HTMLElement;
		expect(within(working).queryByRole("button", { name: /^(Fold|Unfold)/ })).toBeNull();
		expect(within(working).queryByText("fixer")).toBeNull();
	});

	test("Brian's own red PR says CI failing in words and red, with Fix as its primary press; a green one says ready to merge with Merge; neither carries a gate bar or a switch, and his ⋯ holds the draft and auto-merge settings (rulings 7, 9, 12; PR lane density)", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [red3260(), mine(3080, { isApproved: true, waitingHours: 7 })] }));
		expect(rowsIn(view, "needs")).toEqual(["3080", "3260"]);
		const red = tierOf(view, "needs").querySelector('[data-pr="3260"]') as HTMLElement;
		expect(red.querySelector("[data-landing]")).toBeNull();
		const redStatus = red.querySelector("[data-status]") as HTMLElement;
		expect(redStatus.textContent).toBe("CI failing");
		expect(redStatus.className).toContain("text-red");
		expect(redStatus.querySelector("svg")).not.toBeNull();
		expect(within(red).queryByRole("switch")).toBeNull();
		expect(within(red).queryByText("@brian")).toBeNull();
		expect(within(red.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Fix" }).className).toContain("bg-ink");
		const green = tierOf(view, "needs").querySelector('[data-pr="3080"]') as HTMLElement;
		expect(factOf(green)).toBeNull();
		expect(green.querySelector("[data-landing]")).toBeNull();
		expect((green.querySelector("[data-status]") as HTMLElement).textContent).toBe("ready to merge");
		expect((green.querySelector("[data-status]") as HTMLElement).className).toContain("text-green");
		expect(within(green.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Merge" })).toBeDefined();
		expect(within(green).queryByRole("switch")).toBeNull();
		expect(within(green).queryByRole("button", { name: "Fix" })).toBeNull();
		openMenu(within(green).getByRole("button", { name: "More on #3080" }));
		expect(view.queryByRole("menuitem", { name: "Fix" })).toBeNull();
		expect(view.getAllByRole("separator")).toHaveLength(5);
		expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Review", "Mute", "Convert to draft", "Turn auto-merge on", "Rebase onto main", "Squash to one commit", "Open on GitHub", "Copy PR number", "Close pull request"]);
		const asked = pageOf(drawOf({ now: NOW, prs: [mine(3312, { changesRequestedBy: ["reviewer-alpha"] })] }));
		expect((asked.container.querySelector('[data-pr="3312"] [data-status]') as HTMLElement).textContent).toBe("changes requested");
	});

	test("his PR's ⋯ rebases it onto its base and squashes it, each in one press", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf(drawOf({ now: NOW, prs: [mine(3080, { isApproved: true })] }), async (action, input) => { calls.push({ action, input: input as object }); return {}; });
		const more = () => within(view.container.querySelector('[data-pr="3080"]') as HTMLElement).getByRole("button", { name: "More on #3080" });
		openMenu(more());
		fireEvent.click(view.getByRole("menuitem", { name: "Rebase onto main" }));
		openMenu(more());
		fireEvent.click(view.getByRole("menuitem", { name: "Squash to one commit" }));
		await waitFor(() => expect(calls.filter((call) => call.action !== "refresh")).toEqual([{ action: "rebase", input: { pr: 3080 } }, { action: "squash", input: { pr: 3080 } }]));
	});

	test("Rebase and Squash are not offered on another's PR", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [{ number: 7, author: "alice", requestedReviewers: [ME] }] }));
		openMenu(within(view.container.querySelector('[data-pr="7"]') as HTMLElement).getByRole("button", { name: "More on #7" }));
		expect(view.queryByRole("menuitem", { name: "Rebase onto main" })).toBeNull();
		expect(view.queryByRole("menuitem", { name: "Squash to one commit" })).toBeNull();
	});

	test("Close pull request stands last in his PR's ⋯, in red, and asks first, saying it closes without merging; only the confirm closes it", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf(drawOf({ now: NOW, prs: [mine(3080, { isApproved: true })] }), async (action, input) => { calls.push({ action, input: input as object }); return {}; });
		const green = view.container.querySelector('[data-pr="3080"]') as HTMLElement;
		openMenu(within(green).getByRole("button", { name: "More on #3080" }));
		const close = view.getByRole("menuitem", { name: "Close pull request" });
		expect(view.getAllByRole("menuitem").at(-1)).toBe(close);
		expect(close.className).toContain("text-red");
		fireEvent.click(close);
		const asked = view.getByRole("alertdialog", { name: "Close #3080 without merging?" });
		fireEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
		expect(view.queryByRole("alertdialog")).toBeNull();
		expect(calls).toEqual([]);
		openMenu(within(green).getByRole("button", { name: "More on #3080" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Close pull request" }));
		fireEvent.click(within(view.getByRole("alertdialog")).getByRole("button", { name: "Close pull request" }));
		await waitFor(() => expect(calls).toEqual([{ action: "close", input: { pr: 3080, confirmed: true } }]));
		expect(view.queryByRole("alertdialog")).toBeNull();
	});

	test("Close pull request is not offered on another's PR", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [{ number: 7, author: "alice", requestedReviewers: [ME] }] }));
		openMenu(within(view.container.querySelector('[data-pr="7"]') as HTMLElement).getByRole("button", { name: "More on #7" }));
		expect(view.queryByRole("menuitem", { name: "Close pull request" })).toBeNull();
	});

	test("a hover verb is offered only where the lane would take the press: Fix beside Auto merge on a green row that owes a fix, Review on a Volunteers row, neither where CI is not green or nobody asked", () => {
		const view = pageOf(draw);
		fireEvent.click(headerOf(view, "idle"));
		const waiting = tierOf(view, "idle").querySelector('[data-pr="3220"]') as HTMLElement;
		expect(within(waiting).queryByRole("button", { name: "Review" })).toBeNull();
		openMenu(within(waiting).getByRole("button", { name: "More on #3220" }));
		expect(view.getByRole("menuitem", { name: "Mute" })).toBeDefined();
		const author = tierOf(view, "idle").querySelector('[data-pr="3467"]') as HTMLElement;
		expect(within(author).queryByRole("button", { name: "Review" })).toBeNull();
		const volunteer = tierOf(view, "idle").querySelector('[data-pr="3303"]') as HTMLElement;
		openMenu(within(volunteer).getByRole("button", { name: "More on #3303" }));
		expect(view.getByRole("menuitem", { name: "Review" })).toBeDefined();
		const owing = pageOf(drawOf({ now: NOW, switches: { fixing: "on" }, prs: [mine(3080, { ci: "failing", waitingHours: 7 })] }));
		expect(headerOf(owing, "idle").getAttribute("aria-expanded")).toBe("true");
		const row = tierOf(owing, "idle").querySelector('[data-pr="3080"]') as HTMLElement;
		expect(factOf(row)).toBe("yours");
		expect(row.querySelector("[data-lead]")).toBeNull();
		openMenu(within(row).getByRole("button", { name: "More on #3080" }));
		expect(view.getByRole("menuitem", { name: "Fix" })).toBeDefined();
	});

	test("an already-reviewed market PR offers Review only when the actual press can create work", async () => {
		const eligibleNumber = 3462;
		const eligibleHead = "a".repeat(40);
		const tend = await tendOf({ prs: [
			{ number: eligibleNumber, requestedReviewers: [ME], myReviewAt: eligibleHead, head: eligibleHead, isApprovalShort: true, ci: "green" },
			{ number: 3463, requestedReviewers: [ME], isDraft: true, isApprovalShort: true, ci: "green" },
		] });
		try {
			const view = pageOf(tend.draw(), async (action, input) => {
				if (action === "review") {
					await tend.press.review((input as { pr: number }).pr);
					await tend.tick();
				}
				return {};
			});
			fireEvent.click(headerOf(view, "idle"));
			const eligible = view.container.querySelector(`[data-pr="${eligibleNumber}"]`) as HTMLElement;
			openMenu(within(eligible).getByRole("button", { name: `More on #${eligibleNumber}` }));
			fireEvent.click(view.getByRole("menuitem", { name: "Review" }));
			await waitFor(() => expect(tend.explain(eligibleNumber).lanes.review.assigned.length).toBeGreaterThan(0));

			const blocked = view.container.querySelector('[data-pr="3463"]') as HTMLElement;
			openMenu(within(blocked).getByRole("button", { name: "More on #3463" }));
			expect(view.queryByRole("menuitem", { name: "Review" })).toBeNull();
		} finally {
			tend.dispose();
		}
	});

	test("rows carry no gate bar and no tier repeats the column labels: they print once above the list, and the desk still names each gate", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [red3260(), mine(3080, { isApproved: true, waitingHours: 7 }), mine(3081, { isApproved: true, waitingHours: 9 }), asked3473, { number: 3220, requestedReviewers: ["reviewer-beta"], ci: "running" }, mine(4100, { isDraft: true })] }));
		fireEvent.click(headerOf(view, "idle"));
		expect(view.container.querySelector("[data-landing]")).toBeNull();
		expect(view.container.querySelector("[data-landing-legend]")).toBeNull();
		const columns = [...view.container.querySelectorAll("[data-columns]")];
		expect(columns).toHaveLength(1);
		expect([...columns[0]!.children].map((cell) => cell.textContent).filter((word) => word !== "")).toEqual(["Pull request", "Status", "Age"]);
		for (const tier of view.container.querySelectorAll("[data-tier]")) expect(tier.contains(columns[0]!)).toBe(false);
		const desk = deskOf(desk3260());
		expect([...desk.container.querySelectorAll("[data-gate]")].map((gate) => gate.children[1]?.textContent)).toEqual(["CI", "Review", "Rebase", "Merge"]);
	});

	test("the list is one grid: the column labels, every group header and every row share its columns, the right-hand cluster sized to its content; every row reserves its press slot so every ⋯ sits in one column", () => {
		const backlog = {
			source: "backlog", publishedAt: 0, items: [],
			index: { prefixes: ["THE"], projects: [{ id: "namer", name: "Worker namer" }], tickets: [{ key: "THE-4932", project: "namer" }, { key: "THE-4933", project: "namer" }] },
		} as World["backlog"];
		const view = pageOf(drawOf({ now: NOW, backlog, prs: [
			{ number: 3, requestedReviewers: [ME], branch: "brian/the-4933-stamp-the-key", waitingHours: 9 },
			{ number: 4, requestedReviewers: [ME], branch: "brian/the-4932-namer-finds-the-ticket", waitingHours: 8 },
			{ number: 3467, isApproved: true, waitingHours: 120 },
		] }));
		fireEvent.click(headerOf(view, "idle"));
		const grid = view.container.querySelector("[data-pr-grid]") as HTMLElement;
		expect(grid.className).toContain("max-content");
		expect(grid.className).not.toContain("180px");
		const columns = view.container.querySelector("[data-columns]") as HTMLElement;
		expect(columns.className).toContain("grid-cols-subgrid");
		for (const line of view.container.querySelectorAll("[data-line]")) expect(line.className).toContain("grid-cols-subgrid");
		const tier = headerOf(view, "needs");
		const project = within(tierOf(view, "needs").querySelector('[data-project="namer"]') as HTMLElement).getByRole("button", { name: /Worker namer/ });
		expect(project.className).toBe(tier.className.replace("mt-0", "mt-3"));
		expect(headerOf(view, "idle").className).toContain("mt-3");
		expect(tier.className).toContain("grid-cols-subgrid");
		const idle = tierOf(view, "idle").querySelector('[data-pr="3467"] [data-acts]') as HTMLElement;
		expect(idle.querySelector("[data-lead]")).toBeNull();
		const slots = [...view.container.querySelectorAll("[data-acts]")].map((acts) => acts.firstElementChild as HTMLElement);
		expect(slots.length).toBeGreaterThan(2);
		for (const slot of slots) expect(slot.className).toContain("w-[104px]");
		expect(slots.every((slot) => slot.hasAttribute("data-press-slot"))).toBe(true);
		expect((idle.firstElementChild as HTMLElement).children).toHaveLength(0);
		expect(tierOf(view, "needs").querySelector("[data-press-slot] [data-lead]")).not.toBeNull();
	});

	const NARROW = "@max-[640px]/prs:";
	const classesOf = (element: Element): string[] => element.className.split(" ");
	const narrowRows = () => {
		const backlog = {
			source: "backlog", publishedAt: 0, items: [],
			index: { prefixes: ["THE"], projects: [{ id: "inbox", name: "Inbox" }], tickets: [{ key: "THE-80", project: "inbox" }] },
		} as World["backlog"];
		return pageOf(drawOf({ now: NOW, backlog, prs: [
			{ number: 2, requestedReviewers: [ME], branch: "alan/no-ticket", title: "THE-80 Make the shared inbox library hold every reply a reviewer leaves", author: "reviewer-alpha", waitingHours: 30 },
			mine(3313, { title: "Keep the whole pull request title readable when the pane is narrow", isAutoMergeOn: true, ci: "running", isApproved: true }),
		] }));
	};

	test("the title owns the flexible column with a real minimum, and in its cell the title is the truncating span: the tags and author after it shrink first, and they and the project chip drop at the narrow width", () => {
		const view = narrowRows();
		fireEvent.click(headerOf(view, "idle"));
		const grid = view.container.querySelector("[data-pr-grid]") as HTMLElement;
		expect(grid.className).toContain("minmax(12ch,max-content)");
		expect(grid.className).not.toContain("minmax(0,max-content)");
		for (const pr of [2, 3313]) {
			const line = view.container.querySelector(`[data-pr="${pr}"] [data-line]`) as HTMLElement;
			const title = line.querySelector("[data-title]") as HTMLElement;
			expect(title.textContent).not.toBe("");
			expect(classesOf(title)).toContain("truncate");
			expect(classesOf(title)).not.toContain("flex-none");
			const after = title.nextElementSibling as HTMLElement;
			expect(classesOf(after)).toEqual(expect.arrayContaining(["min-w-0", "shrink-[999]", "flex-wrap", "overflow-hidden"]));
			expect(classesOf(after)).not.toContain("flex-none");
			for (const cell of [...(title.parentElement as HTMLElement).children].filter((cell) => cell !== title)) expect(classesOf(cell)).toContain(`${NARROW}hidden`);
		}
		const lone = view.container.querySelector('[data-pr="2"] [data-line]') as HTMLElement;
		expect(within(lone).getByRole("button", { name: "Show PRs in Inbox" })).toBeDefined();
		expect(within(lone).getByText("@reviewer-alpha")).toBeDefined();
		expect(view.container.querySelector('[data-pr="3313"] [data-tag="auto-merge"]')).not.toBeNull();
	});

	test("below 640px a row stacks: number and title on line one, status and age on line two, the press shrunk to its icon and the ⋯ beside it spanning both lines; the column labels hide and never wrap", () => {
		const view = narrowRows();
		const line = view.container.querySelector('[data-pr="2"] [data-line]') as HTMLElement;
		expect(classesOf(line)).toEqual(expect.arrayContaining(["@max-[1100px]/prs:grid-rows-[20px_18px]"]));
		const status = line.querySelector("[data-next]") as HTMLElement;
		expect(classesOf(status)).toEqual(expect.arrayContaining(["@max-[1100px]/prs:col-start-4", "@max-[1100px]/prs:row-start-2"]));
		const age = line.querySelector("[data-age]") as HTMLElement;
		expect(classesOf(age)).toContain(`${NARROW}row-start-2`);
		const acts = line.querySelector("[data-acts]") as HTMLElement;
		expect(classesOf(acts)).toContain("@max-[1100px]/prs:row-span-2");
		const slot = acts.querySelector("[data-press-slot]") as HTMLElement;
		expect(classesOf(slot)).toEqual(expect.arrayContaining(["w-[104px]", `${NARROW}w-8`]));
		const press = within(acts).getByRole("button", { name: "Review" });
		expect(classesOf(press)).toContain(`${NARROW}w-8`);
		expect(classesOf(press.querySelector("span:last-child") as HTMLElement)).toContain(`${NARROW}sr-only`);
		expect(within(acts).getByRole("button", { name: "More on #2" })).toBeDefined();
		const columns = view.container.querySelector("[data-columns]") as HTMLElement;
		expect(classesOf(columns)).toEqual(expect.arrayContaining(["@max-[1100px]/prs:hidden", "whitespace-nowrap", "overflow-hidden"]));
	});

	test("the lead slot atop the page wraps its Open and Reset onto a second line instead of clipping them", () => {
		const view = pageOf(draw);
		const slot = view.container.querySelector("[data-lead-slot]") as HTMLElement;
		expect(classesOf(slot)).toContain("flex-wrap");
	});

	test("a tier holding Brian's own PRs and a PR on no project draws both, each its own cell, and React is told no two cells are one", () => {
		const warned: string[] = [];
		const original = console.error;
		console.error = (...args: unknown[]) => { warned.push(args.map(String).join(" ")); };
		try {
			const view = pageOf(drawOf({ now: NOW, prs: [red3260(), mine(3080, { isApproved: true, waitingHours: 7 }), mine(3081, { isApproved: true, waitingHours: 9 }), asked3473, { number: 3220, requestedReviewers: ["reviewer-beta"], ci: "running" }, mine(4100, { isDraft: true })] }));
			expect(rowsIn(view, "needs")).toEqual(expect.arrayContaining(["3260", "3473"]));
		} finally {
			console.error = original;
		}
		expect(warned.filter((line) => line.includes("same key"))).toEqual([]);
	});

	test("a row's status reads in words with an icon, tinted by meaning, its full headline in the tip: what waits on Brian (asked you, asks you) amber, work in progress green, nothing happening faint; the age stays faint (R15)", () => {
		const view = pageOf(draw);
		const asked = tierOf(view, "needs").querySelector('[data-pr="3473"]') as HTMLElement;
		const status = asked.querySelector("[data-status]") as HTMLElement;
		expect(status.textContent).toBe("asked you");
		expect(status.querySelector("svg")).not.toBeNull();
		expect(status.className).toContain("text-amber");
		expect(status.querySelector("svg")?.closest("[data-status]")).toBe(status);
		expect(within(asked).getByRole("button", { name: /Show PRs by/ })).toBeDefined();
		const rereview = pageOf(drawOf({ now: NOW, prs: [{ number: 3394, myReviewAt: "a".repeat(40), head: "b".repeat(40), isApprovalShort: true }] }));
		expect((rereview.container.querySelector('[data-pr="3394"] [data-status]') as HTMLElement).textContent).toBe("re-review due");
		const asking = pageOf(drawOf({ now: NOW, prs: [mine(3394, { waitingHours: 2, remembered: { fix: { state: "question", question: "keep both columns?" } } })] }));
		const question = asking.container.querySelector('[data-pr="3394"] [data-status]') as HTMLElement;
		expect(question.textContent).toBe("asks you");
		expect(question.className).toContain("text-amber");
		expect(asking.getByText("2h").className).toContain("text-faint");
		const working = tierOf(view, "running").querySelector('[data-pr="3300"] [data-status]') as HTMLElement;
		expect(working.textContent).toBe("fixing");
		expect(working.className).toContain("text-green");
		fireEvent.click(headerOf(view, "idle"));
		const later = tierOf(view, "idle").querySelector('[data-pr="3467"] [data-status]') as HTMLElement;
		expect(later.textContent).toBe("not asked");
		expect(later.className).toContain("text-faint");
	});

	test("a Working row's Stop is a quiet icon under the pointer and the first item of its ⋯, without a redundant worker row", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf(draw, async (action, input) => { calls.push({ action, input }); return {}; });
		const working = tierOf(view, "running").querySelector('[data-pr="3300"]') as HTMLElement;
		const lead = working.querySelector("[data-lead]") as HTMLElement;
		const stop = within(lead).getByRole("button", { name: "Stop" });
		expect(stop.textContent).toBe("");
		expect(lead.className).toContain("opacity-0");
		expect(lead.className).toContain("group-hover:opacity-100");
		expect(lead.className).toContain("group-focus-within:opacity-100");
		expect(within(working).queryByRole("button", { name: "Mute" })).toBeNull();
		openMenu(within(working).getByRole("button", { name: "More on #3300" }));
		expect(view.queryByRole("menuitem", { name: "Mute" })).toBeNull();
		expect(view.getAllByRole("menuitem")[0]!.textContent).toBe("Stop");
		fireEvent.click(view.getByRole("menuitem", { name: "Stop" }));
		await waitFor(() => expect(calls).toEqual([{ action: "stop", input: { pr: 3300 } }]));
		expect(within(working).queryByText("fixer")).toBeNull();
		const resting = pageOf(drawOf({ now: NOW, prs: [{ number: 3462, requestedReviewers: [ME], remembered: { session: { id: "sess-1", state: "resting" } } }] }));
		expect(resting.queryByText("reviewer")).toBeNull();
	});

	test("only a Needs-you row wears its press as primary: elsewhere the press is a quiet text button shown under the pointer or focus, its room kept, and the ⋯ offers it first", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf(drawOf({ now: NOW, prs: [mine(3080, { isApproved: true, waitingHours: 7 }), mine(4101, { remembered: { muted: true } })] }), async (action, input) => { calls.push({ action, input }); return {}; });
		const needs = within(tierOf(view, "needs").querySelector('[data-pr="3080"] [data-lead]') as HTMLElement).getByRole("button", { name: "Merge" });
		expect(needs.className).toContain("bg-ink");
		fireEvent.click(headerOf(view, "idle"));
		const muted = tierOf(view, "idle").querySelector('[data-pr="4101"]') as HTMLElement;
		const lead = muted.querySelector("[data-lead]") as HTMLElement;
		const unmute = within(lead).getByRole("button", { name: "Unmute" });
		expect(unmute.className).not.toContain("bg-ink");
		expect(unmute.className).toContain("border-transparent");
		expect(lead.className).toContain("opacity-0");
		expect(lead.className).toContain("group-hover:opacity-100");
		expect(lead.className).toContain("group-focus-within:opacity-100");
		expect(lead.className).not.toMatch(/(^|\s)hidden(\s|$)/);
		openMenu(within(muted).getByRole("button", { name: "More on #4101" }));
		expect(view.getAllByRole("menuitem")[0]!.textContent).toBe("Unmute");
		fireEvent.click(view.getByRole("menuitem", { name: "Unmute" }));
		await waitFor(() => expect(calls).toEqual([{ action: "unmute", input: { pr: 4101 } }]));
	});

	test("a worker's question files under Needs you with Answer as its lead (ruling 305): the press opens the desk, where the answer is typed, and dispatches nothing", async () => {
		const opened: string[] = [];
		const calls: string[] = [];
		const drawn = drawOf({ now: NOW, prs: [mine(3394, { remembered: { fix: { state: "question", question: "keep both columns?" } } })] });
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, station: { ...prsRuntime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
				<PrsView draw={drawn} sessions={[]} frame={null} dispatch={async (action) => { calls.push(action); return {}; }} stage={{ ...stage, open: (key) => opened.push(key) }} />
			</TendViewProvider>,
		);
		const row = tierOf(view, "needs").querySelector('[data-pr="3394"]') as HTMLElement;
		expect(row.textContent).toContain("asks you");
		expect((row.querySelector("[data-status]") as HTMLElement).textContent).toBe("asks you");
		const answer = within(row.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Answer" });
		expect(answer.querySelector("svg")).not.toBeNull();
		fireEvent.click(answer);
		expect(opened).toEqual(["3394"]);
		await waitFor(() => expect(calls).toEqual([]));
	});

	test("a muted PR leaves Needs you for folded Idle, last there, naming itself muted, where its press is Unmute; an unmuted row's hover press is Mute (PR-07)", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const muted = drawOf({ ...world, repository: "acme/muting", prs: world.prs.map((pull) => (pull.number === 3473 ? { ...pull, remembered: { muted: true } } : pull)) });
		const view = pageOf(muted, async (action, input) => { calls.push({ action, input }); return {}; });
		expect(headerOf(view, "needs").textContent).toBe("Needs you2");
		expect(tierOf(view, "needs").querySelector('[data-pr="3473"]')).toBeNull();
		expect(headerOf(view, "idle").textContent).toBe("Idle4");
		expect(headerOf(view, "idle").getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(headerOf(view, "idle"));
		expect(rowsIn(view, "idle")).toEqual(["3303", "3220", "3467", "3473"]);
		const line = tierOf(view, "idle").querySelector('[data-pr="3473"]') as HTMLElement;
		expect(factOf(line)).toBe("muted");
		fireEvent.click(within(line).getByRole("button", { name: "Unmute" }));
		const waiting = tierOf(view, "idle").querySelector('[data-pr="3220"]') as HTMLElement;
		openMenu(within(waiting).getByRole("button", { name: "More on #3220" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Mute" }));
		expect(within(waiting).queryByRole("button", { name: "Open" })).toBeNull();
		await waitFor(() => expect(calls).toEqual([{ action: "unmute", input: { pr: 3473 } }, { action: "mute", input: { pr: 3220 } }]));
		const quiet = pageOf(drawOf({ now: NOW, prs: [{ number: 3473, requestedReviewers: [ME], remembered: { muted: true } }] }));
		expect([...quiet.container.querySelectorAll("[data-tier]")].map((tier) => tier.getAttribute("data-tier"))).toEqual(["idle"]);
	});

	test("a fix held for Brian's eyes needs him: `Fix ready` in amber words, the dot haloed, Push as the lead; pushed, the row rests in Idle as done for now — `Pushed, waiting on review` green, a hollow dot, no lead (land or hold)", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const drawn = drawOf({ now: NOW, prs: [
			mine(3260, { ci: "failing", remembered: { landing: { by: "fix", land: false, why: "touches the deadline migration" } } }),
			mine(3300, { ci: "failing", remembered: { fix: { state: "running", sessionId: lane.id } } }),
			mine(3190, { ci: "running", remembered: { landing: { by: "fix", land: true, why: "one-line version bump, tests green" } } }),
			mine(3080, { isApproved: true, waitingHours: 7 }),
		] });
		const view = pageOf(drawn, async (action, input) => { calls.push({ action, input }); return {}; });
		expect([...view.container.querySelectorAll("[data-tier]")].map((tier) => tier.getAttribute("data-tier"))).toEqual(["needs", "running", "idle"]);
		expect(rowsIn(view, "needs")).toEqual(["3080", "3260"]);
		expect(rowsIn(view, "running")).toEqual(["3300"]);
		expect(headerOf(view, "idle").textContent).toBe("Idle1");
		const held = tierOf(view, "needs").querySelector('[data-pr="3260"]') as HTMLElement;
		expect((held.querySelector("[data-status]") as HTMLElement).textContent).toBe("Fix ready");
		expect((held.querySelector("[data-status]") as HTMLElement).className).toContain("text-amber");
		expect(held.querySelector("[data-state]")?.getAttribute("data-state")).toBe("needs");
		expect(held.querySelector("[data-state]")?.className).toContain("shadow-[0_0_0_3px_");
		const push = within(held.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Push" });
		expect(push.querySelector("svg")).not.toBeNull();
		fireEvent.click(push);
		await waitFor(() => expect(calls).toEqual([{ action: "push", input: { pr: 3260 } }]));
		fireEvent.click(headerOf(view, "idle"));
		const pushed = tierOf(view, "idle").querySelector('[data-pr="3190"]') as HTMLElement;
		expect(factOf(pushed)).toBe("done for now");
		expect((pushed.querySelector("[data-status]") as HTMLElement).textContent).toBe("Pushed, waiting on review");
		expect((pushed.querySelector("[data-status]") as HTMLElement).className).toContain("text-green");
		expect(pushed.querySelector("[data-state]")?.getAttribute("data-state")).toBe("resting");
		expect(pushed.querySelector("[data-state]")?.className).not.toContain("shadow-[0_0_0_3px_");
		expect(pushed.querySelector("[data-lead]")).toBeNull();
	});

	test("one of Brian's PRs resting with red CI shows a broken dot; with green CI the dot rests", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [mine(4100, { isDraft: true, ci: "failing" }), mine(4101, { isDraft: true })] }));
		fireEvent.click(headerOf(view, "idle"));
		expect(tierOf(view, "idle").querySelector('[data-pr="4100"] [data-state]')?.getAttribute("data-state")).toBe("broken");
		expect(tierOf(view, "idle").querySelector('[data-pr="4101"] [data-state]')?.getAttribute("data-state")).toBe("resting");
	});

	test("Brian's drafts and muted PRs rest in folded Idle, each naming its plate; a draft wears a draft tag, no row a switch, and his ⋯ marks it ready or converts it", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const drawn = drawOf({ now: NOW, prs: [
			mine(4100, { isDraft: true }),
			mine(4101, { remembered: { muted: true } }),
			mine(4102, { isApproved: true }),
		] });
		const view = pageOf(drawn, async (action, input) => { calls.push({ action, input }); return {}; });

		expect(rowsIn(view, "needs")).toEqual(["4102"]);
		expect(headerOf(view, "idle").textContent).toBe("Idle2");
		expect(headerOf(view, "idle").getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(headerOf(view, "idle"));
		expect(rowsIn(view, "idle")).toEqual(["4100", "4101"]);

		const draft = tierOf(view, "idle").querySelector('[data-pr="4100"]') as HTMLElement;
		expect(factOf(draft)).toBe("your drafts");
		expect(factOf(tierOf(view, "idle").querySelector('[data-pr="4101"]') as HTMLElement)).toBe("muted");
		expect(view.container.querySelector("[role=switch]")).toBeNull();
		expect(draftTagOf(view, 4100)?.textContent).toBe("draft");
		expect(draftTagOf(view, 4100)?.className).not.toMatch(/text-(amber|red|green)/);
		expect(draftTagOf(view, 4102)).toBeNull();
		openMenu(within(draft).getByRole("button", { name: "More on #4100" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Mark ready for review" }));
		draftPressOf(view, 4102);
		await waitFor(() => expect(calls).toEqual([
			{ action: "set-draft", input: { pr: 4100, draft: false } },
			{ action: "set-draft", input: { pr: 4102, draft: true } },
		]));
	});

	test("his ⋯ turns auto-merge on, as the switch did, and the row then wears an auto-merge tag", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf(drawOf({ now: NOW, repository: "acme/menu-auto-merge", prs: [mine(3312, { changesRequestedBy: ["reviewer-alpha"] }), mine(3313, { isAutoMergeOn: true, ci: "running", isApproved: true })] }), async (action, input) => { calls.push({ action, input }); return {}; });
		const line = view.container.querySelector('[data-pr="3312"]') as HTMLElement;
		expect(line.querySelector('[data-tag="auto-merge"]')).toBeNull();
		fireEvent.click(headerOf(view, "idle"));
		expect(view.container.querySelector('[data-pr="3313"] [data-tag="auto-merge"]')?.textContent).toBe("auto-merge");
		openMenu(within(line).getByRole("button", { name: "More on #3312" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Turn auto-merge on" }));
		await waitFor(() => expect(calls).toEqual([{ action: "auto-merge", input: { pr: 3312, on: true } }]));
		openMenu(within(view.container.querySelector('[data-pr="3313"]') as HTMLElement).getByRole("button", { name: "More on #3313" }));
		expect(view.getByRole("menuitem", { name: "Turn auto-merge off" })).toBeDefined();
	});

	test("a draft separated from its live parent still names the stack on its row", () => {
		const drawn = drawOf({ now: NOW, prs: [
			mine(4200, { branch: "feature/base", base: "main", isApproved: true }),
			mine(4201, { branch: "feature/child", base: "feature/base", isDraft: true }),
		] });
		const view = pageOf(drawn);
		fireEvent.click(headerOf(view, "idle"));
		const draft = tierOf(view, "idle").querySelector('[data-pr="4201"]') as HTMLElement;
		expect(within(draft).getByText("on #4200")).toBeDefined();
	});

	test("Convert to draft is optimistic: the row wears its draft tag on the press, and drops it with the refusal beside the row when GitHub says no", async () => {
		let answer: () => void = () => {};
		const held = new Promise<void>((resolve) => { answer = resolve; });
		const view = pageOf(drawOf({ now: NOW, repository: "acme/optimism", prs: [mine(4102, { isApproved: true })] }), async () => { await held; throw new Error("GitHub said the PR is already queued"); });
		const ready = () => view.container.querySelector('[data-pr="4102"]') as HTMLElement;
		draftPressOf(view, 4102);
		expect(draftTagOf(view, 4102)?.textContent).toBe("draft");
		await act(async () => { answer(); await held; });
		expect(draftTagOf(view, 4102)).toBeNull();
		expect(within(ready()).getByRole("alert").textContent).toContain("GitHub said the PR is already queued");
	});
});


const stackOf = (repository: string): PrsDraw => drawOf({ now: NOW, repository, prs: [
	mine(3394, { branch: "brian/the-4932", base: "main", isApproved: true }),
	mine(3402, { branch: "brian/the-4955", base: "brian/the-4932", isApproved: true }),
	mine(3407, { branch: "brian/the-4943", base: "brian/the-4955", isApproved: true }),
	mine(3431, { branch: "brian/the-5006", base: "brian/the-4932", isApproved: true }),
] });
const draftPressOf = (view: ReturnType<typeof render>, number: number): void => {
	openMenu(within(view.container.querySelector(`[data-pr="${number}"]`) as HTMLElement).getByRole("button", { name: `More on #${number}` }));
	fireEvent.click(view.getByRole("menuitem", { name: "Convert to draft" }));
};
const draftTagOf = (view: ReturnType<typeof render>, number: number): HTMLElement | null => view.container.querySelector(`[data-pr="${number}"] [data-tag="draft"]`);
const hasOfferGone = (view: ReturnType<typeof render>) => view.queryByRole("status") === null;

describe("drafting the base of a stack", () => {

	test("offers to draft the PRs stacked on it, bottom-right, with Draft all and its glyph; the press drafts each of them in the stack's order and the offer goes", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const drawn = stackOf("acme/stack-base");
		const { view, advance } = renderOnIO(
			<TendViewProvider runtime={{ ...prsRuntime, station: { ...prsRuntime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
				<PrsView draw={drawn} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={stage} />
			</TendViewProvider>,
		);
		expect(view.queryByRole("status")).toBeNull();
		draftPressOf(view, 3394);
		const offer = view.getByRole("status");
		expect(offer.textContent).toContain("Draft the 3 PRs stacked on #3394 too?");
		const press = within(offer).getByRole("button", { name: "Draft all" });
		expect(press.querySelector("svg")).not.toBeNull();
		fireEvent.click(press);
		await advance(200);
		await waitFor(() => expect(hasOfferGone(view)).toBe(true));
		await waitFor(() => expect(calls).toEqual([
			{ action: "set-draft", input: { pr: 3394, draft: true } },
			{ action: "set-draft", input: { pr: 3402, draft: true } },
			{ action: "set-draft", input: { pr: 3407, draft: true } },
			{ action: "set-draft", input: { pr: 3431, draft: true } },
		]));
	});

	test("the offer leaves by itself after eight seconds, and x dismisses it sooner", () => {
		const drawn = stackOf("acme/stack-clock");
		const { view, advance } = renderOnClock(
			<TendViewProvider runtime={{ ...prsRuntime, station: { ...prsRuntime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
				<PrsView draw={drawn} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
			</TendViewProvider>,
		);
		draftPressOf(view, 3394);
		expect(view.getByRole("status").textContent).toContain("stacked on #3394");
		advance(7_999);
		expect(view.getByRole("status").textContent).toContain("stacked on #3394");
		advance(1);
		expect(view.queryByRole("status")).toBeNull();
	});

	test("a refused draft flip withdraws the offer: GitHub says no, the base reads ready again, and Draft all is gone before it could draft the stack under a live base", async () => {
		const view = pageOf(stackOf("acme/stack-refused"), async () => { throw new Error("GitHub said the PR is already queued"); });
		draftPressOf(view, 3394);
		expect(view.getByRole("status").textContent).toContain("stacked on #3394");
		await waitFor(() => expect(hasOfferGone(view)).toBe(true));
		expect(draftTagOf(view, 3394)).toBeNull();
	});

	test("drafting a PR at the top of the stack offers nothing: the other direction is common and has nothing to draft", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf(stackOf("acme/stack-leaf"), async (action, input) => { calls.push({ action, input }); return {}; });
		draftPressOf(view, 3407);
		expect(view.queryByRole("status")).toBeNull();
		await waitFor(() => expect(calls).toEqual([{ action: "set-draft", input: { pr: 3407, draft: true } }]));
		expect(view.queryByRole("status")).toBeNull();
	});
});


const red3260 = (): WorldPull => mine(3260, { title: "feat(infra): prototype Cloud Run", branch: "brian/the-2584", ci: "failing", hasConflicts: true, isApproved: true, isAutoMergeOn: true });
const deskOf = (drawn: PrsDraw, staged = "3260", dispatch: DeskArgs["dispatch"] = async () => ({})) =>
	render(
		<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
			<Desk {...deskProps(staged)} draw={drawn} dispatch={dispatch} />
		</TendViewProvider>,
	);
const desk3260 = () => drawOf({ now: NOW, prs: [red3260()] });

describe("a fixer held by its sub-Worker", () => {
	const held = drawOf({ now: NOW, prs: [mine(3301, { ci: "failing", remembered: { fix: { state: "running", sessionId: "w-held", heldBy: "w-child" } } })] });

	test("its row reads waiting on its sub-Worker, and its state dot opens why it is not Fixing", () => {
		const view = pageOf(held);
		const line = tierOf(view, "running").querySelector('[data-pr="3301"]') as HTMLElement;
		expect(line.textContent).toContain("waiting on its sub-Worker");
		expect(within(line).queryByRole("region", { name: "Why #3301 is here" })).toBeNull();
		fireEvent.click(within(line).getByRole("button", { name: "Why #3301 is here" }));
		const why = within(line).getByRole("region", { name: "Why #3301 is here" });
		expect(why.firstElementChild?.textContent).toBe("waiting on its sub-Worker");
		expect(why.textContent).toContain("not Fixing: waiting on its sub-Worker");
		expect(why.textContent).toContain("not Muted: not muted");
	});

	test("its desk card carries the same why", () => {
		const why = deskOf(held, "3301").getByRole("region", { name: "Why #3301 is here" });
		expect(why.firstElementChild?.textContent).toBe("waiting on its sub-Worker");
		expect(why.textContent).toContain("not Fixing: waiting on its sub-Worker");
	});
});

describe("a ready PR whose fixer is assigned", () => {
	const fixing = async () => {
		const tend = await tendOf({ switches: { fixing: "on" }, prs: [mine(3312, { changesRequestedBy: ["reviewer-alpha"] })] });
		await tend.tick();
		return tend.draw();
	};

	test("its state dot says its self-review waits on that fixer's assignment", async () => {
		const view = pageOf(await fixing());
		const line = view.container.querySelector('[data-pr="3312"]') as HTMLElement;
		fireEvent.click(within(line).getByRole("button", { name: "Why #3312 is here" }));
		expect(within(line).getByRole("region", { name: "Why #3312 is here" }).textContent).toContain("self-review waits: fix owed or findings going back to Workers (assignment 1)");
	});

	test("its desk card says the same", async () => {
		const why = deskOf(await fixing(), "3312").getByRole("region", { name: "Why #3312 is here" });
		expect(why.textContent).toContain("self-review waits: fix owed or findings going back to Workers (assignment 1)");
	});
});

describe("the identifiers on the page and the desk link out to GitHub", () => {
	const doorOf = (opened: string[], staged: string[]) => ({
		runtime: { ...prsRuntime, openExternal: (href: string) => { opened.push(href); return true; } },
		stage: { key: null, open: (key: string) => { staged.push(key); }, close: () => {} } as RegionStage,
	});

	test("a row's number opens through the region's door out and leaves the desk closed; a Next that names no gate starts with its fact, with no empty cell before it", () => {
		const opened: string[] = [];
		const staged: string[] = [];
		const door = doorOf(opened, staged);
		const view = render(
			<TendViewProvider runtime={door.runtime}>
				<PrsView draw={draw} sessions={[]} frame={null} dispatch={async () => ({})} stage={door.stage} />
			</TendViewProvider>,
		);
		const asked = tierOf(view, "needs").querySelector('[data-pr="3473"]') as HTMLElement;
		const number = within(asked).getByRole("link", { name: "#3473 on GitHub" });
		expect(number.getAttribute("href")).toBe("https://github.com/acme/repo/pull/3473");
		fireEvent.click(number);
		expect(opened).toEqual(["https://github.com/acme/repo/pull/3473"]);
		expect(staged).toEqual([]);
		const stacked = tierOf(view, "needs").querySelector('[data-pr="11"]') as HTMLElement;
		fireEvent.click(within(stacked).getByRole("button", { name: "Show PRs by reviewer-beta" }));
		expect(staged).toEqual(["filters?author=reviewer-beta"]);
		const fixing = tierOf(view, "running").querySelector('[data-pr="3300"]') as HTMLElement;
		const next = fixing.querySelector("[data-next]") as HTMLElement;
		expect(next.firstElementChild?.textContent).toBe(next.textContent);
		expect([...next.children].every((cell) => cell.textContent !== "")).toBe(true);
	});

	test("the desk's number, branch and stacked numbers are links to GitHub, and the stack's own rows are in-app presses with a glyph that open the desk", () => {
		const opened: string[] = [];
		const staged: string[] = [];
		const door = doorOf(opened, staged);
		const view = render(
			<TendViewProvider runtime={door.runtime}>
				<Desk {...deskProps("10")} draw={draw} stage={door.stage} />
			</TendViewProvider>,
		);
		const title = view.container.querySelector("h1") as HTMLElement;
		expect(within(title).getByRole("link", { name: "#10 on GitHub" }).getAttribute("href")).toBe("https://github.com/acme/repo/pull/10");
		expect(view.getByRole("link", { name: "feat/a on GitHub" }).getAttribute("href")).toBe("https://github.com/acme/repo/tree/feat/a");
		expect(view.getByText("stacked on it", { exact: false }).textContent).toBe("· #11 stacked on it");
		fireEvent.click(view.getByRole("link", { name: "#11 on GitHub" }));
		expect(opened).toEqual(["https://github.com/acme/repo/pull/11"]);
		const stack = view.getByRole("navigation", { name: "Pull request stack" });
		const child = within(stack).getByRole("button", { name: /#11/ });
		expect(child.querySelector("svg")).not.toBeNull();
		fireEvent.click(child);
		expect(staged).toEqual(["11"]);
	});
});

describe("the Pull requests desk says what to do next (PR-05)", () => {
	test("the Next card leads the desk — the gate, the `then` clause, the bar, the one primary press — the header carries the state word and no verb, and each gate's mark wears its tone (rulings 18, 19, 25)", () => {
		const view = deskOf(desk3260());
		const next = view.container.querySelector("[data-next]") as HTMLElement;
		expect(next.textContent).toBe("NextRebase · conflict with mainthen CI · failingFix");
		expect(next.querySelector("[data-landing]")?.getAttribute("data-landing")).toBe("bad ok bad ok");
		expect(within(next).getByRole("button", { name: "Fix" }).className).toContain("bg-ink");
		const gates = view.container.querySelector("[data-gate]")!.parentElement!;
		expect(next.compareDocumentPosition(gates) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		const head = view.container.querySelector("[data-desk] > div") as HTMLElement;
		expect(head.textContent).toContain("needs you");
		expect(head.textContent).not.toContain("yours");
		expect(within(head).queryByRole("button", { name: "Fix" })).toBeNull();
		expect(within(head).getByRole("link", { name: "#3260 on GitHub" })).toBeDefined();
		const land = view.container.querySelector('[data-gate="land"]') as HTMLElement;
		expect(within(land).getByRole("switch", { name: "Auto merge" })).toBeDefined();
		expect(land.textContent).not.toContain("auto merge on");
		expect([...view.container.querySelectorAll("[data-gate]")].map((gate) => [gate.getAttribute("data-gate"), gate.getAttribute("data-tone")])).toEqual([
			["ci", "bad"],
			["review", "ok"],
			["rebase", "bad"],
			["land", "ok"],
		]);
		expect(view.container.querySelector("[data-first-message]")).not.toBeNull();
	});

	test("opening the desk asks for a fresh read", async () => {
		const calls: Array<{ action: string; input: unknown }> = [];
		deskOf(desk3260(), "3260", async (action, input) => { calls.push({ action, input }); return {}; });
		await waitFor(() => expect(calls).toEqual([{ action: "refresh", input: {} }]));
	});

	test("the composer's Fix press carries the typed words and immediately leaves a persistent pending desk", async () => {
		const calls: Array<{ action: string; input: unknown }> = [];
		const view = deskOf(desk3260(), "3260", async (action, input) => { calls.push({ action, input }); return {}; });
		const composer = () => view.container.querySelector("[data-first-message] textarea") as HTMLTextAreaElement;
		fireEvent.input(composer(), { target: { value: "Take the other policy and rebase." } });
		fireEvent.click(within(view.container.querySelector("[data-first-message]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(calls.filter((call) => call.action !== "refresh")).toEqual([
			{ action: "fix", input: { pr: 3260, instruction: "Take the other policy and rebase." } },
		]));
		expect(view.container.querySelector("[data-first-message]")).toBeNull();
		expect(view.getByText(/Pending until the worker starts/).textContent).toContain("Pending until the worker starts");
	});
});

describe("the composer never drops Brian's words (Y1.1)", () => {
	test("a refused press leaves the words in the composer with the refusal; the next accepted press becomes pending", async () => {
		let refuse = true;
		const calls: Array<{ action: string; input: unknown }> = [];
		const view = deskOf({ ...desk3260(), repository: "acme/failure" }, "3260", async (action, input) => {
			calls.push({ action, input });
			if (action === "fix" && refuse) throw new Error("Pull request #3260 is closed.");
			return {};
		});
		const composer = () => view.container.querySelector("[data-first-message] textarea") as HTMLTextAreaElement;
		fireEvent.input(composer(), { target: { value: "rebase onto main and squash" } });
		fireEvent.click(within(view.container.querySelector("[data-first-message]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(view.getByText("Pull request #3260 is closed.")).toBeDefined());
		expect(composer().value).toBe("rebase onto main and squash");
		expect(composer().disabled).toBe(false);
		refuse = false;
		fireEvent.click(within(view.container.querySelector("[data-first-message]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(view.container.querySelector("[data-first-message]")).toBeNull());
		expect(view.getByText(/Pending until the worker starts/)).toBeDefined();
		expect(calls.filter((call) => call.action === "fix")).toEqual([
			{ action: "fix", input: { pr: 3260, instruction: "rebase onto main and squash" } },
			{ action: "fix", input: { pr: 3260, instruction: "rebase onto main and squash" } },
		]);
		expect(view.queryByText("Pull request #3260 is closed.")).toBeNull();
	});
});

const landingWorld = (over: Partial<WorldPull>): PrsDraw => drawOf({ now: NOW, repository: "acme/landing", prs: [mine(3260, over)] });

describe("the desk speaks the worker's word on his own PR (land or hold)", () => {
	test("a PR under merge rules lists each one on the desk, met or unmet, with its notice; a PR with none lists nothing", () => {
		const drawn = landingWorld({});
		const ruled = { ...drawn, rows: drawn.rows.map((row) => ({ ...row, mergeRules: [{ words: "Merges after #4107", rule: "merges after #4107", met: false, setBy: "Brian" }, { words: "A preview round passed at this head", rule: "a preview round passed at this head", met: true, setBy: "Brian" }], mergeRulesNotice: "Auto-merge turned off at ccccccc: merges after #4107 is unmet." })) };
		const list = deskOf(ruled, "3260").container.querySelector("[data-merge-rules]") as HTMLElement;
		expect(Array.from(list.children).map((line) => line.textContent)).toEqual(["Before this merges", "○ Merges after #4107", "✓ A preview round passed at this head", "Auto-merge turned off at ccccccc: merges after #4107 is unmet."]);
		cleanup();
		expect(deskOf(drawn, "3260").container.querySelector("[data-merge-rules]")).toBeNull();
	});

	test("a pushed fix rests on the desk: the fixer's card quiet with `Pushed, waiting on review` and the reason, no press; the header says the same", () => {
		const view = deskOf(landingWorld({ ci: "running", remembered: { landing: { by: "fix", land: true, why: "one-line version bump, tests green" } } }), "3260");
		const word = view.container.querySelector("[data-worker-word]") as HTMLElement;
		expect(word.textContent).toBe("FixPushed, waiting on reviewone-line version bump, tests green");
		expect(word.getAttribute("data-state")).toBe("resting");
		expect(word.className).not.toContain("border-amber");
		expect(word.querySelector("button")).toBeNull();
		expect((view.container.querySelector("[data-desk] > div") as HTMLElement).textContent).toContain("Pushed, waiting on review");
		expect(deskOf(landingWorld({ ci: "failing" })).container.querySelector("[data-worker-word]")).toBeNull();
	});

	test("a self-review that landed on a PR that cannot land yet is said once on the desk: the header reads Self-reviewed, waiting on review, and the kept review card carries the verdict and body — no worker card repeats it above the Next", () => {
		const view = deskOf(landingWorld({ remembered: { landing: { by: "self-review", land: true, why: "clean and small", verdict: "APPROVE" }, kept: { event: "APPROVE", summary: "Small and covered; nothing to change.", why: "clean and small" } } }), "3260");
		expect((view.container.querySelector("[data-desk] > div") as HTMLElement).textContent).toContain("Self-reviewed, waiting on review");
		const card = view.container.querySelector("[data-draft]") as HTMLElement;
		expect(card.textContent).toContain("Self-review");
		expect(card.textContent).toContain("approve");
		expect(card.textContent).toContain("Small and covered; nothing to change.");
		expect(view.container.querySelector("[data-worker-word]")).toBeNull();
	});

	test("a review posted at this head leads a market PR's desk with `Reviewed`, the verdict and the reason", () => {
		const view = deskOf(drawOf({ now: NOW, prs: [{ number: 3462, author: "reviewer-beta", requestedReviewers: [ME], waitingHours: 31, remembered: { landing: { by: "review", land: true, why: "one finding, already addressed", verdict: "APPROVE" } } }] }), "3462");
		const lead = view.container.querySelector("[data-lead]") as HTMLElement;
		expect(lead.textContent).toBe("Reviewed1d ago · Approved · one finding, already addressedMuteReview");
		expect(view.container.querySelector("[data-worker-word]")).toBeNull();
	});
});

describe("the desk carries the worker's question and the drafted review", () => {
	test("a question leads the desk; the answer is dispatched as typed", async () => {
		const calls: Array<{ action: string; input: unknown }> = [];
		const view = deskOf(drawOf({ now: NOW, prs: [mine(3260, { remembered: { fix: { state: "question", question: "keep both columns?" } } })] }), "3260", async (action, input) => { calls.push({ action, input }); return {}; });
		const question = view.container.querySelector("[data-question]") as HTMLElement;
		expect(question.textContent).toContain("keep both columns?");
		fireEvent.input(within(question).getByRole("textbox"), { target: { value: "keep both" } });
		fireEvent.click(within(question).getByRole("button", { name: "Answer and resume" }));
		await waitFor(() => expect(calls.filter((call) => call.action !== "refresh")).toEqual([{ action: "answer", input: { pr: 3260, text: "keep both" } }]));
	});

	test("with a worker's conversation open, the PR's panel rides in that conversation's head, so the chat can fold it away", () => {
		const running = drawOf({ now: NOW, prs: [mine(3260, { remembered: { fix: { state: "running", sessionId: lane.id } } })] });
		const view = render(
			<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: running } as unknown as TendViewRuntime["station"] }}>
				<Desk {...deskProps("3260")} draw={running} />
			</TendViewProvider>,
		);
		const head = view.container.querySelector(`[data-conversation="${lane.id}"] [data-conversation-head]`);
		expect(head?.querySelector("[data-pr-side]")).not.toBeNull();
		expect(view.container.querySelectorAll("[data-pr-side]")).toHaveLength(1);
	});

	test("once answered, the asking conversation stands where it stood — the same one, never mounted afresh at its top", () => {
		const mounts: string[] = [];
		function CountedConversation({ sessionId, head }: { readonly sessionId: string; readonly head?: ReactNode }) {
			useEffect(() => { mounts.push(sessionId); }, [sessionId]);
			return <FakeConversation sessionId={sessionId} head={head} />;
		}
		const asking = drawOf({ now: NOW, prs: [mine(3260, { remembered: { fix: { state: "question", question: "keep both columns?", sessionId: lane.id } } })] });
		const answered = drawOf({ now: NOW, prs: [mine(3260, { remembered: { fix: { state: "running", sessionId: lane.id } } })] });
		const deskWith = (drawn: PrsDraw) => (
			<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
				<Desk {...deskProps("3260")} draw={drawn} Conversation={CountedConversation} />
			</TendViewProvider>
		);
		const view = render(deskWith(asking));
		expect(view.container.querySelector("[data-question]")).not.toBeNull();
		view.rerender(deskWith(answered));
		expect(view.container.querySelector("[data-question]")).toBeNull();
		expect(view.container.querySelector(`[data-conversation="${lane.id}"]`)).not.toBeNull();
		expect(mounts).toEqual([lane.id]);
	});
});


type Call = { action: string; input: unknown };
const heldDeskOf = (drawn: PrsDraw, staged: string, refuse: string | null = null, lent: "boards" | "no-boards" = "boards") => {
	const clock = manualClock();
	const pressed: Call[] = [];
	const dispatch: DeskArgs["dispatch"] = async (action, input) => {
		if (action === refuse) throw new Error(`#${staged} has nothing to ${action}`);
		pressed.push({ action, input });
		return {};
	};
	function FakeBoards({ address, boardId, focus }: { readonly address: { readonly session: string } | { readonly station: string }; readonly boardId?: string; readonly focus: BoardFocus | null }) {
		return <div data-board={"session" in address ? address.session : address.station} data-board-id={boardId} data-focus={focus === null ? undefined : JSON.stringify(focus)} />;
	}
	const tree = (shown: PrsDraw) => (
		<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: shown } as unknown as TendViewRuntime["station"] }}>
			<TimersContext.Provider value={clock.timers}>
				<Desk {...deskProps(staged)} draw={shown} dispatch={dispatch} {...(lent === "boards" ? { Boards: FakeBoards as unknown as DeskArgs["Boards"] } : {})} />
			</TimersContext.Provider>
		</TendViewProvider>
	);
	const view = render(tree(drawn));
	const rail = () => view.container.querySelector("[data-decision]") as HTMLElement;
	const choice = (name: RegExp) => within(rail()).getByRole("radio", { name });
	const advance = (ms: number) => act(() => clock.advance(ms));
	const calls = () => pressed.filter((call) => call.action !== "refresh");
	const redraw = (next: PrsDraw) => view.rerender(tree(next));
	return { view, rail, choice, advance, calls, redraw };
};

const reviewer = { id: lane.id, state: "resting", role: "review" } as const;
const whyOf = (rail: HTMLElement): string[] => [...rail.querySelectorAll("[data-why]")].map((line) => line.textContent ?? "");
const heldReview = (draft: NonNullable<WorldPull["remembered"]>["draft"], over: Partial<WorldPull> = {}): PrsDraw =>
	drawOf({ now: NOW, repository: "acme/held", prs: [{ number: 3676, author: "reviewer-alpha", ...over, remembered: { session: reviewer, draft } }] });

describe("a held review's desk: the reviewer's board beside the call, the conversation under it", () => {
	test("the rail says the call in plain words with the reviewer's why and the criteria it held for, offers Post and Discard as choices, and shows what Post would say", () => {
		const { view, rail, choice } = heldDeskOf(heldReview({ event: "REQUEST_CHANGES", findings: 2, heldFor: ["disagree", "first-time"], why: "the finding contradicts the approved plan" }), "3676");
		expect(within(rail()).getByText("Your call · review held")).toBeDefined();
		expect(rail().querySelector("[data-decision-question]")?.textContent).toBe("Post this review, or discard it?");
		expect(whyOf(rail())).toEqual(["The reviewer held it because it disagrees with the ask and it is the first time.", "In its words: the finding contradicts the approved plan"]);
		expect(choice(/Post the review/).textContent).toContain("Posts request changes at 3676dea on GitHub, as drafted.");
		expect(choice(/Discard the draft/).textContent).toContain("Nothing is posted; the draft is gone.");
		expect(within(rail()).queryByRole("radio", { name: /Leave it held/ })).toBeNull();
		const body = rail().querySelector("[data-draft]") as HTMLElement;
		expect(body.textContent).toContain("What Post would say");
		expect(body.textContent).toContain("request changes");
		expect(body.querySelectorAll("[data-finding]")).toHaveLength(2);
		expect(view.container.querySelector("[data-board]")?.getAttribute("data-board")).toBe(lane.id);
		expect(view.container.querySelector("[data-board]")?.getAttribute("data-board-id")).toBe("pr");
		expect(view.container.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe(lane.id);
		expect(view.container.querySelector("[data-held-below]")).toBeNull();
	});

	test("one click holds the act five seconds with Undo — its words and a shrinking bar, no number — and dispatches nothing; Undo lets it go, and nothing is posted however long the clock runs", async () => {
		const { rail, choice, advance, calls } = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["reaches-someone"], why: "the approval unblocks a deploy" }), "3676");
		fireEvent.click(choice(/Post the review/));
		const strip = () => rail().querySelector("[data-undo]") as HTMLElement;
		expect(strip().textContent).toBe("Posting the reviewUndo");
		const bar = within(strip()).getByRole("progressbar", { name: "Posting the review" });
		expect(bar.style.animationDuration).toBe("5000ms");
		expect(bar.getAttribute("aria-valuetext")).toBe("5 seconds left");
		expect(choice(/Post the review/).getAttribute("aria-checked")).toBe("true");
		advance(2_000);
		expect(strip().textContent).toBe("Posting the reviewUndo");
		expect(within(strip()).getByRole("progressbar")).toBe(bar);
		expect(calls()).toEqual([]);
		fireEvent.click(within(rail()).getByRole("button", { name: "Undo" }));
		expect(rail().querySelector("[data-undo]")).toBeNull();
		advance(60_000);
		await Promise.resolve();
		expect(calls()).toEqual([]);
	});

	test("the countdown's end dispatches its act exactly once, and a second click meanwhile starts nothing else", async () => {
		const { choice, advance, calls } = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["first-time"], why: "first review on this repo" }), "3676");
		fireEvent.click(choice(/Discard the draft/));
		fireEvent.click(choice(/Post the review/));
		advance(4_999);
		expect(calls()).toEqual([]);
		advance(1);
		await waitFor(() => expect(calls()).toEqual([{ action: "discard", input: { pr: 3676 } }]));
		advance(60_000);
		await Promise.resolve();
		expect(calls()).toEqual([{ action: "discard", input: { pr: 3676 } }]);
	});

	test("a hold that only waits on CI reads `Nothing needed · you can step in`, with leaving it held chosen and nothing dispatched", async () => {
		const { rail, choice, calls } = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["ci-pending"], why: "19 checks still running at filing" }), "3676");
		expect(within(rail()).getByText("Nothing needed · you can step in")).toBeDefined();
		expect(rail().querySelector("[data-decision-question]")?.textContent).toBe("Leave the review held, or post it now?");
		expect(choice(/Leave it held/).getAttribute("aria-checked")).toBe("true");
		expect(choice(/Leave it held/).textContent).toContain("Nothing is posted; it stays here until you choose.");
		expect(choice(/Post the review now/).getAttribute("aria-checked")).toBe("false");
		fireEvent.click(choice(/Leave it held/));
		await Promise.resolve();
		expect(rail().querySelector("[data-undo]")).toBeNull();
		expect(calls()).toEqual([]);
	});

	test("a hold on thin evidence alone is a call, not a wait: no Leave it held, nothing chosen", () => {
		const { rail } = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["evidence-thin"], why: "no test covers the retry path" }), "3676");
		expect(within(rail()).getByText("Your call · review held")).toBeDefined();
		expect(within(rail()).queryByRole("radio", { name: /Leave it held/ })).toBeNull();
		expect(within(rail()).getAllByRole("radio").map((radio) => radio.getAttribute("aria-checked"))).toEqual(["false", "false"]);
	});

	test("leaving the desk mid-countdown sends the act at once, and only once", async () => {
		const { view, choice, advance, calls } = heldDeskOf({ ...heldReview({ event: "APPROVE", heldFor: ["reaches-someone"], why: "the approval unblocks a deploy" }), repository: "acme/left" }, "3676");
		fireEvent.click(choice(/Post the review/));
		advance(2_000);
		view.unmount();
		await waitFor(() => expect(calls()).toEqual([{ action: "post", input: { pr: 3676 } }]));
		advance(60_000);
		await Promise.resolve();
		expect(calls()).toEqual([{ action: "post", input: { pr: 3676 } }]);
	});

	test("a new draft arriving under the same question mid-countdown sends the clicked post at once, and no countdown stands over the new draft", async () => {
		const asked = { ...heldReview({ event: "APPROVE", heldFor: ["reaches-someone"], why: "the approval unblocks a deploy" }), repository: "acme/redrafted" };
		const { rail, choice, advance, calls, redraw } = heldDeskOf(asked, "3676");
		fireEvent.click(choice(/Post the review/));
		advance(1_000);
		const redrafted = { ...heldReview({ event: "REQUEST_CHANGES", findings: 1, heldFor: ["reaches-someone"], why: "a finding came in" }), repository: "acme/redrafted" };
		redraw(redrafted);
		await waitFor(() => expect(calls()).toEqual([{ action: "post", input: { pr: 3676 } }]));
		expect(rail().querySelector("[data-decision-question]")?.textContent).toBe("Post this review, or discard it?");
		expect(rail().querySelector("[data-undo]")).toBeNull();
		advance(60_000);
		await Promise.resolve();
		expect(calls()).toEqual([{ action: "post", input: { pr: 3676 } }]);
	});

	test("the call changing its question mid-countdown remounts the rail and sends the clicked post at once, once", async () => {
		const { rail, choice, advance, calls, redraw } = heldDeskOf({ ...heldReview({ event: "APPROVE", heldFor: ["reaches-someone"], why: "the approval unblocks a deploy" }), repository: "acme/requestioned" }, "3676");
		const question = rail().querySelector("[data-decision-question]")?.textContent;
		fireEvent.click(choice(/Post the review/));
		advance(1_000);
		redraw({ ...heldReview({ event: "APPROVE", heldFor: ["ci-pending"], why: "the approval unblocks a deploy" }), repository: "acme/requestioned" });
		await waitFor(() => expect(calls()).toEqual([{ action: "post", input: { pr: 3676 } }]));
		expect(rail().querySelector("[data-decision-question]")?.textContent).not.toBe(question);
		advance(60_000);
		await Promise.resolve();
		expect(calls()).toEqual([{ action: "post", input: { pr: 3676 } }]);
	});

	test("while the countdown runs the list already shows the act under way, and Undo puts the row back", async () => {
		const drawn = { ...heldReview({ event: "APPROVE", heldFor: ["reaches-someone"], why: "the approval unblocks a deploy" }), repository: "acme/listed" };
		const clock = manualClock();
		const pressed: Call[] = [];
		const dispatch: DeskArgs["dispatch"] = async (action, input) => {
			pressed.push({ action, input });
			return {};
		};
		const view = render(
			<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
				<TimersContext.Provider value={clock.timers}>
					<PrsView draw={drawn} sessions={[]} frame={null} dispatch={dispatch} stage={stage} />
					<Desk {...deskProps("3676")} draw={drawn} dispatch={dispatch} />
				</TimersContext.Provider>
			</TendViewProvider>,
		);
		const line = () => view.container.querySelector('[data-pr="3676"]') as HTMLElement;
		const rail = () => view.container.querySelector("[data-decision]") as HTMLElement;
		expect(line().textContent).not.toContain("Posting the review");
		fireEvent.click(within(rail()).getByRole("radio", { name: /Post the review/ }));
		expect(line().textContent).toContain("Posting the review");
		expect(rail().querySelector("[data-undo]")?.textContent).toBe("Posting the reviewUndo");
		expect(pressed.filter((call) => call.action !== "refresh")).toEqual([]);
		fireEvent.click(within(rail()).getByRole("button", { name: "Undo" }));
		expect(line().textContent).not.toContain("Posting the review");
		act(() => clock.advance(60_000));
		await Promise.resolve();
		expect(pressed.filter((call) => call.action !== "refresh")).toEqual([]);
	});

	test("when the head moves past the head the review explains, the desk says so; at the head it explains, it says nothing", () => {
		const moved = heldDeskOf(heldReview({ event: "APPROVE", head: "a".repeat(40), heldFor: ["first-time"], why: "first review" }, { head: "b".repeat(40) }), "3676");
		expect(within(moved.rail()).getByRole("status").textContent).toBe("Explains aaaaaaa, head is now bbbbbbb");
		cleanup();
		const current = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["first-time"], why: "first review" }), "3676");
		expect(current.rail().querySelector("[data-stale]")).toBeNull();
	});

	test("a desk lent no board says the board cannot open here, and keeps the call and the conversation", () => {
		const { view, rail } = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["first-time"], why: "first review" }), "3676", null, "no-boards");
		expect(view.getByText("The board cannot open here")).toBeDefined();
		expect(rail()).not.toBeNull();
		expect(view.container.querySelector("[data-conversation]")).not.toBeNull();
		expect(within(rail()).queryByRole("button", { name: "See it on the board" })).toBeNull();
	});

	test("See it on the board frames the hold's `held-why` section, and each press asks again with a new nonce", () => {
		const { view, rail } = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["first-time"], why: "first review" }), "3676");
		const focusOf = () => view.container.querySelector("[data-board]")?.getAttribute("data-focus") ?? null;
		expect(focusOf()).toBeNull();
		fireEvent.click(within(rail()).getByRole("button", { name: "See it on the board" }));
		const first = JSON.parse(focusOf()!) as BoardFocus;
		expect(first).toMatchObject({ shape: "held-why", element: null });
		fireEvent.click(within(rail()).getByRole("button", { name: "See it on the board" }));
		const second = JSON.parse(focusOf()!) as BoardFocus;
		expect(second).toMatchObject({ shape: "held-why", element: null });
		expect(second.nonce).not.toBe(first.nonce);
	});
});

describe("the held desk is the desk's own resizable row, remembered beside the asking conversation", () => {
	const draft: NonNullable<WorldPull["remembered"]>["draft"] = { event: "APPROVE", heldFor: ["first-time"], why: "first review" };
	const rememberingDeskOf = (desk: string | undefined) => {
		const written: Array<{ readonly session: string; readonly desk: string | null }> = [];
		const session = desk === undefined ? lane : ({ ...lane, desk } as Session);
		const drawn = heldReview(draft);
		const view = render(
			<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: drawn, sessions: [session] } as unknown as TendViewRuntime["station"] }}>
				<TimersContext.Provider value={manualClock().timers}>
					<Desk {...deskProps("3676")} sessions={[session] as unknown as DeskArgs["sessions"]} draw={drawn} Boards={FocusedBoards as unknown as DeskArgs["Boards"]} rememberDesk={(on, bytes) => written.push({ session: on, desk: bytes })} />
				</TimersContext.Provider>
			</TendViewProvider>,
		);
		const region = (key: string) => view.container.querySelector(`[data-region="${key}"]`) as HTMLElement | null;
		return { view, written, region };
	};
	function FocusedBoards({ address, focus }: { readonly address: { readonly session: string }; readonly focus: BoardFocus | null }) {
		return <div data-board={address.session} data-focus={focus === null ? undefined : JSON.stringify(focus)} />;
	}
	const arranged = (sizes: Readonly<Record<string, number>>, tucked: readonly string[]) => JSON.stringify({ v: 2, opened: ["board", "chat"], sizes, tucked });

	test("the board and the call stand as two regions with one divider between them: the rail and the conversation are one region", () => {
		const { view, region } = rememberingDeskOf(undefined);
		const call = region("chat")!;
		expect(region("board")!.querySelector("[data-board]")?.getAttribute("data-board")).toBe(lane.id);
		expect(call.querySelector("[data-decision]")).not.toBeNull();
		expect(call.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe(lane.id);
		expect(view.getAllByRole("separator").map((divider) => divider.getAttribute("aria-label"))).toEqual(["Resize Board"]);
	});

	test("a held desk nobody arranged opens with the board at a Worker's board share beside the call, and writes nothing", () => {
		const { region, written } = rememberingDeskOf(undefined);
		expect(region("board")!.style.flexGrow).toBe("4");
		expect(region("chat")!.style.flexGrow).toBe("3");
		expect(written).toEqual([]);
	});

	test("the shares and the rail the asking conversation remembers are how the desk opens", () => {
		const grown = rememberingDeskOf(arranged({ board: 1, chat: 5 }, []));
		expect(grown.region("board")!.style.flexGrow).toBe("1");
		expect(grown.region("chat")!.style.flexGrow).toBe("5");
		cleanup();
		const tucked = rememberingDeskOf(arranged({ board: 4, chat: 3 }, ["board"]));
		expect(tucked.region("board")).toBeNull();
		expect(tucked.view.getByRole("button", { name: "Bring Board back" })).toBeDefined();
		expect(tucked.region("chat")!.querySelector("[data-decision]")).not.toBeNull();
	});

	test("a settled layout is written beside the asking conversation, and the next open stands on it", () => {
		const first = rememberingDeskOf(arranged({ board: 1, chat: 5 }, []));
		fireEvent.doubleClick(first.view.getByRole("separator", { name: "Resize Board" }));
		expect(first.written.map((write) => write.session)).toEqual([lane.id]);
		expect(JSON.parse(first.written[0]!.desk!)).toMatchObject({ v: 3, sizes: { board: 1, chat: 1 }, tucked: ["files"] });
		expect(first.region("chat")!.style.flexGrow).toBe("1");
		cleanup();
		const reopened = rememberingDeskOf(first.written[0]!.desk!);
		expect(reopened.region("board")!.style.flexGrow).toBe("1");
		expect(reopened.region("chat")!.style.flexGrow).toBe("1");
	});

	test("the board's stub brings it back from the rail, and See it on the board still frames the hold's section", () => {
		const { view, written } = rememberingDeskOf(arranged({ board: 4, chat: 3 }, ["board"]));
		fireEvent.click(view.getByRole("button", { name: "Bring Board back" }));
		expect(JSON.parse(written.at(-1)!.desk!).tucked).toEqual(["files"]);
		const rail = view.container.querySelector("[data-decision]") as HTMLElement;
		fireEvent.click(within(rail).getByRole("button", { name: "See it on the board" }));
		expect(JSON.parse(view.container.querySelector("[data-board]")!.getAttribute("data-focus")!)).toMatchObject({ shape: "held-why", element: null });
	});
});

describe("a held self-review and a held fix take the same rail", () => {
	const selfReview = drawOf({ now: NOW, repository: "acme/held-self", prs: [{ number: 3470, author: ME, isDraft: true, remembered: { draft: { event: "REQUEST_CHANGES", findings: 1, heldFor: ["question-open"], why: "unclear whether the cache is meant to be shared" } } }] });

	test("a held self-review of a draft of mine asks nothing on the rail and offers no Send, Discard or Post: it is there to read, and the station runs on", () => {
		const view = deskOf(selfReview, "3470");
		expect(view.container.querySelector("[data-decision]")).toBeNull();
		const card = view.container.querySelector("[data-draft]") as HTMLElement;
		expect(card.textContent).toContain("Self-review");
		expect(within(card).queryAllByRole("button")).toEqual([]);
		expect(view.queryByRole("radio", { name: /Send to the worker|Discard|Post/ })).toBeNull();
	});

	test("an act the station refuses says why on the rail once its countdown ends", async () => {
		const { rail, choice, advance } = heldDeskOf(drawOf({ now: NOW, repository: "acme/held-fix-refused", prs: [mine(3260, { remembered: { landing: { by: "fix", land: false, why: "touches the deadline migration" } } })] }), "3260", "push");
		fireEvent.click(choice(/Push the fix/));
		advance(5_000);
		await waitFor(() => expect(within(rail()).getByRole("alert").textContent).toContain("#3260 has nothing to push"));
	});

	test("a held fix asks whether to push, with the fixer's why; Push counts down and then pushes", async () => {
		const { view, rail, choice, advance, calls } = heldDeskOf(drawOf({ now: NOW, repository: "acme/held-fix", prs: [mine(3260, { ci: "failing", remembered: { landing: { by: "fix", land: false, why: "touches the deadline migration", heldFor: ["bigger-than-ask"] } } })] }), "3260");
		expect((view.container.querySelector("[data-desk] > div") as HTMLElement).textContent).toContain("needs you");
		expect(within(rail()).getByText("Your call · fix held")).toBeDefined();
		expect(rail().querySelector("[data-decision-question]")?.textContent).toBe("Push this fix?");
		expect(whyOf(rail())).toEqual(["The fixer held it because it is bigger than the ask.", "In its words: touches the deadline migration"]);
		expect(choice(/Push the fix/).textContent).toContain("The fixer pushes its commits to brian/the-3260.");
		const below = view.container.querySelector("[data-held-below]") as HTMLElement;
		expect(below.querySelector('[data-gate="ci"]')?.getAttribute("data-tone")).toBe("bad");
		expect(within(below).getByRole("switch", { name: "Auto merge" })).toBeDefined();
		fireEvent.click(choice(/Push the fix/));
		expect((rail().querySelector("[data-undo]") as HTMLElement).textContent).toBe("Pushing the fixUndo");
		expect(within(rail().querySelector("[data-undo]") as HTMLElement).getByRole("progressbar", { name: "Pushing the fix" })).toBeDefined();
		expect(calls()).toEqual([]);
		advance(5_000);
		await waitFor(() => expect(calls()).toEqual([{ action: "push", input: { pr: 3260 } }]));
	});

	test("once Push goes out the call leaves the desk: no Push stands on a rail", async () => {
		const { view, advance, choice, calls } = heldDeskOf(drawOf({ now: NOW, repository: "acme/held-fix-pushed", prs: [mine(3260, { remembered: { landing: { by: "fix", land: false, why: "touches the deadline migration" } } })] }), "3260");
		fireEvent.click(choice(/Push the fix/));
		advance(5_000);
		await waitFor(() => expect(calls()).toEqual([{ action: "push", input: { pr: 3260 } }]));
		expect(view.container.querySelector("[data-decision]")).toBeNull();
		expect(view.queryByRole("radio", { name: /Push the fix/ })).toBeNull();
	});

	test("a worker's question offers its choices on one click — each with what picking it does — and the pick goes to the station by its place once the countdown ends", async () => {
		const options = [{ label: "Keep warn-only", consequence: "Drop the fix; matches the plan.", press: null, guidance: null }, { label: "Stop on stale", consequence: "Push the fix; a hotfix waits for the host.", press: null, guidance: null }];
		const { rail, choice, advance, calls } = heldDeskOf(drawOf({ now: NOW, repository: "acme/held-question", prs: [mine(3261, { remembered: { fix: { state: "question", question: "Should a stale .env stop a deploy?", options } } })] }), "3261");
		expect(rail().querySelector("[data-decision-question]")?.textContent).toBe("Should a stale .env stop a deploy?");
		expect(choice(/Stop on stale/).textContent).toContain("Push the fix; a hotfix waits for the host.");
		fireEvent.click(choice(/Stop on stale/));
		advance(5_000);
		await waitFor(() => expect(calls()).toEqual([{ action: "choose", input: { pr: 3261, option: 1 } }]));
	});

	test("on a worker's question, See it on the board frames the `held-ask` section", () => {
		const { view, rail } = heldDeskOf(drawOf({ now: NOW, repository: "acme/held-question", prs: [mine(3261, { remembered: { session: { id: lane.id, state: "resting" }, fix: { state: "question", question: "Should a stale .env stop a deploy?" } } })] }), "3261");
		fireEvent.click(within(rail()).getByRole("button", { name: "See it on the board" }));
		expect(JSON.parse(view.container.querySelector("[data-board]")!.getAttribute("data-focus")!)).toMatchObject({ shape: "held-ask", element: null });
	});
});

describe("every PR desk stands on its board, the PR's live strip fixed above it", () => {
	const READ_AT = new Date(Date.parse(NOW) - 60_000).toISOString().slice(11, 16);
	const red = (over: Partial<WorldPull> = {}): PrsDraw => drawOf({ now: NOW, repository: "acme/strip", prs: [mine(3300, { ci: "failing", failingChecks: ["unit", "typecheck"], hasConflicts: true, isQueued: true, queuePosition: 2, remembered: { fix: { state: "running", sessionId: lane.id } }, ...over })] });
	const stripOf = (view: ReturnType<typeof render>) => view.container.querySelector("[data-pr-strip]") as HTMLElement;
	const itemOf = (strip: HTMLElement, id: string) => strip.querySelector(`[data-strip-item="${id}"]`) as HTMLElement;
	const regionOf = (view: ReturnType<typeof render>, key: string) => view.container.querySelector(`[data-region="${key}"]`) as HTMLElement;

	test("a PR with no call stands on its worker's board under the strip, beside its facts and the conversation", () => {
		const { view } = heldDeskOf(red(), "3300");
		expect(view.container.querySelector("[data-decision]")).toBeNull();
		const board = regionOf(view, "board");
		expect(board.querySelector("[data-pr-strip]")?.getAttribute("data-pr-strip")).toBe("3300");
		expect(board.querySelector("[data-board]")?.getAttribute("data-board")).toBe(lane.id);
		expect(board.querySelector("[data-board]")?.getAttribute("data-board-id")).toBe("pr");
		expect(board.querySelector("[data-pr-strip] [data-board]")).toBeNull();
		const side = regionOf(view, "chat");
		expect(side.querySelector("[data-next]")).not.toBeNull();
		expect(side.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe(lane.id);
		expect(view.getByRole("complementary", { name: "Pull request and conversation" })).toBeDefined();
		expect(view.getAllByRole("separator").map((divider) => divider.getAttribute("aria-label"))).toEqual(["Resize Board"]);
	});

	test("the strip says the PR's head, CI as the monitor read it with the red checks named, the gates, the merge and the queue, and when the checks were read", () => {
		const { view } = heldDeskOf(red(), "3300");
		const strip = stripOf(view);
		expect(strip.textContent).toContain("#3300 · head 3300");
		expect(itemOf(strip, "ci").textContent).toBe("CI · red · unit, typecheck failed · 2 failed · 1 passed");
		expect(itemOf(strip, "ci").getAttribute("data-tone")).toBe("bad");
		expect(itemOf(strip, "ci").className).toContain("font-semibold");
		for (const gate of ["review", "rebase", "land"]) expect(itemOf(strip, gate)).not.toBeNull();
		expect(itemOf(strip, "rebase").getAttribute("data-tone")).toBe("bad");
		expect(itemOf(strip, "conflicts").textContent).toBe("conflicts with main");
		expect(itemOf(strip, "queue").textContent).toBe("Merge queue · queued · position 2");
		expect(strip.querySelector("[data-strip-freshness]")?.textContent).toBe(`live · updated ${READ_AT} UTC`);
		expect(strip.querySelector("[data-strip-held-for]")).toBeNull();
		expect(strip.querySelector("[style]")).toBeNull();
	});

	test("a read that failed says so with when it was tried, and CI falls back to the page's own read", () => {
		const drawn = red();
		const failed: PrsDraw = { ...drawn, readings: { 3300: { ...drawn.readings[3300]!, checks: { kind: "unavailable", why: "gh timed out", at: Date.parse(NOW), lastGoodAt: null } } } };
		const { view } = heldDeskOf(failed, "3300");
		const strip = stripOf(view);
		expect(strip.querySelector("[data-strip-freshness]")?.textContent).toBe("checks unavailable · gh timed out · tried 12:00 UTC · never read");
		expect(itemOf(strip, "ci").getAttribute("data-tone")).toBe("bad");
		expect(itemOf(strip, "ci").textContent).not.toContain("unit");
	});

	test("a held PR's strip carries the call's eyebrow and what held it, above the board beside the call", () => {
		const { view, rail } = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["first-time"], why: "first review" }), "3676");
		const strip = stripOf(view);
		expect(within(strip).getByText("Your call · review held")).toBeDefined();
		expect(strip.querySelector("[data-strip-held-for]")?.textContent).toBe("held for · it is the first time");
		expect(regionOf(view, "board").contains(strip)).toBe(true);
		expect(regionOf(view, "chat").contains(rail())).toBe(true);
	});

	test("a PR no worker has touched shows the board's empty state under the strip, and the composer that starts one", () => {
		const { view } = heldDeskOf(drawOf({ now: NOW, repository: "acme/strip-none", prs: [mine(3301, { ci: "running" })] }), "3301");
		const board = regionOf(view, "board");
		expect(board.querySelector("[data-pr-strip]")).not.toBeNull();
		expect(within(board).getByText("No worker on this PR yet, so no board")).toBeDefined();
		expect(regionOf(view, "chat").querySelector("[data-first-message]")).not.toBeNull();
		expect(view.container.querySelector("[data-conversation]")).toBeNull();
	});
});

test("the PR desk separates still-owed work from handled work", () => {
	const work = drawOf({ now: NOW, prs: [mine(3260, { ci: "failing", threads: [{ by: "reviewer-alpha", id: "thread-1", lastId: "comment-1" }] })] });
	const view = deskOf(work, "3260");
	const evidence = view.getByRole("region", { name: "Work at this head" });
	expect(within(evidence).getByText("Still owed")).toBeDefined();
	expect(evidence.textContent).toContain("failing CI");
	expect(evidence.textContent).toContain("thread awaits author");
});

test("Explain work runs the same read-only policy action the agents can call", async () => {
	const source: World = { now: NOW, prs: [mine(3260, { ci: "failing" })] };
	const result = explainPr(pullsOf(source)[0]!, DEV, emptyLedger(), lanes, { fixing: "off", reviewing: "off" });
	const calls: Array<{ action: string; input: object }> = [];
	const view = deskOf(drawOf(source), "3260", async (action, input) => { calls.push({ action, input }); return result; });
	fireEvent.click(view.getByRole("button", { name: "Explain work" }));
	await waitFor(() => expect(calls.filter((call) => call.action === "explain")).toEqual([{ action: "explain", input: { pr: 3260 } }]));
	await waitFor(() => expect(view.getByText("switch off")).toBeDefined());
});

describe("a market PR's desk leads with the obligation (ruling 22)", () => {
	test("the lead card says asked you · the wait with Mute and Review; no Next, no Auto merge", () => {
		const view = deskOf(drawOf({ now: NOW, prs: [{ ...asked3473, waitingHours: 31, author: "reviewer-beta" }] }), "3473");
		const lead = view.container.querySelector("[data-lead]") as HTMLElement;
		expect(lead.textContent).toBe("asked you1d agoMuteReview");
		expect(within(lead).getByRole("button", { name: "Review" }).className).toContain("bg-ink");
		expect(view.container.querySelector("[data-next]")).toBeNull();
		expect(view.queryByRole("switch", { name: "Auto merge" })).toBeNull();
		const head = view.container.querySelector("[data-desk] > div") as HTMLElement;
		expect(head.textContent).toContain("needs you");
	});

	test("the lead card names who else GitHub still asks — `@reviewer-gamma also asked` (ruling 22; ledger 311)", () => {
		const view = deskOf(drawOf({ now: NOW, prs: [{ ...asked3473, requestedReviewers: ["reviewer-gamma", ME], waitingHours: 31, author: "reviewer-beta" }] }), "3473");
		const lead = view.container.querySelector("[data-lead]") as HTMLElement;
		expect(lead.textContent).toBe("asked you1d ago · @reviewer-gamma also askedMuteReview");
	});
});

test("a healthy PR offers no Verify outcome, including on a phone desk", () => {
	setScreenWidth(390);
	try {
		const view = deskOf(desk3260(), "3260");
		expect(view.queryByRole("button", { name: "Verify outcome" })).toBeNull();
	} finally { cleanup(); setScreenWidth(1440); }
});

test("phone PR detail keeps its breadcrumb and full-width draft action from overflowing the desk", () => {
	setScreenWidth(390);
	try {
		const view = deskOf(drawOf({ now: NOW, prs: [mine(3260)] }), "3260");
		const header = view.container.querySelector("[data-desk] > div") as HTMLElement;
		expect(within(header).getByText("Pull requests").className).toContain("phone:hidden");
		expect(within(header).getByRole("button", { name: "Convert to draft" }).parentElement?.className).toContain("phone:hidden");
		expect(header.querySelector(".min-w-0.overflow-hidden > .truncate")).not.toBeNull();
		fireEvent.click(within(header).getByRole("button", { name: "More" }));
		expect(within(document.body).getByRole("menuitem", { name: "Convert to draft" })).toBeDefined();
		expect(view.getByRole("region", { name: "Work at this head" }).className).not.toMatch(/min-w-\[/);
	} finally { cleanup(); setScreenWidth(1440); }
});

 test("phone PR menu actions survive pointerdown and the menu closes with Escape", async () => {
  setScreenWidth(390);
  try {
   const calls: string[] = [];
   const view = pageOf(drawOf({ ...world, repository: "acme/phone-menu" }), async (action) => { calls.push(action); return {}; });
   fireEvent.click(view.getByRole("button", { name: "More on #3473" }));
   const mute = view.getByRole("menuitem", { name: "Mute" });
   fireEvent.pointerDown(mute);
   expect(mute.isConnected).toBe(true);
   fireEvent.click(mute);
   await waitFor(() => expect(calls).toContain("mute"));
   fireEvent.click(view.getByRole("button", { name: "More on #3394" }));
   fireEvent.keyDown(document, { key: "Escape" });
   expect(view.queryByRole("menu", { name: "#3394" })).toBeNull();
  } finally { cleanup(); setScreenWidth(1440); }
 });

describe("a session's desk on the PRs page", () => {
	function LeadBoards({ address }: { readonly address: { readonly session: string } }) {
		return <div data-board={address.session} />;
	}

	test("opens on the session's board beside its conversation — the lead's too, so the wider picture it draws stands in view", () => {
		const lead = { ...lane, id: "sess-lead", callsign: "called-lead", displayName: "Fixers lead", refs: [{ kind: "fixers-lead", id: "lead" }] } as Session;
		const drawn = desk3260();
		const view = render(
			<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: drawn, sessions: [lead] } as unknown as TendViewRuntime["station"] }}>
				<TimersContext.Provider value={manualClock().timers}>
					<Desk {...deskProps(sessionKey("sess-lead"))} sessions={[lead] as unknown as DeskArgs["sessions"]} draw={drawn} Boards={LeadBoards as unknown as DeskArgs["Boards"]} />
				</TimersContext.Provider>
			</TendViewProvider>,
		);
		const desk = view.container.querySelector('[data-session-desk="sess-lead"]') as HTMLElement;
		expect(desk.querySelector('[data-region="board"] [data-board="sess-lead"]')).not.toBeNull();
		expect(desk.querySelector('[data-region="chat"] [data-conversation="sess-lead"]')).not.toBeNull();
		expect(view.queryByText(/is not on the board/)).toBeNull();
	});
});

describe("the desk sends the fixer to Workers, and holds the PR's own presses", () => {
	const resting = () => drawOf({ now: NOW, prs: [mine(3260, { remembered: { fix: { state: "stopped", sessionId: lane.id } } })] });
	const deskWith = (drawn: PrsDraw, dispatch: DeskArgs["dispatch"], opened: Array<[string, string]> = []) =>
		render(
			<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
				<Desk {...deskProps("3260")} draw={drawn} dispatch={dispatch} stage={{ ...stage, openSession: (id, how) => opened.push([id, how]) }} />
			</TendViewProvider>,
		);

	test("the desk names the PR's one author Worker and one reviewer, and each opens its conversation", () => {
		const reviewer = { ...lane, id: "w-review", displayName: "#3260 · self-review" } as Session;
		const drawn = drawOf({ now: NOW, prs: [mine(3260, { remembered: { fix: { state: "stopped", sessionId: lane.id } } })] });
		const row = { ...drawn.rows[0]!, workers: { author: lane.id, reviewer: reviewer.id } };
		const two = { ...drawn, rows: [row] };
		const opened: Array<[string, string]> = [];
		const view = render(
			<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: two, sessions: [lane, reviewer] } as unknown as TendViewRuntime["station"] }}>
				<Desk {...deskProps("3260")} draw={two} stage={{ ...stage, openSession: (id, how) => opened.push([id, how]) }} />
			</TendViewProvider>,
		);
		expect(view.container.querySelector("[data-workers]")?.textContent).toBe("Author: #3300 · fixing the registryReviewer: #3260 · self-review");
		fireEvent.click(view.getByRole("button", { name: "#3260 · self-review" }));
		expect(opened).toEqual([["w-review", "replace"]]);
	});

	test("Send to Workers moves the fixer, and this tab becomes its conversation in Workers", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const opened: Array<[string, string]> = [];
		const view = deskWith(resting(), async (action, input) => { calls.push({ action, input }); return action === "to-workers" ? { pr: 3260, sessionId: lane.id, status: "moved" } : {}; }, opened);
		fireEvent.click(view.getByRole("button", { name: "Send to Workers" }));
		await waitFor(() => expect(opened).toEqual([[lane.id, "replace"]]));
		expect(calls.filter((call) => call.action !== "refresh")).toEqual([{ action: "to-workers", input: { pr: 3260 } }]);
	});

	test("a fix queued behind a session's lease offers to open that session", () => {
		const drawn = resting();
		const leased = { ...drawn, rows: drawn.rows.map((row) => ({ ...row, pending: "fix" as const, waits: ["its lease is with THE-6096 lead (rebase, merge) · 3h"], leaseSession: { id: "sess-1", name: "THE-6096 lead" } })) };
		const opened: Array<[string, string]> = [];
		const view = deskWith(leased, async () => ({}), opened);
		expect(view.getByText(/^Queued: /).textContent).toContain("Queued: its lease is with THE-6096 lead (rebase, merge) · 3h.");
		fireEvent.click(view.getByRole("button", { name: "Open THE-6096 lead" }));
		expect(opened).toEqual([["sess-1", "replace"]]);
	});

	const leasedAs = (lease: Omit<NonNullable<Row["lease"]>, "targets" | "blockers"> & Partial<Pick<NonNullable<Row["lease"]>, "blockers">> | null): PrsDraw => {
		const drawn = resting();
		return { ...drawn, leaseSessions: [{ id: "sess-2", name: "plucky-vole", title: null }], rows: drawn.rows.map((row) => ({ ...row, lease: lease === null ? null : { targets: [], blockers: [], ...lease } })) };
	};
	const station = { kind: "station" as const, name: "Pull Requests" };
	const asking = { id: "sess-2", name: "plucky-vole", why: "push Pack 3" };
	const leaseLine = (view: ReturnType<typeof deskWith>) => view.container.querySelector("[data-lease]")?.textContent;

	test("an open blocker shows on the lease line with an Unblock press that clears it", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = deskWith(leasedAs({ holder: station, asks: [], idleSince: null, blockers: [{ id: "blocker-1", words: "blocker 'waits on Brian's GC naming decision' set by sandy-bear" }] }), async (action, input) => { calls.push({ action, input }); return {}; });
		expect(view.container.querySelector("[data-blocker]")?.textContent).toContain("Held by blocker 'waits on Brian's GC naming decision' set by sandy-bear");
		fireEvent.click(view.getByRole("button", { name: "Unblock" }));
		await waitFor(() => expect(calls.filter((call) => call.action === "unblock")).toEqual([{ action: "unblock", input: { pr: 3260, id: "blocker-1" } }]));
	});

	test("the lease line names the station, a session, or a free lease, and an open ask", () => {
		expect(leaseLine(deskWith(leasedAs({ holder: station, asks: [], idleSince: null }), async () => ({})))).toBe("Lease: Pull Requests");
		cleanup();
		const opened: Array<[string, string]> = [];
		const held = deskWith(leasedAs({ holder: { kind: "session", id: "sess-1", name: "gilded-egret" }, asks: [], idleSince: null }), async () => ({}), opened);
		expect(leaseLine(held)).toBe("Lease: gilded-egret");
		fireEvent.click(within(held.container.querySelector("[data-lease]") as HTMLElement).getByRole("button", { name: "gilded-egret" }));
		expect(opened).toEqual([["sess-1", "replace"]]);
		cleanup();
		expect(leaseLine(deskWith(leasedAs({ holder: null, asks: [], idleSince: null }), async () => ({})))).toBe("Lease: free: the next writer takes it");
		cleanup();
		expect(leaseLine(deskWith(leasedAs({ holder: { kind: "session", id: "sess-1", name: "gilded-egret" }, asks: [], idleSince: "2026-10-28T17:40:00.000Z" }), async () => ({})))).toBe("Lease: held by idle gilded-egret since 17:40 UTC");
		cleanup();
		expect(leaseLine(deskWith(leasedAs({ holder: station, asks: [asking], idleSince: null }), async () => ({})))).toBe("Lease: Pull Requests · plucky-vole asks: push Pack 3");
	});

	test("Give lease to… reassigns the lease after the confirm, to a session or to Pull Requests, a free one too", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = deskWith(leasedAs({ holder: station, asks: [], idleSince: null }), async (action, input) => { calls.push({ action, input }); return {}; });
		openMenu(view.getByRole("button", { name: "Give lease to…" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Other sessions…" }));
		fireEvent.click(view.getByRole("option", { name: /plucky-vole/ }));
		const asked = view.getByRole("alertdialog", { name: "Give #3260's lease to plucky-vole?" });
		fireEvent.click(within(asked).getByRole("button", { name: "Give lease" }));
		await waitFor(() => expect(calls.filter((call) => call.action === "reassignLease")).toEqual([{ action: "reassignLease", input: { pr: 3260, to: "sess-2" } }]));
		cleanup();
		calls.length = 0;
		const free = deskWith(leasedAs({ holder: null, asks: [], idleSince: null }), async (action, input) => { calls.push({ action, input }); return {}; });
		openMenu(free.getByRole("button", { name: "Give lease to…" }));
		fireEvent.click(free.getByRole("menuitem", { name: "Pull requests" }));
		fireEvent.click(within(free.getByRole("alertdialog", { name: "Give #3260's lease to Pull requests?" })).getByRole("button", { name: "Give lease" }));
		await waitFor(() => expect(calls.filter((call) => call.action === "reassignLease")).toEqual([{ action: "reassignLease", input: { pr: 3260, to: "fixers" } }]));
	});

	describe("Give lease to… offers the PR's own sessions first, and keeps the rest behind a search", () => {
		const SESSION_ID = /[0-9a-f]{8}-[0-9a-f]{4}/;
		const unrelated = Array.from({ length: 80 }, (_, index) => ({ id: `sess-other-${index}`, name: `other-${index}`, title: null }));
		const offered = (targets: NonNullable<Row["lease"]>["targets"]): PrsDraw => {
			const drawn = resting();
			return { ...drawn, leaseSessions: [...unrelated.slice(0, 40), { id: "sess-wren", name: "dusky-wren", title: "Pack 4 schema" }, ...targets.map((target) => ({ id: target.id, name: target.name, title: null })), ...unrelated.slice(40)], rows: drawn.rows.map((row) => ({ ...row, lease: { holder: station, asks: [asking], idleSince: null, targets, blockers: [] } })) };
		};
		const menuOf = (view: ReturnType<typeof deskWith>) => {
			openMenu(view.getByRole("button", { name: "Give lease to…" }));
			return view.getAllByRole("menuitem").map((item) => [...item.querySelectorAll("span")].map((span) => span.textContent).filter((text) => text !== "").join(" — "));
		};
		const TARGETS = [
			{ id: "sess-2", name: "plucky-vole", why: "asks: push Pack 3" },
			{ id: "sess-stork", name: "tawny-stork", why: "works on #3260" },
			{ id: "sess-egret", name: "gilded-egret", why: "supervises it" },
			{ id: "sess-yak", name: "sage-yak", why: "Fixers lead" },
		];

		test("the asker, the PR's Worker, its supervisor, the lead and Pull Requests come first, labelled, then Other sessions…, and nothing reads as a raw id", () => {
			const view = deskWith({ ...offered(TARGETS), rows: offered(TARGETS).rows.map((row) => ({ ...row, lease: { ...row.lease!, holder: null } })) }, async () => ({}));
			const items = menuOf(view);
			expect(items).toEqual(["plucky-vole — asks: push Pack 3", "tawny-stork — works on #3260", "gilded-egret — supervises it", "sage-yak — Fixers lead", "Pull requests", "Other sessions…"]);
			expect(items.filter((item) => SESSION_ID.test(item))).toEqual([]);
		});

		test("Other sessions… finds a session by part of its callsign or its title, and gives the lease after the confirm", async () => {
			const calls: Array<{ action: string; input: object }> = [];
			const view = deskWith(offered(TARGETS), async (action, input) => { calls.push({ action, input }); return {}; });
			menuOf(view);
			fireEvent.click(view.getByRole("menuitem", { name: "Other sessions…" }));
			const search = view.getByRole("combobox", { name: "Other sessions…" });
			expect(view.queryByRole("option", { name: /tawny-stork/ })).toBeNull();
			fireEvent.input(search, { target: { value: "WREN" } });
			expect(view.getAllByRole("option").map((option) => option.textContent)).toEqual(["dusky-wrenPack 4 schema"]);
			fireEvent.input(search, { target: { value: "schema" } });
			fireEvent.click(view.getByRole("option", { name: /dusky-wren/ }));
			fireEvent.click(within(view.getByRole("alertdialog", { name: "Give #3260's lease to dusky-wren?" })).getByRole("button", { name: "Give lease" }));
			await waitFor(() => expect(calls.filter((call) => call.action === "reassignLease")).toEqual([{ action: "reassignLease", input: { pr: 3260, to: "sess-wren" } }]));
		});

		test("with no session on the PR, the menu says so and still offers Pull Requests and Other sessions…", () => {
			const view = deskWith({ ...offered([]), rows: offered([]).rows.map((row) => ({ ...row, lease: { ...row.lease!, holder: null } })) }, async () => ({}));
			expect(menuOf(view)).toEqual(["No session works on #3260", "Pull requests", "Other sessions…"]);
		});
	});

	test("Grant and Deny settle an open ask with the asker", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = deskWith(leasedAs({ holder: station, asks: [asking], idleSince: null }), async (action, input) => { calls.push({ action, input }); return {}; });
		fireEvent.click(view.getByRole("button", { name: "Grant to plucky-vole" }));
		await waitFor(() => expect(calls.filter((call) => call.action === "decideLease")).toEqual([{ action: "decideLease", input: { pr: 3260, verdict: "grant", to: "plucky-vole", reason: "Brian granted it from the Fixers page." } }]));
		cleanup();
		calls.length = 0;
		const denying = deskWith(leasedAs({ holder: station, asks: [asking], idleSince: null }), async (action, input) => { calls.push({ action, input }); return {}; });
		fireEvent.click(denying.getByRole("button", { name: "Deny" }));
		await waitFor(() => expect(calls.filter((call) => call.action === "decideLease")).toEqual([{ action: "decideLease", input: { pr: 3260, verdict: "deny", to: "plucky-vole", reason: "Brian denied it from the Fixers page." } }]));
	});

	test("its ⋯ rebases and squashes the PR", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = deskWith(resting(), async (action, input) => { calls.push({ action, input }); return {}; });
		openMenu(view.getByRole("button", { name: "More" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Rebase onto main" }));
		openMenu(view.getByRole("button", { name: "More" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Squash to one commit" }));
		await waitFor(() => expect(calls.filter((call) => call.action !== "refresh")).toEqual([{ action: "rebase", input: { pr: 3260 } }, { action: "squash", input: { pr: 3260 } }]));
	});

	test("its ⋯ turns auto-merge on, its Draft switch converts it, and it closes the PR only after the confirm", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = deskWith(resting(), async (action, input) => { calls.push({ action, input }); return {}; });
		openMenu(view.getByRole("button", { name: "More" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Turn auto-merge on" }));
		await waitFor(() => expect(calls.filter((call) => call.action !== "refresh")).toEqual([{ action: "auto-merge", input: { pr: 3260, on: true } }]));
		const draft = view.getByRole("switch", { name: "Convert to draft" });
		expect(draft.getAttribute("aria-checked")).toBe("false");
		fireEvent.click(draft);
		await waitFor(() => expect(calls.filter((call) => call.action === "set-draft")).toEqual([{ action: "set-draft", input: { pr: 3260, draft: true } }]));
		openMenu(view.getByRole("button", { name: "More" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Close pull request" }));
		const asked = view.getByRole("alertdialog", { name: "Close #3260 without merging?" });
		fireEvent.click(within(asked).getByRole("button", { name: "Close pull request" }));
		await waitFor(() => expect(calls.filter((call) => call.action === "close")).toEqual([{ action: "close", input: { pr: 3260, confirmed: true } }]));
	});
});

describe("every press shows at once, however long GitHub takes", () => {
	const held = () => {
		const gate = Promise.withResolvers<object>();
		const calls: Array<{ action: string; input: object }> = [];
		const dispatch = async (action: string, input: object): Promise<object> => {
			calls.push({ action, input });
			return action === "refresh" ? {} : gate.promise;
		};
		return { gate, calls, dispatch };
	};
	const lineOf = (view: ReturnType<typeof render>, number: number) => view.container.querySelector(`[data-pr="${number}"]`) as HTMLElement;

	test("Merge on a ready row says auto merge on at once, its press gone; refused, Merge is back", async () => {
		const { gate, dispatch } = held();
		const view = pageOf(drawOf({ now: NOW, repository: "acme/at-once-merge", prs: [mine(3080, { isApproved: true })] }), dispatch);
		fireEvent.click(within(lineOf(view, 3080)).getByRole("button", { name: "Merge" }));
		expect(within(lineOf(view, 3080)).queryByRole("button", { name: "Merge" })).toBeNull();
		expect(lineOf(view, 3080).querySelector('[data-tag="auto-merge"]')?.textContent).toBe("auto-merge");
		gate.reject(new Error("GitHub said the PR is in clean status"));
		await waitFor(() => expect(within(lineOf(view, 3080)).getByRole("button", { name: "Merge" })).toBeDefined());
	});

	test("the desk's Auto merge switch flips at once, and back with the refusal beside it", async () => {
		const { gate, dispatch } = held();
		const view = deskOf(drawOf({ now: NOW, repository: "acme/at-once-switch", prs: [mine(3260, { isApproved: true })] }), "3260", dispatch);
		fireEvent.click(view.getAllByRole("switch", { name: "Auto merge" })[0]!);
		expect(view.getAllByRole("switch", { name: "Auto merge" })[0]!.getAttribute("aria-checked")).toBe("true");
		gate.reject(new Error("Auto merge is not allowed for this repository"));
		await waitFor(() => {
			expect(view.getAllByRole("switch", { name: "Auto merge" })[0]!.getAttribute("aria-checked")).toBe("false");
			expect(view.container.textContent).toContain("Auto merge is not allowed for this repository");
		});
	});

	test("the kept self-review stays on the desk to read, with no press beside it", () => {
		const view = deskOf(drawOf({ now: NOW, repository: "acme/at-once-review", prs: [mine(3260, { remembered: { landing: { by: "self-review", land: true, why: "clean and small", verdict: "APPROVE" }, kept: { event: "APPROVE", summary: "Small and covered; nothing to change.", why: "clean and small" } } })] }), "3260");
		const card = view.container.querySelector("[data-draft]") as HTMLElement;
		expect(card.textContent).toContain("Small and covered; nothing to change.");
		expect(within(card).queryAllByRole("button")).toEqual([]);
	});

	test("Mute files the row as muted at once", () => {
		const { dispatch } = held();
		const view = pageOf(drawOf({ now: NOW, repository: "acme/at-once-mute", prs: [mine(3080, { isApproved: true })] }), dispatch);
		openMenu(within(lineOf(view, 3080)).getByRole("button", { name: "More on #3080" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Mute" }));
		const idle = headerOf(view, "idle");
		if (idle.getAttribute("aria-expanded") === "false") fireEvent.click(idle);
		expect(factOf(lineOf(view, 3080))).toBe("muted");
		expect(within(lineOf(view, 3080)).getByRole("button", { name: "Unmute" })).toBeDefined();
	});

	test("Unmute pressed while Mute is still on its way takes the row back out of muted at once", () => {
		const { calls, dispatch } = held();
		const view = pageOf(drawOf({ now: NOW, repository: "acme/at-once-unmute", prs: [mine(3080, { isApproved: true })] }), dispatch);
		openMenu(within(lineOf(view, 3080)).getByRole("button", { name: "More on #3080" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Mute" }));
		const idle = headerOf(view, "idle");
		if (idle.getAttribute("aria-expanded") === "false") fireEvent.click(idle);
		fireEvent.click(within(lineOf(view, 3080)).getByRole("button", { name: "Unmute" }));
		expect(factOf(lineOf(view, 3080))).not.toBe("muted");
		expect(lineOf(view, 3080).textContent).toContain("unmuting");
		expect(calls.filter((call) => call.action !== "refresh").map((call) => call.action)).toEqual(["mute", "unmute"]);
	});

	test("Close says closing on the row at once, once confirmed", () => {
		const { dispatch } = held();
		const view = pageOf(drawOf({ now: NOW, repository: "acme/at-once-close", prs: [mine(3080, { isApproved: true })] }), dispatch);
		openMenu(within(lineOf(view, 3080)).getByRole("button", { name: "More on #3080" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Close pull request" }));
		fireEvent.click(within(view.getByRole("alertdialog")).getByRole("button", { name: "Close pull request" }));
		expect(lineOf(view, 3080).textContent).toContain("closing");
	});

	test("a mode switch takes the new mode at once, and goes back with the refusal beside it", async () => {
		const { gate, dispatch } = held();
		const slot = document.createElement("span");
		document.body.appendChild(slot);
		const drawn = drawOf({ ...world, repository: "acme/at-once-modes" });
		render(
			<TendViewProvider runtime={{ ...prsRuntime, station: { ...prsRuntime.station, draw: drawn } as unknown as TendViewRuntime["station"], titleActions: slot }}>
				<PrsView draw={drawn} sessions={[]} frame={null} dispatch={dispatch} stage={stage} />
			</TendViewProvider>,
		);
		const fixing = () => within(slot).getByRole("switch", { name: "Auto-fix" });
		fireEvent.click(fixing());
		expect(fixing().getAttribute("aria-checked")).toBe("true");
		gate.reject(new Error("The Fixing switch is held by another machine"));
		await waitFor(() => {
			expect(fixing().getAttribute("aria-checked")).toBe("false");
			expect(slot.textContent).toContain("The Fixing switch is held by another machine");
		});
		slot.remove();
	});
});

describe("Brian's reviewer rule on the PRs page", () => {
	const tarun = { logins: ["tarun"], project: { id: "p", name: "Payments" }, setAt: 0, setBy: "brian" };

	test("while a rule is set, a standing line names it at the top, and its Clear clears it; with none, no line", async () => {
		const calls: { action: string; input: unknown }[] = [];
		const ruled = pageOf({ ...draw, reviewerRule: tarun }, async (action, input) => { calls.push({ action, input }); return {}; });
		const line = ruled.container.querySelector("[data-reviewer-rule]") as HTMLElement;
		expect(line.textContent).toContain("Reviewer rule: @tarun · your ready, green PRs · project Payments");
		fireEvent.click(within(line).getByRole("button", { name: "Clear" }));
		await waitFor(() => expect(calls).toContainEqual({ action: "clearReviewerRule", input: {} }));
		cleanup();
		expect(pageOf(draw).container.querySelector("[data-reviewer-rule]")).toBeNull();
	});

	test("the ⋯ entry opens a command mode where typed logins set the rule for all PRs or one project", async () => {
		const calls: { action: string; input: unknown }[] = [];
		const modes: import("tend/kit").CommandCenterMode[] = [];
		const projects = [{ id: "p", name: "Payments" }];
		render(
			<TendViewProvider runtime={prsRuntime}>
				<PrsView draw={{ ...draw, projects }} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={{ ...stage, openRequest: { id: 1, key: "reviewer-rule" }, consumeOpenRequest: () => {}, openCommandCenter: (mode) => { modes.push(mode); return () => {}; } }} />
			</TendViewProvider>,
		);
		await waitFor(() => expect(modes).toHaveLength(1));
		const [section] = modes[0]!.search("@tarun");
		expect(section?.rows.map((row) => row.title)).toEqual(["Request @tarun on your ready, green PRs", "Request @tarun on your ready, green PRs in Payments"]);
		act(() => { section?.rows[1]?.onSelect(); });
		await waitFor(() => expect(calls).toContainEqual({ action: "setReviewerRule", input: { logins: ["tarun"], project: "p" } }));
		expect(modes[0]!.search("")[0]?.rows[0]).toMatchObject({ disabled: true });
	});
});
