
import { openMenu, setScreenWidth } from "../../testing/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "../../../../../packages/renderer/test-support/render";

import { sessionKey, TendViewProvider, type CommandCenterMode, type RegionStage, type TendViewRuntime } from "tend/kit";

import BacklogView from "./region";
import { Desk } from "./tend.view";
import { drawOf } from "./testing/board";
import { NOW, type World, type WorldTicket } from "./testing/world";
import { NOT_DONE, type BacklogDrawLike, type DrawnRow } from "./presentation";
import { hoverVerbsOf } from "./verbs";

afterEach(() => { cleanup(); setScreenWidth(1440); window.localStorage.clear(); });

type Session = TendViewRuntime["station"]["sessions"][number];
const specWorker: Session = {
	id: "spec-1",
	displayName: "THE-1 · spec",
	alive: true,
	machine: "dev-example",
	terminal: "zellij",
	mail: { revision: 0, count: 0 },
	card: { station: null, agent: null },
	conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
} as unknown as Session;

const runtimeOf = (draw: BacklogDrawLike | null): TendViewRuntime => ({
	station: { id: "backlog", title: "Backlog", updatedRevision: 0, draw, view: null, sessions: [specWorker], frame: null } as unknown as TendViewRuntime["station"],
	titleId: "backlog-title",
	now: Date.parse(NOW),
});

type Happened =
	| { kind: "dispatched"; action: string; input: object }
	| { kind: "opened"; key: string; how?: string }
	| { kind: "closed" }
	| { kind: "sessionOpened"; id: string; how: string; options?: object }
	| { kind: "deskOpened"; station: string; desk: string; how?: string }
	| { kind: "centerOpened"; title: string };

const stageOf = (happened: Happened[], key: string | null = null) => {
	let mode: CommandCenterMode | null = null;
	const stage: RegionStage = {
		key,
		open: (opened, how) => { happened.push({ kind: "opened", key: opened, ...(how === undefined ? {} : { how }) }); },
		close: () => { happened.push({ kind: "closed" }); },
		openSession: (id, how, options) => { happened.push({ kind: "sessionOpened", id, how, ...(options === undefined ? {} : { options }) }); },
		openDesk: (target, how) => { happened.push({ kind: "deskOpened", station: target.station, desk: target.desk, ...(how === undefined ? {} : { how }) }); },
		openCommandCenter: (opened) => { mode = opened; happened.push({ kind: "centerOpened", title: opened.title }); return () => {}; },
	};
	return { stage, center: () => mode as CommandCenterMode | null };
};

function FakeConversation({ sessionId, head }: { readonly sessionId: string; readonly head?: React.ReactNode }) {
	return <div data-conversation={sessionId}>{head}</div>;
}

const tickets: WorldTicket[] = [
	{ id: "THE-1", title: "Stream the board", status: "inProgress", priority: "medium", project: "Tend", updatedHoursAgo: 3, remembered: { specced: true, sessions: { spec: { id: "spec-1", state: "resting" } }, spec: { body: "## Spec\nStream it.", hoursAgo: 2 } } },
	{ id: "THE-2", title: "Rename the relay", status: "inProgress", priority: "high", remembered: { specced: true, sessions: { start: { id: "builder-2" } }, ask: { id: "ask-2", from: "builder-2", question: "Keep the old name as an alias?", kind: "confirm", options: ["Yes", "No"] } } },
	{ id: "THE-3", title: "Fold the sidebar", status: "prioritized", priority: "medium", remembered: { landing: { by: "start", land: false, why: "touches auth" }, specced: true, sessions: { start: { id: "builder-3", state: "resting" } } } },
	{ id: "THE-4", title: "Split the queue", status: "inProgress", priority: "urgent", remembered: { draft: { body: "## Spec\nSplit it." } } },
	{ id: "THE-5", title: "Retire Planner", status: "backlog", remembered: { gaveUp: true } },
	{ id: "THE-6", title: "A ticket nobody read", status: "backlog", priority: "low", project: "Tend" },
	{ id: "THE-7", title: "Ship the desk", status: "inReview", priority: "high", remembered: { specced: true, sessions: { start: { id: "builder-7", state: "resting" } }, pr: { id: "#212", url: "https://github.com/acme/repo/pull/212" } } },
	{ id: "THE-8", title: "Not this quarter", status: "backlog", remembered: { muted: true } },
	{ id: "THE-9", title: "Sent back by its builder", status: "inProgress", priority: "low", remembered: { backToSpec: ["Which relay?"] } },
	{ id: "THE-10", title: "The board's children", status: "inProgress", priority: "none", remembered: { specced: true } },
	{ id: "THE-11", title: "A child on the same plate", status: "inProgress", parent: "THE-10", remembered: { specced: true, sessions: { start: { id: "builder-11" } } } },
	{ id: "THE-12", title: "A child filed later", status: "backlog", parent: "THE-10" },
	{ id: "THE-13", title: "A start the daemon refused", status: "inProgress", priority: "low", remembered: { specced: true, refusal: "no seat free on dev-example" } },
	{ id: "THE-14", title: "A spec the worker landed", status: "inProgress", priority: "low", remembered: { specced: true, landing: { by: "spec", land: true, why: "one screen, the ticket named the file" } } },
	{ id: "THE-15", title: "A build the worker landed", status: "inReview", priority: "low", remembered: { specced: true, landing: { by: "start", land: true, why: "two files, tests green" }, sessions: { start: { id: "builder-15", state: "resting" } }, pr: { id: "#214", url: "https://github.com/acme/repo/pull/214" } } },
];
const world: World = { now: NOW, switches: { speccing: "on", starting: "off" }, tickets };

const slotOf = () => {
	const slot = document.createElement("span");
	slot.setAttribute("data-title-slot", "");
	document.body.appendChild(slot);
	return slot;
};

const mount = (drawn: BacklogDrawLike | null, happened: Happened[] = [], key: string | null = null, answers: Readonly<Record<string, object>> = {}) => {
	const { stage, center } = stageOf(happened, key);
	const slot = slotOf();
	const view = render(
		<TendViewProvider runtime={{ ...runtimeOf(drawn), titleActions: slot }}>
			<BacklogView draw={drawn} sessions={[]} frame={null} dispatch={async (action, input) => { happened.push({ kind: "dispatched", action, input }); return answers[action] ?? {}; }} stage={stage} />
		</TendViewProvider>,
	);
	return { view, happened, stage, center, slot };
};

afterEach(() => { for (const slot of document.querySelectorAll("[data-title-slot]")) slot.remove(); });

const plateOf = (view: ReturnType<typeof render>, id: string): HTMLElement => view.container.querySelector(`[data-plate="${id}"]`) as HTMLElement;
const headerOf = (view: ReturnType<typeof render>, id: string): HTMLElement => plateOf(view, id).querySelector("button[aria-expanded]") as HTMLElement;
const lineOf = (view: ReturnType<typeof render>, id: string): HTMLElement => view.container.querySelector(`[data-ticket-row="${id}"]`) as HTMLElement;
const leadOf = (view: ReturnType<typeof render>, id: string): string | null => lineOf(view, id).querySelector("[data-lead] button")?.textContent ?? null;
const headlineOf = (view: ReturnType<typeof render>, id: string): string => lineOf(view, id).querySelector("[data-headline]")?.textContent ?? "";
const dispatched = (happened: Happened[]) => happened.filter((event): event is Extract<Happened, { kind: "dispatched" }> => event.kind === "dispatched").map(({ action, input }) => ({ action, input }));

describe("the Backlog page", () => {
	test("prints the populated plates in order, Later and Not now folded with their counts and facts inline, column headers on every open plate", () => {
		const { view } = mount(drawOf(world));
		expect([...view.container.querySelectorAll("[data-plate]")].map((plate) => plate.getAttribute("data-plate"))).toEqual(["now", "next", "later", "notNow"]);
		expect(headerOf(view, "now").textContent).toBe("Now10");
		expect(headerOf(view, "next").textContent).toBe("Next1");
		expect(headerOf(view, "later").textContent).toBe("Later3specced 0 · no spec 3");
		expect(headerOf(view, "notNow").textContent).toBe("Not now1specced 0 · no spec 1");
		expect(headerOf(view, "later").getAttribute("aria-expanded")).toBe("false");
		expect(plateOf(view, "later").querySelectorAll("[data-ticket-row]")).toHaveLength(0);
		expect(plateOf(view, "now").querySelector("[data-column-headers]")?.textContent).toBe("TitleProjectStatusAge");
		expect(plateOf(view, "later").querySelector("[data-column-headers]")).toBeNull();
		fireEvent.click(headerOf(view, "later"));
		expect(plateOf(view, "later").querySelectorAll("[data-ticket-row]")).toHaveLength(3);
		expect(plateOf(view, "later").querySelector("[data-column-headers]")).not.toBeNull();
	});

	test("one line per ticket: the dot, the priority glyph, the id as a link to Linear, the title, the project, the headline in its tone, the age, the lead", () => {
		const { view } = mount(drawOf(world));
		const line = lineOf(view, "THE-1");
		expect(line.querySelector("[data-state]")?.getAttribute("data-state")).toBe("resting");
		expect(line.querySelector("[data-priority]")?.getAttribute("aria-label")).toBe("Priority · Medium");
		expect(line.querySelector("a")?.getAttribute("href")).toBe("https://linear.app/the/issue/THE-1");
		expect(line.querySelector("a")?.getAttribute("aria-label")).toBe("THE-1 in Linear");
		expect(line.textContent).toContain("Stream the board");
		expect(line.textContent).toContain("Tend");
		expect(headlineOf(view, "THE-1")).toBe("Specced");
		expect(line.textContent).toContain("3h");
		expect(leadOf(view, "THE-1")).toBe("Start");
	});

	test("the priority glyph: Urgent alone is coloured — an amber square with a `!`; High, Medium and Low fill three, two and one of three grey bars; None fills none", () => {
		const { view } = mount(drawOf(world));
		const glyphOf = (id: string) => lineOf(view, id).querySelector("[data-priority]") as SVGElement;
		const bars = (id: string) => [...glyphOf(id).querySelectorAll("[data-bar]")].map((bar) => bar.getAttribute("data-bar"));
		expect(glyphOf("THE-4").getAttribute("aria-label")).toBe("Priority · Urgent");
		expect(glyphOf("THE-4").querySelector("[data-urgent]")).not.toBeNull();
		expect(bars("THE-4")).toEqual([]);
		expect(glyphOf("THE-2").getAttribute("aria-label")).toBe("Priority · High");
		expect(bars("THE-2")).toEqual(["filled", "filled", "filled"]);
		expect(glyphOf("THE-2").innerHTML).not.toContain("amber");
		expect(bars("THE-1")).toEqual(["filled", "filled", "empty"]);
		expect(bars("THE-9")).toEqual(["filled", "empty", "empty"]);
		expect(bars("THE-10")).toEqual(["empty", "empty", "empty"]);
		expect(glyphOf("THE-10").querySelector("[data-urgent]")).toBeNull();
	});

	test("the #PR chip rides the title cell, so a row with one has the headers' columns and its neighbours'", () => {
		const { view } = mount(drawOf(world));
		const headers = plateOf(view, "now").querySelector("[data-column-headers]") as HTMLElement;
		const withChip = lineOf(view, "THE-7");
		expect(withChip.querySelector(":scope > span:nth-child(5) [data-ref-chip='#212']")).not.toBeNull();
		expect(withChip.children).toHaveLength(headers.children.length);
		expect(lineOf(view, "THE-1").children).toHaveLength(headers.children.length);
	});

	test("an unreadable backlog.json shows the way back instead of the plates, with nothing to press", () => {
		const why = "backlog.json was written by an older Tend and carries no rules ledger. Stop its workers in that build, then rename backlog.json away and start this one again.";
		const { view } = mount({ ...drawOf(world), unreadable: why });
		expect(view.getByRole("status").textContent).toBe(why);
		expect(view.container.querySelector("[data-plate]")).toBeNull();
		expect(view.queryByRole("button")).toBeNull();
	});

	test("the page stands on the last draw: a tick that hands none keeps the same page node and its rows, and only the first paint is the skeleton", () => {
		const { stage } = stageOf([]);
		const pageOf = (drawn: BacklogDrawLike | null) => (
			<TendViewProvider runtime={runtimeOf(drawn)}>
				<BacklogView draw={drawn} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
			</TendViewProvider>
		);
		const view = render(pageOf(null));
		expect(view.container.querySelector("[data-backlog-page]")).toBeNull();
		expect(view.container.querySelector("[aria-busy='true']")).not.toBeNull();
		view.rerender(pageOf(drawOf(world)));
		const page = view.container.querySelector("[data-backlog-page]") as HTMLElement;
		expect(page).not.toBeNull();
		view.rerender(pageOf(null));
		expect(view.container.querySelector("[data-backlog-page]")).toBe(page);
		expect(view.container.querySelector("[aria-busy='true']")).toBeNull();
		expect(lineOf(view, "THE-1")).not.toBeNull();
		view.rerender(pageOf(drawOf({ ...world, tickets: tickets.filter((ticket) => ticket.id !== "THE-1") })));
		expect(view.container.querySelector("[data-backlog-page]")).toBe(page);
		expect(lineOf(view, "THE-1")).toBeNull();
		expect(lineOf(view, "THE-2")).not.toBeNull();
	});

	test("Spec stands, under ⋯ on a ticket changed since its spec, keeps the spec at today's text — no worker, no comment", () => {
		const drawn = drawOf(world);
		const changed = { ...drawn, rows: drawn.rows.map((row) => (row.id === "THE-14" ? { ...row, changedSinceSpec: true, headline: "Changed since spec" } : row)) };
		const { view, happened } = mount(changed);
		const line = lineOf(view, "THE-14");
		openMenu(within(line).getByRole("button", { name: "More on THE-14" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Spec stands" }));
		expect(dispatched(happened)).toEqual([{ action: "keep", input: { id: "THE-14" } }]);
		expect(within(lineOf(view, "THE-1")).queryByRole("button", { name: "More on THE-1" })).not.toBeNull();
		openMenu(within(lineOf(view, "THE-1")).getByRole("button", { name: "More on THE-1" }));
		expect(view.queryByRole("menuitem", { name: "Spec stands" })).toBeNull();
	});

	test("every situation wears its lead: Answer · Open · Post · Spec · Open PR · Unmute · Start, and none while a builder builds", () => {
		const { view } = mount(drawOf(world));
		fireEvent.click(headerOf(view, "later"));
		fireEvent.click(headerOf(view, "notNow"));
		expect(leadOf(view, "THE-2")).toBe("Answer");
		expect(headlineOf(view, "THE-2")).toBe("Asks you · Keep the old name as an alias?");
		expect(leadOf(view, "THE-3")).toBe("Open");
		expect(headlineOf(view, "THE-3")).toBe("Build ready · held: touches auth");
		expect(leadOf(view, "THE-4")).toBe("Post");
		expect(headlineOf(view, "THE-4")).toBe("Spec ready · held: held for your eyes");
		expect(leadOf(view, "THE-5")).toBe("Spec");
		expect(headlineOf(view, "THE-5")).toBe("Failed 4 times");
		expect(leadOf(view, "THE-6")).toBe("Spec");
		expect(headlineOf(view, "THE-6")).toBe("No spec");
		expect(leadOf(view, "THE-7")).toBe("Open PR");
		expect(headlineOf(view, "THE-7")).toBe("In review");
		expect(leadOf(view, "THE-8")).toBe("Unmute");
		expect(leadOf(view, "THE-9")).toBe("Spec");
		expect(headlineOf(view, "THE-9")).toBe("Back to spec");
		expect(leadOf(view, "THE-11")).toBeNull();
		expect(headlineOf(view, "THE-11")).toBe("Building");
	});

	test("a held row's reason rides the row after the state word, its amber dot haloed; a landed row says its reason at rest — `Specced · why`, `Built · #214 · why` — with a hollow dot and no halo (land or hold)", () => {
		const { view } = mount(drawOf(world));
		const held = lineOf(view, "THE-3");
		expect(within(held).getByText("Build ready").className).toContain("text-amber");
		expect(within(held).getByText("held: touches auth").className).toContain("text-muted");
		expect(held.querySelector("[data-state]")?.getAttribute("data-state")).toBe("needs");
		expect(held.querySelector("[data-state]")?.className).toContain("shadow-[0_0_0_3px_");
		expect(within(lineOf(view, "THE-4")).getByRole("button", { name: "Post" }).querySelector("svg")).not.toBeNull();
		expect(headlineOf(view, "THE-14")).toBe("Specced · one screen, the ticket named the file");
		expect(lineOf(view, "THE-14").querySelector("[data-state]")?.getAttribute("data-state")).toBe("resting");
		expect(lineOf(view, "THE-14").querySelector("[data-state]")?.className).not.toContain("shadow-[0_0_0_3px_");
		expect(leadOf(view, "THE-14")).toBe("Start");
		expect(headlineOf(view, "THE-15")).toBe("Built · #214 · two files, tests green");
		expect(within(lineOf(view, "THE-15")).getByText("Built").className).toContain("text-green");
		expect(leadOf(view, "THE-15")).toBe("Open PR");
		expect(lineOf(view, "THE-1").querySelector("[data-state]")?.className).not.toContain("shadow-[0_0_0_3px_");
	});

	test("the lead dispatches the situation's verb with the ticket's id; Answer opens the asking session; Open PR opens the PR's desk beside, and so does the #PR chip", () => {
		const { view, happened } = mount(drawOf(world));
		fireEvent.click(within(lineOf(view, "THE-1")).getByText("Start"));
		fireEvent.click(within(lineOf(view, "THE-3")).getByText("Open"));
		fireEvent.click(within(lineOf(view, "THE-2")).getByText("Answer"));
		fireEvent.click(within(lineOf(view, "THE-7")).getByText("Open PR"));
		fireEvent.click(lineOf(view, "THE-7").querySelector("[data-ref-chip='#212']") as HTMLElement);
		expect(dispatched(happened)).toEqual([{ action: "start", input: { id: "THE-1" } }, { action: "open", input: { id: "THE-3" } }]);
		expect(happened.filter((event) => event.kind !== "dispatched")).toEqual([
			{ kind: "sessionOpened", id: "builder-2", how: "replace", options: { atShape: "tend-asks" } },
			{ kind: "deskOpened", station: "prs", desk: "212", how: "beside" },
			{ kind: "deskOpened", station: "prs", desk: "212", how: "beside" },
		]);
	});

	test("the rails dispatch setSwitch with the lane's name and the mode", () => {
		const { slot, happened } = mount(drawOf(world));
		expect(within(slot).getByRole("radiogroup", { name: "Spec lane" })).toBeDefined();
		fireEvent.click(within(slot.querySelector("[data-switch='starting']") as HTMLElement).getByText("on"));
		fireEvent.click(within(slot.querySelector("[data-switch='speccing']") as HTMLElement).getByText("off"));
		expect(dispatched(happened)).toEqual([{ action: "setSwitch", input: { name: "starting", mode: "on" } }, { action: "setSwitch", input: { name: "speccing", mode: "off" } }]);
	});

	test("the page reads the filter as chips under the header — Me with the users glyph, Cycle · Current with its number faint — the standing and the cost, leaving the header's row to the title and the verbs; Refresh dispatches", () => {
		const { view, slot, happened } = mount(drawOf({ ...world, filter: { listed: 947, cost: "slow" } }));
		expect(slot.querySelector("[data-filter-readout]")).toBeNull();
		const readout = view.container.querySelector("[data-filter-readout]") as HTMLElement;
		expect(readout.textContent).toBe("MeStatus · Not doneorCycle · Current42Status · Not done✓ default947 listed · slow");
		expect(readout.querySelector("svg")).not.toBeNull();
		fireEvent.click(within(slot).getByLabelText("Refresh"));
		expect(dispatched(happened)).toEqual([{ action: "refresh", input: {} }]);
	});

	test("a start the daemon refused shows under its row", () => {
		const { view } = mount(drawOf(world));
		expect(view.getByRole("alert").textContent).toBe("no seat free on dev-example");
	});

	test("a sub-issue draws under its parent on the parent's plate, indented in the title cell, the root wearing `N inside`; the fold hides it; a child on another plate is its own root", () => {
		const { view } = mount(drawOf(world));
		const root = view.container.querySelector("[data-ticket='THE-10']") as HTMLElement;
		expect(root.querySelector("[data-ticket-row='THE-11']")).not.toBeNull();
		expect(root.querySelector("[data-ticket='THE-12']")).toBeNull();
		const chip = within(lineOf(view, "THE-10")).getByLabelText("Fold 1 inside");
		expect(chip.textContent).toBe("1 inside");
		expect(chip.className.split(" ")).toContain("inline-flex");
		const hider = chip.closest('[class*="@max-[640px]/backlog:hidden"]') as HTMLElement;
		expect(hider).not.toBe(chip);
		expect(hider.className.split(" ")).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(grid|flex|inline-flex|block|inline)$/)]));
		expect((lineOf(view, "THE-11").querySelector("[data-ticket-row] > span:nth-child(5)") as HTMLElement | null)?.style.paddingLeft ?? lineOf(view, "THE-11").innerHTML).toContain("16");
		fireEvent.click(chip);
		expect(root.querySelector("[data-ticket-row='THE-11']")).toBeNull();
		fireEvent.click(headerOf(view, "later"));
		expect(plateOf(view, "later").querySelector("[data-ticket-row='THE-12']")).not.toBeNull();
	});

	test("a click opens the desk; ⌘-click opens it in a tab", () => {
		const { view, happened } = mount(drawOf(world));
		fireEvent.click(lineOf(view, "THE-1"));
		fireEvent.click(lineOf(view, "THE-6") ?? lineOf(view, "THE-1"), { metaKey: true });
		expect(happened).toEqual([{ kind: "opened", key: "THE-1" }, { kind: "opened", key: "THE-1", how: "tab" }]);
	});

	test("the ⋯ menu offers the verbs, Open in Linear and Copy id", () => {
		const { view } = mount(drawOf(world));
		const line = lineOf(view, "THE-1");
		openMenu(within(line).getByRole("button", { name: "More on THE-1" }));
		expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Spec again", "Build once specced", "Not now", "Open in Linear", "Copy id"]);
	});

	test("a ticket that builds once specced says auto-build beside its title, glyph and word; the others do not", () => {
		const { view } = mount(drawOf({ ...world, tickets: world.tickets.map((ticket) => (ticket.id === "THE-1" ? { ...ticket, remembered: { ...ticket.remembered, buildsOnceSpecced: true } } : ticket)) }));
		const mark = lineOf(view, "THE-1").querySelector("[data-auto-build]");
		expect(mark?.textContent).toBe("auto-build");
		expect(mark?.querySelector("svg")).not.toBeNull();
		expect(view.container.querySelectorAll("[data-auto-build]")).toHaveLength(1);
	});

	test("the build-once-specced toggle is offered only where it can matter: not done, not in review, no live builder; and its off glyph is not Discard's", () => {
		const draw = drawOf({ ...world, tickets: [
			{ id: "THE-31", title: "Open", status: "prioritized" },
			{ id: "THE-32", title: "On", status: "inProgress", remembered: { buildsOnceSpecced: true } },
			{ id: "THE-33", title: "Shipped", status: "done" },
			{ id: "THE-34", title: "Reviewing", status: "inReview" },
			{ id: "THE-35", title: "Building", status: "inProgress", remembered: { sessions: { start: { id: "sess-build", state: "running" } } } },
		] });
		const toggleOf = (id: string) => hoverVerbsOf(draw.rows.find((row) => row.id === id) as DrawnRow).find((verb) => verb.action === "buildOnceSpecced");
		expect(toggleOf("THE-31")).toMatchObject({ label: "Build once specced", icon: "wrench" });
		expect(toggleOf("THE-32")).toMatchObject({ label: "Don't build once specced" });
		expect(toggleOf("THE-32")?.icon).not.toBe("x");
		expect([toggleOf("THE-33"), toggleOf("THE-34"), toggleOf("THE-35")]).toEqual([undefined, undefined, undefined]);
	});
});

describe("spec conversations", () => {
	test("New ticket, in the header, opens a spec conversation beside the page", async () => {
		const { slot, happened } = mount(drawOf(world), [], null, { newTicket: { sessionId: "sess-spec" } });
		const press = within(slot).getByRole("button", { name: "New ticket" });
		expect(press.querySelector("svg")).not.toBeNull();
		fireEvent.click(press);
		await Promise.resolve();
		await Promise.resolve();
		expect(happened).toEqual([{ kind: "dispatched", action: "newTicket", input: {} }, { kind: "sessionOpened", id: "sess-spec", how: "beside" }]);
	});

	test("Spec with me, under ⋯ on a ticket with no spec, opens the conversation on it beside the page; a specced ticket, one with a draft waiting or a spec worker running offers none", async () => {
		const drawn = drawOf(world);
		const running = { ...drawn, rows: drawn.rows.map((row) => (row.id === "THE-13" ? { ...row, isSpecced: false, sessions: { spec: { id: "spec-13", running: true, heldBy: null, checkout: "", startedAt: 0, lastActiveAt: 0 } } } : row)) };
		const { view, happened } = mount(running, [], null, { specWithMe: { sessionId: "sess-spec-9" } });
		openMenu(within(lineOf(view, "THE-9")).getByRole("button", { name: "More on THE-9" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Spec with me" }));
		await Promise.resolve();
		await Promise.resolve();
		expect(happened).toEqual([{ kind: "dispatched", action: "specWithMe", input: { id: "THE-9" } }, { kind: "sessionOpened", id: "sess-spec-9", how: "beside" }]);
		for (const id of ["THE-1", "THE-4", "THE-13"]) {
			cleanup();
			const again = mount(running);
			openMenu(within(lineOf(again.view, id)).getByRole("button", { name: `More on ${id}` }));
			expect(again.view.queryByRole("menuitem", { name: "Spec with me" })).toBeNull();
		}
	});
});


const carry = (view: ReturnType<typeof render>, id: string, onto: string | null, plate: string) => {
	const grip = within(lineOf(view, id)).getByLabelText(`Carry ${id}`);
	fireEvent.pointerDown(grip, { button: 0, clientX: 4, clientY: 4, pointerId: 1 });
	fireEvent.pointerMove(window, { clientX: 4, clientY: 40 });
	if (onto === null) fireEvent.pointerEnter(plateOf(view, plate), {});
	else fireEvent.pointerEnter(view.container.querySelector(`[data-carry-key='${onto}']`) as HTMLElement, { clientX: 4, clientY: 40 });
};

describe("sorting is a write", () => {
	test("a carry from Now into an empty Next — drawn while the row is in the hand — writes the plate's status and keeps the priority; the ghost says `Now → Next`", () => {
		const { view, happened } = mount(drawOf({ ...world, tickets: tickets.filter((ticket) => ticket.id !== "THE-3") }));
		expect(plateOf(view, "next")).toBeNull();
		carry(view, "THE-1", null, "now");
		expect(plateOf(view, "next")).not.toBeNull();
		fireEvent.pointerEnter(plateOf(view, "next"), {});
		expect(view.container.querySelector("[data-carry-ghost]")?.textContent).toContain("Now → Next");
		fireEvent.pointerUp(window, {});
		expect(dispatched(happened)).toEqual([{ action: "update", input: { id: "THE-1", patch: { status: "prioritized" } } }]);
	});

	test("a carry from Now into a band of Next writes the status and the band in one patch; the ghost says both", () => {
		const { view, happened } = mount(drawOf(world));
		carry(view, "THE-1", "THE-3", "next");
		expect(view.container.querySelector("[data-carry-ghost]")?.textContent).toContain("Now → Next · Medium → Urgent");
		fireEvent.pointerUp(window, {});
		expect(dispatched(happened)).toEqual([{ action: "update", input: { id: "THE-1", patch: { status: "prioritized", priority: "urgent" } } }]);
	});

	test("a carry inside Now from the Medium band into the Urgent band writes the priority, the ghost and the live region saying `Medium → Urgent · stays in Now`", () => {
		const { view, happened } = mount(drawOf(world));
		carry(view, "THE-1", "THE-4", "now");
		expect(view.container.querySelector("[data-carry-ghost]")?.textContent).toContain("Medium → Urgent · stays in Now");
		expect(view.getByRole("status").textContent).toContain("Medium → Urgent · stays in Now");
		fireEvent.pointerUp(window, {});
		expect(dispatched(happened)).toEqual([{ action: "update", input: { id: "THE-1", patch: { priority: "urgent" } } }]);
	});

	test("between two bands the drop takes the upper one; a drop into the row's own band writes nothing, and the ghost says `stays Low`", () => {
		const { view, happened } = mount(drawOf(world));
		carry(view, "THE-9", "THE-11", "now");
		expect(view.container.querySelector("[data-carry-ghost]")?.textContent).toContain("Low → None · stays in Now");
		fireEvent.pointerUp(window, {});
		expect(dispatched(happened)).toEqual([{ action: "update", input: { id: "THE-9", patch: { priority: "none" } } }]);
		cleanup();
		const again = mount(drawOf(world));
		carry(again.view, "THE-9", "THE-10", "now");
		expect(again.view.container.querySelector("[data-carry-ghost]")?.textContent).toContain("stays Low");
		fireEvent.pointerUp(window, {});
		expect(dispatched(again.happened)).toEqual([]);
	});

	test("a carry into Not now mutes the ticket", () => {
		const { view, happened } = mount(drawOf(world));
		fireEvent.click(headerOf(view, "later"));
		carry(view, "THE-6", null, "notNow");
		fireEvent.pointerUp(window, {});
		expect(dispatched(happened)).toEqual([{ action: "notNow", input: { id: "THE-6" } }]);
	});
});


describe("the keys", () => {
	test("↑↓ rove the rows, ↵ opens, ⌘↵ opens beside, Esc leaves", () => {
		const { view, happened } = mount(drawOf(world));
		const first = lineOf(view, "THE-4");
		first.focus();
		fireEvent.keyDown(first, { key: "ArrowDown" });
		expect(document.activeElement?.getAttribute("data-ticket-row")).toBe("THE-2");
		fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" });
		expect(document.activeElement?.getAttribute("data-ticket-row")).toBe("THE-4");
		fireEvent.keyDown(first, { key: "Enter" });
		fireEvent.keyDown(first, { key: "Enter", metaKey: true });
		expect(happened).toEqual([{ kind: "opened", key: "THE-4" }, { kind: "opened", key: "THE-4", how: "beside" }]);
		fireEvent.keyDown(first, { key: "Escape" });
		expect(document.activeElement).not.toBe(first);
	});

	test("1 2 3 file the row by status, 0 mutes, and 0 on a muted row unmutes; a key that would change nothing writes nothing", () => {
		const { view, happened } = mount(drawOf(world));
		const line = lineOf(view, "THE-1");
		fireEvent.keyDown(line, { key: "1" });
		fireEvent.keyDown(line, { key: "2" });
		fireEvent.keyDown(line, { key: "3" });
		fireEvent.keyDown(line, { key: "0" });
		fireEvent.click(headerOf(view, "notNow"));
		fireEvent.keyDown(lineOf(view, "THE-8"), { key: "0" });
		expect(dispatched(happened)).toEqual([
			{ action: "update", input: { id: "THE-1", patch: { status: "prioritized" } } },
			{ action: "update", input: { id: "THE-1", patch: { status: "backlog" } } },
			{ action: "notNow", input: { id: "THE-1" } },
			{ action: "unmute", input: { id: "THE-8" } },
		]);
	});

	test("⌘↑ and ⌘↓ step the priority one band, one dispatch per keydown; nothing at the ends; no bare letters", () => {
		const { view, happened } = mount(drawOf(world));
		fireEvent.keyDown(lineOf(view, "THE-1"), { key: "ArrowUp", metaKey: true });
		fireEvent.keyDown(lineOf(view, "THE-1"), { key: "ArrowDown", metaKey: true });
		fireEvent.keyDown(lineOf(view, "THE-4"), { key: "ArrowUp", metaKey: true });
		fireEvent.keyDown(lineOf(view, "THE-1"), { key: "s" });
		fireEvent.keyDown(lineOf(view, "THE-1"), { key: "r" });
		expect(dispatched(happened)).toEqual([
			{ action: "update", input: { id: "THE-1", patch: { priority: "high" } } },
			{ action: "update", input: { id: "THE-1", patch: { priority: "low" } } },
		]);
	});

	test("nothing is bound while the grip holds the row; the grip's own Space picks up and ↓ moves", () => {
		const { view, happened } = mount(drawOf(world));
		const grip = within(lineOf(view, "THE-1")).getByLabelText("Carry THE-1");
		fireEvent.keyDown(grip, { key: " " });
		fireEvent.keyDown(grip, { key: "ArrowDown" });
		expect(view.getByRole("status").textContent).toContain("Carrying");
		fireEvent.keyDown(lineOf(view, "THE-1"), { key: "1" });
		fireEvent.keyDown(lineOf(view, "THE-1"), { key: "2" });
		expect(dispatched(happened)).toEqual([]);
		fireEvent.keyDown(grip, { key: "Escape" });
	});

	test("the legend under the plates says the keys", () => {
		const { view } = mount(drawOf(world));
		expect(view.getByText("↑↓ move · 1 now 2 next 3 later 0 not now · ↵ open ⌘↵ open beside · ⌘↑ ⌘↓ priority")).toBeDefined();
	});
});


describe("the Backlog's ⌘K", () => {
	test("the Filters press opens the authored mode with the ruled sections, a Filters section per clause; a choice narrows its one clause and dispatches every clause as it stood", () => {
		const { view, happened, center } = mount(drawOf(world));
		fireEvent.click(view.getByLabelText("Filters"));
		expect(happened).toEqual([{ kind: "centerOpened", title: "Backlog filters" }]);
		const sections = center()!.search("");
		expect(sections.map((section) => section.label)).toEqual(["Filters", "or", "Filter settings"]);
		center()!.search("assignee anyone").find((section) => section.label === "Filters")!.rows[0]!.onSelect();
		expect(dispatched(happened)).toEqual([{ action: "filters", input: { clauses: [{ status: expect.any(Array) }, { cycle: "current", status: expect.any(Array) }] } }]);
	});

	test("removing In review on the second clause leaves its assignee Anyone and the first clause untouched", () => {
		const { view, happened, center } = mount(drawOf(world));
		fireEvent.click(view.getByLabelText("Filters"));
		center()!.search("status").find((section) => section.label === "or")!.rows.find((row) => row.title === "In review")!.onSelect();
		expect(dispatched(happened)).toEqual([{ action: "filters", input: { clauses: [{ assignee: "me", status: NOT_DONE }, { cycle: "current", status: NOT_DONE.filter((status) => status !== "inReview") }] } }]);
	});

	test("`/` on the page opens it, and This ticket stands over the focused row", () => {
		const { view, happened, center } = mount(drawOf(world));
		const line = lineOf(view, "THE-1");
		fireEvent.focus(line);
		fireEvent.keyDown(line, { key: "/" });
		expect(happened).toEqual([{ kind: "centerOpened", title: "Backlog" }]);
		expect(center()!.search("").map((section) => section.label)).toContain("This ticket");
	});

	test("the catalog's Filter… row (`stage.key === \"filters\"`) opens it at mount", () => {
		const { happened } = mount(drawOf(world), [], "filters");
		expect(happened).toEqual([]);
		const filtered: Happened[] = [];
		const { stage } = stageOf(filtered, "filters");
		render(
			<TendViewProvider runtime={runtimeOf(drawOf(world))}>
				<Desk draw={drawOf(world)} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} staged="filters" Conversation={FakeConversation} />
			</TendViewProvider>,
		);
		expect(filtered).toEqual([{ kind: "centerOpened", title: "Backlog filters" }]);
	});

	test("the filters desk asked for one project by its id (`filters?project=project-Tend`, the project desk's filter press) opens the filters on the project facet, the project named at the top, and choosing it filters by that id", () => {
		const filtered: Happened[] = [];
		const dispatched: { action: string; input: unknown }[] = [];
		const { stage, center } = stageOf(filtered, "filters?project=project-Tend");
		render(
			<TendViewProvider runtime={runtimeOf(drawOf(world))}>
				<Desk draw={drawOf(world)} sessions={[]} frame={null} dispatch={async (action, input) => { dispatched.push({ action, input }); return {}; }} stage={stage} staged="filters?project=project-Tend" Conversation={FakeConversation} />
			</TendViewProvider>,
		);
		expect(filtered).toEqual([{ kind: "centerOpened", title: "Filter by project · clause 1" }]);
		expect(center()!.query).toBe("Tend");
		const rows = center()!.search("Tend").find((section) => section.label === "Project")!.rows;
		expect(rows.map((row) => row.title)).toEqual(["Tend"]);
		rows[0]!.onSelect?.();
		expect(dispatched).toEqual([{ action: "filters", input: { clauses: [{ assignee: "me", status: NOT_DONE, project: "project-Tend" }, { cycle: "current", status: NOT_DONE }] } }]);
	});
});

describe("projects inside a plate", () => {
	const shared: World = { now: NOW, tickets: [
		{ id: "THE-1", title: "One", status: "inProgress", priority: "high", project: "Tend" },
		{ id: "THE-2", title: "Two", status: "inProgress", priority: "medium", project: "Tend" },
		{ id: "THE-3", title: "Three", status: "inProgress", priority: "low", project: "Relay" },
	] };

	test("two tickets of a project sit under its name and leave the Project column blank; a ticket alone keeps its project in the column", () => {
		const { view } = mount(drawOf(shared));
		const cell = plateOf(view, "now").querySelector("[data-project='project-Tend']") as HTMLElement;
		expect(cell.firstElementChild?.textContent).toBe("Tend2");
		expect([...cell.querySelectorAll("[data-ticket-row]")].map((row) => row.getAttribute("data-ticket-row"))).toEqual(["THE-1", "THE-2"]);
		expect(lineOf(view, "THE-1").textContent).not.toContain("Tend");
		expect(plateOf(view, "now").querySelector("[data-project='project-Relay']")).toBeNull();
		expect(lineOf(view, "THE-3").textContent).toContain("Relay");
		expect(headerOf(view, "now").textContent).toBe("Now3");
	});

	test("a project's header folds its tickets away yet keeps its count and its tier's dot; the fold is the person's, kept for the station across a remount; pressed again the tickets come back", () => {
		const asking = (id: string) => ({ specced: true, sessions: { start: { id: `builder-${id}` } }, ask: { id: `ask-${id}`, from: `builder-${id}`, question: "Keep it?", kind: "confirm" } });
		const drawn = drawOf({ now: NOW, tickets: [
			{ id: "THE-1", title: "One", status: "inProgress", priority: "high", project: "Tend", remembered: asking("1") },
			{ id: "THE-2", title: "Two", status: "inProgress", priority: "medium", project: "Tend", remembered: asking("2") },
			{ id: "THE-3", title: "Three", status: "inProgress", priority: "low", project: "Relay" },
		] } as World);
		const rowsOf = (view: ReturnType<typeof render>) => [...plateOf(view, "now").querySelectorAll("[data-ticket-row]")].map((row) => row.getAttribute("data-ticket-row"));
		const fold = (view: ReturnType<typeof render>) => within(plateOf(view, "now").querySelector("[data-project='project-Tend']") as HTMLElement).getByRole("button", { name: /Tend/ });
		const first = mount(drawn).view;
		expect(fold(first).getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(fold(first));
		expect(fold(first).getAttribute("aria-expanded")).toBe("false");
		expect(rowsOf(first)).toEqual(["THE-3"]);
		expect(fold(first).textContent).toBe("Tend2");
		expect(fold(first).querySelector("[data-state]")?.getAttribute("data-state")).toBe("needs");
		first.unmount();
		const again = mount(drawn).view;
		expect(fold(again).getAttribute("aria-expanded")).toBe("false");
		expect(rowsOf(again)).toEqual(["THE-3"]);
		fireEvent.click(fold(again));
		expect(rowsOf(again)).toEqual(["THE-1", "THE-2", "THE-3"]);
	});
});


describe("the phone", () => {
	test("draws two-line rows — the title, then headline · age — with no lead and no grip; a tap opens", () => {
		setScreenWidth(390);
		const { view, happened } = mount(drawOf(world));
		const row = lineOf(view, "THE-1");
		expect(row.hasAttribute("data-phone-row")).toBe(true);
		expect(row.textContent).toBe("THE-1Stream the boardSpecced · 3h");
		expect(row.querySelector("[data-lead]")).toBeNull();
		expect(row.querySelector("[data-carry-grip]")).toBeNull();
		expect(view.container.querySelector("[data-column-headers]")).toBeNull();
		fireEvent.click(row);
		expect(happened).toEqual([{ kind: "opened", key: "THE-1" }]);
	});

	test("a ticket that builds once specced says auto-build on the phone too, not only in a tooltip", () => {
		setScreenWidth(390);
		const { view } = mount(drawOf({ ...world, tickets: world.tickets.map((ticket) => (ticket.id === "THE-1" ? { ...ticket, remembered: { ...ticket.remembered, buildsOnceSpecced: true } } : ticket)) }));
		expect(lineOf(view, "THE-1").querySelector("[data-auto-build]")?.textContent).toBe("auto-build");
	});
});


const mountDesk = (staged: string, over: Partial<World> = {}, happened: Happened[] = []) => {
	const { stage } = stageOf(happened);
	const drawn = drawOf({ ...world, ...over });
	const view = render(
		<TendViewProvider runtime={runtimeOf(drawn)}>
			<Desk draw={drawn} sessions={[]} frame={null} dispatch={async (action, input) => { happened.push({ kind: "dispatched", action, input }); return {}; }} stage={stage} staged={staged} Conversation={FakeConversation} />
		</TendViewProvider>,
	);
	return { view, happened };
};

describe("the ticket desk", () => {
	test("the header: the crumb with the id linked to Linear, the plate and the place in it, the state word with its dot, Open beside, ⋯ with Open in Linear", () => {
		const { view, happened } = mountDesk("THE-1");
		expect(view.container.querySelector("[data-desk='THE-1']")).not.toBeNull();
		expect(view.getByLabelText("THE-1 in Linear").getAttribute("href")).toBe("https://linear.app/the/issue/THE-1");
		expect(view.container.querySelector("[data-position]")?.textContent).toBe("Now · 6 of 10");
		expect(view.container.querySelector("[data-state-word]")?.textContent).toBe("Specced");
		fireEvent.click(view.getByLabelText("Open beside"));
		expect(happened).toEqual([{ kind: "dispatched", action: "refresh", input: {} }, { kind: "opened", key: "THE-1", how: "beside" }]);
		openMenu(view.getByLabelText("More"));
		expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toContain("Open in Linear");
	});

	test("the facts: Priority · Project · Status with its plate · Cycle · Sub-issues · Assignee", () => {
		const { view } = mountDesk("THE-10", { tickets: tickets.map((ticket) => (ticket.id === "THE-10" ? { ...ticket, cycle: 42, project: "Tend" } : ticket)) });
		expect(view.container.querySelector("[data-facts]")?.textContent).toBe("PriorityNoneProjectTendStatusIn progress · NowCycle42Sub-issues2 · 1 buildingAssigneeMe");
	});

	test("asks you: the Next card wears the dot in its eyebrow and the amber border, lists the question and its options, and its Answer opens the asking session", () => {
		const { view, happened } = mountDesk("THE-2");
		const next = view.container.querySelector("[data-next]") as HTMLElement;
		expect(next.getAttribute("data-state")).toBe("needs");
		expect(next.className).toContain("border-amber");
		expect(next.textContent).toContain("Asks you");
		const question = next.querySelector("[data-question]") as HTMLElement;
		expect(question.textContent).toBe("Keep the old name as an alias?YesNo");
		fireEvent.click(within(next).getByText("Answer"));
		expect(happened.filter((event) => event.kind !== "dispatched")).toContainEqual({ kind: "sessionOpened", id: "builder-2", how: "replace", options: { atShape: "tend-asks" } });
		expect(dispatched(happened)).not.toContainEqual(expect.objectContaining({ action: "answer" }));
	});

	test("spec drafted: the draft with Post and Discard, the Next card leading with Post", () => {
		const { view, happened } = mountDesk("THE-4");
		const draft = view.container.querySelector("[data-draft='THE-4']") as HTMLElement;
		expect(draft.textContent).toContain("## Spec\nSplit it.");
		fireEvent.click(within(draft).getByText("Post"));
		fireEvent.click(within(draft).getByText("Discard"));
		expect(dispatched(happened).slice(1)).toEqual([{ action: "post", input: { id: "THE-4", proposal: "draft" } }, { action: "discard", input: { id: "THE-4", proposal: "draft" } }]);
		expect(within(view.container.querySelector("[data-next]") as HTMLElement).getByText("Post")).toBeDefined();
	});

	test("a build held: Open on the card needing Brian, the builder's reason under the state word, the dot haloed", () => {
		const { view, happened } = mountDesk("THE-3");
		const next = view.container.querySelector("[data-next]") as HTMLElement;
		expect(next.textContent).toContain("Build ready");
		expect(next.querySelector("[data-detail]")?.textContent).toBe("held: touches auth");
		expect(next.getAttribute("data-state")).toBe("needs");
		expect(next.querySelector("[data-state]")?.className).toContain("shadow-[0_0_0_3px_");
		expect(view.container.querySelector("[data-state-word]")?.textContent).toBe("Build ready");
		fireEvent.click(within(next).getByText("Open"));
		expect(dispatched(happened).slice(1)).toEqual([{ action: "open", input: { id: "THE-3" } }]);
	});

	test("a landed build rests on the desk: Built with the pull request and the builder's reason, no halo, no press; a landed spec likewise says why, with Start", () => {
		const built = mountDesk("THE-15");
		const next = built.view.container.querySelector("[data-next]") as HTMLElement;
		expect(next.textContent).toBe("NextBuilt#214 · two files, tests green");
		expect(next.getAttribute("data-state")).toBe("resting");
		expect(next.querySelector("[data-state]")?.className).not.toContain("shadow-[0_0_0_3px_");
		expect(next.querySelector("button")).toBeNull();
		const specced = mountDesk("THE-14");
		const card = specced.view.container.querySelector("[data-next]") as HTMLElement;
		expect(card.querySelector("[data-detail]")?.textContent).toBe("one screen, the ticket named the file");
		expect(within(card).getByText("Start")).toBeDefined();
		expect(mountDesk("THE-1").view.container.querySelector("[data-next] [data-detail]")).toBeNull();
	});

	test("building: a quiet card with no border and no press; the crew strip's builder opens beside through the shell's session door", () => {
		const { view, happened } = mountDesk("THE-11");
		const next = view.container.querySelector("[data-next]") as HTMLElement;
		expect(next.textContent).toContain("Building");
		expect(next.getAttribute("data-state")).toBe("working");
		expect(next.className).not.toContain("border-amber");
		expect(next.querySelector("button")).toBeNull();
		const strip = view.container.querySelector("[data-crew-strip]") as HTMLElement;
		expect(strip.querySelector("[data-crew='builder']")?.textContent).toBe("builderBuilding · Workers");
		fireEvent.click(strip.querySelector("[data-crew='builder']") as HTMLElement);
		expect(happened.at(-1)).toEqual({ kind: "sessionOpened", id: "builder-11", how: "beside" });
	});

	test("specced in Now: the composer's verb is Start and the words ride it; no spec: Spec", () => {
		const specced = mountDesk("THE-10");
		const composer = specced.view.container.querySelector("[data-first-message='THE-10'] textarea") as HTMLTextAreaElement;
		fireEvent.input(composer, { target: { value: "Start on the decoder first" } });
		fireEvent.click(within(specced.view.container.querySelector("[data-first-message='THE-10']") as HTMLElement).getByRole("button", { name: "Start" }));
		expect(dispatched(specced.happened).slice(1)).toEqual([{ action: "start", input: { id: "THE-10", instruction: "Start on the decoder first" } }]);
		const unspecced = mountDesk("THE-6");
		expect(within(unspecced.view.container.querySelector("[data-first-message='THE-6']") as HTMLElement).getByText("Spec")).toBeDefined();
	});

	test("back to spec: the builder's questions stand on the card, and Spec leads", () => {
		const { view } = mountDesk("THE-9");
		const next = view.container.querySelector("[data-next]") as HTMLElement;
		expect(next.textContent).toContain("Back to spec");
		expect(next.textContent).toContain("Which relay?");
		expect(within(next).getByText("Spec")).toBeDefined();
	});

	test("the spec conversation stands where the spec worker is on the board, with the crew strip in its head; the reviewer chip opens the PR's desk beside", () => {
		const { view, happened } = mountDesk("THE-1", { tickets: tickets.map((ticket) => (ticket.id === "THE-1" ? { ...ticket, remembered: { ...ticket.remembered, pr: { id: "#212" } } } : ticket)) });
		const conversation = view.container.querySelector("[data-conversation='spec-1']") as HTMLElement;
		expect(conversation).not.toBeNull();
		expect(conversation.closest("[data-ticket-conversation]")?.className).toContain("min-h-[640px]");
		const strip = conversation.querySelector("[data-crew-strip]") as HTMLElement;
		expect(strip.querySelector("[data-crew='spec']")?.textContent).toBe("specResting · here");
		expect(strip.querySelector("[data-crew='reviewer']")?.textContent).toBe("reviewer#212 · Pull requests");
		fireEvent.click(strip.querySelector("[data-crew='reviewer']") as HTMLElement);
		expect(happened.at(-1)).toEqual({ kind: "deskOpened", station: "prs", desk: "212", how: "beside" });
		expect(view.container.querySelector("[data-first-message]")).toBeNull();
	});

	test("in review with its builder still remembered: the state word is In review, the #PR chip stands in the header, the builder rests in Workers on the crew strip and Open PR leads", () => {
		const { view, happened } = mountDesk("THE-7");
		expect(view.container.querySelector("[data-state-word]")?.textContent).toBe("In review");
		expect(view.container.querySelector("[data-state-word] [data-state]")?.getAttribute("data-state")).toBe("resting");
		expect(view.container.querySelector("[data-ref-chip='#212']")).not.toBeNull();
		const strip = view.container.querySelector("[data-crew-strip]") as HTMLElement;
		expect(strip.querySelector("[data-crew='builder']")?.textContent).toBe("builderResting · Workers");
		expect(strip.querySelector("[data-crew='reviewer']")?.textContent).toBe("reviewer#212 · Pull requests");
		fireEvent.click(strip.querySelector("[data-crew='builder']") as HTMLElement);
		expect(happened.at(-1)).toEqual({ kind: "sessionOpened", id: "builder-7", how: "beside" });
		expect(within(view.container.querySelector("[data-next]") as HTMLElement).queryByRole("button")).toBeNull();
		const page = mount(drawOf(world));
		expect(leadOf(page.view, "THE-7")).toBe("Open PR");
	});

	test("a spec worker gone from the board says so, and the composer stands with the way to a new one", () => {
		const { view } = mountDesk("THE-1", { tickets: tickets.map((ticket) => (ticket.id === "THE-1" ? { ...ticket, remembered: { ...ticket.remembered, sessions: { spec: { id: "spec-gone" } } } } : ticket)) });
		expect(view.getByRole("status").textContent).toBe("The spec worker is no longer on the board — Spec starts a new one.");
		expect(view.container.querySelector("[data-conversation]")).toBeNull();
		expect(view.container.querySelector("[data-first-message='THE-1']")).not.toBeNull();
	});

	test("the Spec card reads the posted spec and when it was posted; the Ticket section the body with Open in Linear", () => {
		const { view } = mountDesk("THE-1", { tickets: tickets.map((ticket) => (ticket.id === "THE-1" ? { ...ticket, body: "Stream every board delta." } : ticket)) });
		const spec = view.container.querySelector("[data-spec]") as HTMLElement;
		expect(spec.textContent).toContain("posted to Linear 2h ago");
		expect(spec.textContent).toContain("Stream it.");
		const body = view.container.querySelector("[data-ticket-body]") as HTMLElement;
		expect(body.textContent).toContain("Stream every board delta.");
		expect(within(body).getByText("Open in Linear").getAttribute("href")).toBe("https://linear.app/the/issue/THE-1");
	});

	test("while a spec draft waits for Post, the Spec card says it is drafted and not posted, never that there is no spec", () => {
		const { view } = mountDesk("THE-4");
		const spec = view.container.querySelector("[data-spec]") as HTMLElement;
		expect((spec.querySelector("[data-spec-standing]") as HTMLElement).textContent).toBe("drafted · not posted");
		expect(spec.textContent).not.toContain("Nothing posted yet");
		expect(within(view.container.querySelector("[data-draft='THE-4']") as HTMLElement).getByRole("button", { name: "Post" })).not.toBeNull();
	});

	test("the Spec card offers Spec stands on a ticket changed since its spec, and nothing on one that is not", () => {
		const { view, happened } = mountDesk("THE-1", { tickets: tickets.map((ticket) => (ticket.id === "THE-1" ? { ...ticket, remembered: { ...ticket.remembered, changedSinceSpec: true } } : ticket)) });
		const spec = view.container.querySelector("[data-spec]") as HTMLElement;
		expect(spec.textContent).toContain("changed since");
		fireEvent.click(within(spec).getByRole("button", { name: "Spec stands" }));
		expect(dispatched(happened)).toEqual([{ action: "refresh", input: {} }, { action: "keep", input: { id: "THE-1" } }]);
		const standing = mountDesk("THE-14");
		expect(within(standing.view.container.querySelector("[data-spec]") as HTMLElement).queryByRole("button", { name: "Spec stands" })).toBeNull();
	});

	test("Sub-issues: Split presses Spec with the split instruction; each child opens", () => {
		const { view, happened } = mountDesk("THE-10");
		const section = view.container.querySelector("[data-sub-issues]") as HTMLElement;
		expect(section.querySelectorAll("[data-sub-issue]")).toHaveLength(2);
		fireEvent.click(within(section).getByText("Split"));
		const split = dispatched(happened).find((event) => event.action === "spec");
		expect(split?.input).toEqual({ id: "THE-10", instruction: expect.stringContaining("Split this ticket into sub-issues") });
		fireEvent.click(within(section.querySelector("[data-sub-issue='THE-12']") as HTMLElement).getByText("Open"));
		expect(happened.at(-1)).toEqual({ kind: "opened", key: "THE-12" });
	});

	test("a ticket not on the page says so, with the way back; a key naming a session is that worker's conversation", () => {
		const { view } = mountDesk("THE-404");
		expect(view.getByText("THE-404 is not on the page")).toBeDefined();
		fireEvent.click(view.getByText("Back to the board"));
		const worker = mountDesk(sessionKey("spec-1"));
		expect(worker.view.container.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe("spec-1");
		expect(mountDesk(sessionKey("w-gone")).view.getByText("This worker is no longer on the board")).toBeDefined();
	});

	test("the phone stacks the desk", () => {
		setScreenWidth(390);
		const { view } = mountDesk("THE-2");
		expect(view.container.querySelector("[data-desk='THE-2']")).not.toBeNull();
		expect(view.container.querySelector("[data-crew-strip]")?.className).toContain("phone:flex-col");
	});
});
