/**
 * This station's desks are keyed by PR number, and every way into a session
 * opens a desk now (DK-09) — so its `Desk` must tell a key that names a
 * worker from one that names a pull request, and answer the first with that
 * worker's conversation instead of staging a PR that does not exist. The
 * page is plates (redesign ruling 1) — Needs you · Working · Landed · Yours ·
 * Volunteers · Later — the view filing every row; the two rails are off ·
 * on (ruling 14; land or hold, 2026-09-15); the press is on the row where
 * the next move is Brian's (ruling 9); the desk leads with the Next card
 * (ruling 18); a worker's held or landed word rides its row with the
 * reason; and a muted PR files under Later with Unmute as its press (PR-07).
 *
 * The page is drawn from a world (`testing/world.ts`): what GitHub says,
 * what Tend remembers.
 */

import { openMenu, setScreenWidth } from "../../testing/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { useEffect } from "react";
import { act, cleanup, fireEvent, render, renderOnIO, waitFor, waitForElementToBeRemoved, within } from "../../../../../packages/renderer/test-support/render";

import { type BoardFocus, sessionKey, TendViewProvider, TimersContext, type RegionStage, type TendViewRuntime } from "tend/kit";
import { manualClock } from "../../../../../packages/kit/test-support/manual-timers";
import { renderOnClock } from "../../../../../packages/kit/test-support/render-on-clock";

import PrsView, { screenOf } from "./region";
import { mergedRowOf } from "./landing";
import { Desk } from "./tend.view";
import { drawOf } from "./testing/board";
import { ME, NOW, type World, type WorldPull } from "./testing/world";
import type { PrsDraw } from "./station";

afterEach(cleanup);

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
	station: { id: "prs", title: "Pull requests", updatedRevision: 0, draw: null, view: null, pendingVersion: null, sessions: [lane], frame: null } as unknown as TendViewRuntime["station"],
	titleId: "prs-title",
	now: 0,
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

/* ————— the page: focused plates, the switches (rulings 1, 3, 14) ————— */

const mine = (number: number, over: Partial<WorldPull> = {}): WorldPull => ({ number, author: ME, ci: "green", waitingHours: number, ...over });
/* One PR per obligation, a with-author stack whose child asked Brian, and
   one of Brian's being fixed with Fixing off. */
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

const plateOf = (view: ReturnType<typeof render>, id: string): HTMLElement => view.container.querySelector(`[data-plate="${id}"]`) as HTMLElement;
/** A plate's header: its label, count and inline facts in one button — the plate's fold. */
const headerOf = (view: ReturnType<typeof render>, id: string): HTMLElement => plateOf(view, id).querySelector("button[aria-expanded]") as HTMLElement;
const legendOf = (view: ReturnType<typeof render>, id: string): HTMLElement | null => plateOf(view, id).querySelector("[data-landing-legend]");

describe("the Pull requests page", () => {
	test("the page prints only populated plates, each counted; Later folds; Needs you holds the market's asks by wait", () => {
		const view = pageOf(draw);
		/* The plates read in page order (ruling 1) — and only the plates that
		   hold something (review 1.1): nothing is his to land, so Yours prints
		   no "0" over an open chevron. */
		expect([...view.container.querySelectorAll("[data-plate]")].map((plate) => plate.getAttribute("data-plate"))).toEqual([
			"needsYou", "working", "volunteers", "later",
		]);
		expect(view.queryByText("Yours")).toBeNull();
		for (const id of ["needsYou", "working", "volunteers", "later"]) expect(headerOf(view, id).textContent).not.toMatch(/0$/);
		/* The count is the plate's own rows (ledger 315): #3473, #3394 and the
		   asked child #11 — three, not four: the with-author root #10 stands
		   inside the folder, under its child's plate, and is not what needs him. */
		expect(headerOf(view, "needsYou").textContent).toBe("Needs you3");
		expect(plateOf(view, "needsYou").querySelectorAll("[data-pr]")).toHaveLength(4);
		expect(headerOf(view, "volunteers").textContent).toBe("Volunteers1");
		/* Later's folds read inline on its one line (ruling 4), a fold with no
		   rows unprinted: no drafts, nothing muted. */
		expect(headerOf(view, "later").textContent).toBe("Later2waiting 1 · with their author 1");
		/* Needs you by wait, longest first (ruling 3): #3473, #3394, then the
		   stack — #10 with its author, #11 asked Brian — one tree under Needs
		   you, #11 nested under its root, filed at #11's wait. */
		expect([...plateOf(view, "needsYou").querySelectorAll("[data-pr]")].map((line) => line.getAttribute("data-pr"))).toEqual(["3473", "3394", "10", "11"]);
		expect(plateOf(view, "needsYou").querySelector('[data-pr="10"] [data-pr="11"]')).not.toBeNull();
		/* Later is folded by default (ruling 5); a press opens it onto the
		   waiting row and the with-author row, in that order. */
		expect(headerOf(view, "later").getAttribute("aria-expanded")).toBe("false");
		expect(plateOf(view, "later").querySelector("[data-pr]")).toBeNull();
		expect(headerOf(view, "needsYou").getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(headerOf(view, "later"));
		expect([...plateOf(view, "later").querySelectorAll("[data-pr]")].map((line) => line.getAttribute("data-pr"))).toEqual(["3220", "3467"]);
		/* Under Needs you the row leads with its obligation (ruling 8; ledger
		   314). Under Volunteers the plate says it and the row says nothing;
		   under Later the row says what keeps it from a review. */
		const lineOf = (plate: string, pr: number) => (plateOf(view, plate).querySelector(`[data-pr="${pr}"]`) as HTMLElement).textContent ?? "";
		expect(lineOf("needsYou", 3473)).toContain("asked you");
		expect(lineOf("needsYou", 11)).toContain("asked you");
		expect(lineOf("needsYou", 3394)).toContain("asked you");
		expect(lineOf("volunteers", 3303)).not.toContain("needs volunteers");
		expect(lineOf("later", 3220)).toContain("CI not green");
		expect(lineOf("later", 3467)).toContain("not asked");
	});

	test("the obligation's label stays a Filters search term though neither the row nor a plate prints it", () => {
		/* The unmatched root #10 is filtered before stacking, so #11 stands alone. */
		expect(screenOf(draw, "asked you").needsYou.map((node) => node.row.number)).toEqual([3473, 3394, 11]);
		expect(screenOf(draw, "asked you").later).toEqual([]);
		expect(screenOf(draw, "volunteers").volunteers.map((node) => node.row.number)).toEqual([3303]);
	});

	test("the two modes are header rails beside Filters, each a choice of off · on that sets its action; no strip, no Filters bar under the header", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		/* The shell's title slot, as StationPage lends it: the pills portal in. */
		const slot = document.createElement("span");
		document.body.appendChild(slot);
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, titleActions: slot }}>
				<PrsView draw={draw} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={stage} />
			</TendViewProvider>,
		);
		const pills = within(slot);
		expect(pills.getByRole("button", { name: "Filters" })).toBeDefined();
		const reviewing = within(pills.getByRole("radiogroup", { name: "Reviewing" }));
		const fixing = within(pills.getByRole("radiogroup", { name: "Fixing" }));
		expect(reviewing.getAllByRole("radio").map((radio) => [radio.textContent, radio.getAttribute("aria-checked")])).toEqual([["off", "true"], ["on", "false"]]);
		expect(fixing.getByRole("radio", { name: "off" }).getAttribute("aria-checked")).toBe("true");
		/* Each rail is named by its glyph and its word in the eyebrow voice —
		   no ink label, no wash, no pill border — so the name cannot read as a
		   third option beside off · on (R11). */
		const railOf = (name: string) => slot.querySelector(`[data-switch="${name}"]`) as HTMLElement;
		const nameOf = (name: string) => railOf(name).querySelector("[data-rail-name]") as HTMLElement;
		expect(nameOf("reviewing").textContent).toBe("Review");
		expect(nameOf("fixing").textContent).toBe("Fix");
		for (const name of ["reviewing", "fixing"]) {
			expect(nameOf(name).querySelector("svg")).not.toBeNull();
			expect(nameOf(name).className).toContain("text-eyebrow");
			expect(nameOf(name).className).toContain("text-muted");
			expect(nameOf(name).className).not.toContain("bg-selected");
			expect(nameOf(name).className).not.toContain("text-ink");
			expect(railOf(name).className).not.toMatch(/(^|\s)border(\s|$)/);
		}
		expect(pills.getByRole("button", { name: "Refresh" })).toBeDefined();
		expect(view.container.querySelector("[data-strip]")).toBeNull();
		expect(view.container.textContent).not.toContain("switch off");
		fireEvent.click(fixing.getByRole("radio", { name: "on" }));
		fireEvent.click(reviewing.getByRole("radio", { name: "on" }));
		await waitFor(() => expect(calls).toEqual([{ action: "fixing", input: { mode: "on" } }, { action: "reviewing", input: { mode: "on" } }]));
		slot.remove();
	});

	test("the press is on the row (ruling 9): Review at rest on a Needs-you market row with Mute · ↗ · ⋯ under the pointer; a Volunteers row keeps Review under the pointer; the age wears its wait (ruling 11)", () => {
		const view = pageOf(draw);
		const asked = plateOf(view, "needsYou").querySelector('[data-pr="3473"]') as HTMLElement;
		/* The visible press is the lead, in flow at the line's end; the hover
		   verbs overlay to its left (ruling 10). */
		const lead = asked.querySelector("[data-lead]") as HTMLElement;
		expect(within(lead).getByRole("button", { name: "Review" })).toBeDefined();
		openMenu(within(asked).getByRole("button", { name: "More on #3473" }));
		expect(view.getByRole("menuitem", { name: "Mute" })).toBeDefined();
		expect(within(asked).getAllByRole("link", { name: "#3473 on GitHub" })[0]).toBeDefined();
		expect(within(asked).getByRole("button", { name: "More on #3473" })).toBeDefined();
		expect(lead.contains(view.getByRole("menuitem", { name: "Mute" }))).toBe(false);
		/* A market row carries no landing bar (ruling 12); the age of a row
		   3473h old under Needs you is red (ruling 11). */
		expect(asked.querySelector("[data-landing]")).toBeNull();
		expect(within(asked).getByText("145d").className).toContain("text-red");
		/* Under Volunteers nobody waits on Brian: no lead press, Review under the pointer. */
		const volunteer = plateOf(view, "volunteers").querySelector('[data-pr="3303"]') as HTMLElement;
		expect(volunteer.querySelector("[data-lead]")).toBeNull();
		openMenu(within(volunteer).getByRole("button", { name: "More on #3303" }));
		expect(view.getByRole("menuitem", { name: "Review" })).toBeDefined();
		expect(within(volunteer).getByText("138d").className).toContain("text-faint");
		/* The stack's fold chip is a chevron and `N stacked` — the PRs under
		   the root, never its lane row (R17). */
		const root = plateOf(view, "needsYou").querySelector('[data-pr="10"]') as HTMLElement;
		const chip = within(root).getByRole("button", { name: "Fold 1 stacked" });
		expect(chip.textContent).toBe("1 stacked");
		/* What hides the chip under 640px lays nothing out itself — another station's plain
		   `.inline-flex` in the same layer would beat the container-scoped hidden. */
		expect(chip.className.split(" ")).toContain("inline-flex");
		const hider = chip.closest('[class*="@max-[640px]/prs:hidden"]') as HTMLElement;
		expect(hider).not.toBe(chip);
		expect(hider.className.split(" ")).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(grid|flex|inline-flex|block|inline)$/)]));
		fireEvent.click(chip);
		expect(root.querySelector('[data-pr="11"]')).toBeNull();
		/* A worker is state on the PR row, not a redundant nested session row. */
		const working = plateOf(view, "working").querySelector('[data-pr="3300"]') as HTMLElement;
		expect(within(working).queryByRole("button", { name: /^(Fold|Unfold)/ })).toBeNull();
		expect(within(working).queryByText("fixer")).toBeNull();
	});

	test("Brian's own red PR wears the gate bar and Fix at rest; the Next names its gate in mono and its reason in ink; a green one wears Auto merge (rulings 7, 9, 12; PR lane density)", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [red3260(), mine(3080, { isApproved: true, waitingHours: 7 })] }));
		const red = plateOf(view, "needsYou").querySelector('[data-pr="3260"]') as HTMLElement;
		expect(red.querySelector("[data-landing]")?.getAttribute("data-landing")).toBe("bad ok bad ok");
		expect(within(red).getByText("Rebase").className).toContain("font-mono");
		expect(within(red).getByText("conflict with main").className).toContain("text-ink");
		expect(within(red).queryByText("@brian")).toBeNull();
		expect(within(red.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Fix" })).toBeDefined();
		const green = plateOf(view, "yours").querySelector('[data-pr="3080"]') as HTMLElement;
		expect(green.querySelector("[data-landing]")?.getAttribute("data-landing")).toBe("ok ok ok warn");
		expect(within(green.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Auto merge" })).toBeDefined();
		expect(within(green).getByText("Merge").className).toContain("font-mono");
		expect(within(green).getByText("ready — turn auto merge on").className).toContain("text-ink");
		/* A green row of his owes nothing, so the fix lane would refuse the
		   press: no Fix under the pointer, none in the ⋯ (ui-smells, found in
		   the code) — a verb that starts nothing is not offered. */
		expect(within(green).queryByRole("button", { name: "Fix" })).toBeNull();
		openMenu(within(green).getByRole("button", { name: "More on #3080" }));
		expect(view.queryByRole("menuitem", { name: "Fix" })).toBeNull();
		expect(view.getByRole("menuitem", { name: "Mute" })).toBeDefined();
		/* The ⋯ in groups (R9): the verbs · GitHub · Copy · and, last, Close on his own PR (answer 12). */
		expect(view.getAllByRole("separator")).toHaveLength(3);
		expect(view.getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Convert to draft", "Mute", "Open on GitHub", "Copy PR number", "Close pull request"]);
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

	test("Close pull request is not offered on another's PR, nor on one a land merged", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [{ number: 7, author: "alice", requestedReviewers: [ME] }] }));
		openMenu(within(view.container.querySelector('[data-pr="7"]') as HTMLElement).getByRole("button", { name: "More on #7" }));
		expect(view.queryByRole("menuitem", { name: "Close pull request" })).toBeNull();
		cleanup();
		const drawn = drawOf({ now: NOW, prs: [mine(1, { isApproved: true })] });
		const merged = mergedRowOf({ pr: 5, parent: null, title: "Base the ledger", url: "https://github.com/acme/repo/pull/5" }, "brian", { root: 5, reason: "Landed", isMerged: true, hasEnded: true });
		const page = pageOf({ ...drawn, rows: [...drawn.rows, merged] });
		openMenu(within(page.container.querySelector('[data-pr="5"]') as HTMLElement).getByRole("button", { name: "More on #5" }));
		expect(page.queryByRole("menuitem", { name: "Close pull request" })).toBeNull();
	});

	test("a hover verb is offered only where the lane would take the press: Fix beside Auto merge on a green row that owes a fix, Review on a Volunteers row, neither where CI is not green or nobody asked", () => {
		const view = pageOf(draw);
		/* #3220: CI running, asked someone else — the review lane refuses on
		   GitHub's facts, so Review is not under the pointer; Mute still is. */
		fireEvent.click(headerOf(view, "later"));
		const waiting = plateOf(view, "later").querySelector('[data-pr="3220"]') as HTMLElement;
		expect(within(waiting).queryByRole("button", { name: "Review" })).toBeNull();
		openMenu(within(waiting).getByRole("button", { name: "More on #3220" }));
		expect(view.getByRole("menuitem", { name: "Mute" })).toBeDefined();
		const author = plateOf(view, "later").querySelector('[data-pr="3467"]') as HTMLElement;
		expect(within(author).queryByRole("button", { name: "Review" })).toBeNull();
		/* #3303 wants an approval with green CI: Review stands under the pointer. */
		const volunteer = plateOf(view, "volunteers").querySelector('[data-pr="3303"]') as HTMLElement;
		openMenu(within(volunteer).getByRole("button", { name: "More on #3303" }));
		expect(view.getByRole("menuitem", { name: "Review" })).toBeDefined();
		/* With Fixing on ask a red PR of his is Yours with no lead — the lane
		   will take a press, so Fix stands under the pointer. */
		const owing = pageOf(drawOf({ now: NOW, switches: { fixing: "on" }, prs: [mine(3080, { ci: "failing", waitingHours: 7 })] }));
		const row = plateOf(owing, "yours").querySelector('[data-pr="3080"]') as HTMLElement;
		expect(row.querySelector("[data-lead]")).toBeNull();
		openMenu(within(row).getByRole("button", { name: "More on #3080" }));
		expect(view.getByRole("menuitem", { name: "Fix" })).toBeDefined();
	});

	test("the bar says what it is (R14): a plate whose rows carry bars prints the legend once over the bar column, a plate without bars prints none, each dash names its gate, and the bar hides under 1100px", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [red3260(), mine(3080, { isApproved: true, waitingHours: 7 }), mine(3081, { isApproved: true, waitingHours: 9 }), asked3473] }));
		/* Needs you holds #3473 (theirs, no bar) and #3260 (his, a bar): one legend; Yours holds two of his: still one. */
		expect(plateOf(view, "needsYou").querySelectorAll("[data-landing-legend]")).toHaveLength(1);
		/* Each gate's name over its own 40px segment, in the bar's own voice (PR lane density). */
		const cells = [...(legendOf(view, "needsYou")?.children ?? [])] as HTMLElement[];
		expect(cells.map((cell) => cell.textContent)).toEqual(["CI", "Review", "Rebase", "Merge"]);
		for (const cell of cells) expect(cell.className).toEqual(expect.stringContaining("w-10 text-center font-mono"));
		/* The element that hides the legend under 1100px lays nothing out itself — another
		   station's plain `.grid` in the same layer would beat the container-scoped hidden. */
		const hider = legendOf(view, "needsYou")?.closest('[class*="@max-[1100px]/prs:hidden"]') as HTMLElement;
		expect(hider).not.toBeNull();
		expect(hider.className.split(" ")).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(grid|flex|inline-flex|block|inline)$/)]));
		expect(plateOf(view, "yours").querySelectorAll("[data-landing-legend]")).toHaveLength(1);
		/* A folded plate has no bars on show, so no legend. */
		fireEvent.click(headerOf(view, "yours"));
		expect(legendOf(view, "yours")).toBeNull();
		/* Each segment carries its own title and is as wide as its name's
		   cell; the bar keeps its whole label; the bar goes with the legend
		   where the line starves (under 1100px). */
		const bar = plateOf(view, "needsYou").querySelector('[data-pr="3260"] [data-landing]') as HTMLElement;
		expect(bar.getAttribute("aria-label")).toBe("CI needs work · Review passed · Rebase needs work · Merge passed");
		expect([...bar.children].map((dash) => dash.getAttribute("title"))).toEqual(["CI · needs work", "Review · passed", "Rebase · needs work", "Merge · passed"]);
		for (const dash of bar.children) expect(dash.className).toContain("w-10");
		expect(bar.parentElement?.className).toContain("@max-[1100px]/prs:hidden");
		/* A plate of others' rows alone carries no bar and no legend. */
		const market = pageOf(drawOf({ now: NOW, prs: [asked3473] }));
		expect(market.container.querySelector("[data-landing]")).toBeNull();
		expect(market.container.querySelector("[data-landing-legend]")).toBeNull();
	});

	test("a Next that speaks for a gate names it in mono and reads in ink, the author before it on a row that is not his; a lane's or a memory's word keeps its source's tone (R15); the trailing facts muted; the age plain until it is warm", () => {
		const view = pageOf(draw);
		const asked = plateOf(view, "needsYou").querySelector('[data-pr="3473"]') as HTMLElement;
		const next = asked.querySelector("[data-next]") as HTMLElement;
		expect(within(next).getByText("Review").className).toContain("font-mono");
		expect(within(next).getByText("asked you").className).toContain("text-ink");
		expect(within(asked).getByRole("button", { name: /Show PRs by/ })).toBeDefined();
		const rereview = pageOf(drawOf({ now: NOW, prs: [{ number: 3394, myReviewAt: "a".repeat(40), head: "b".repeat(40), isApprovalShort: true }] }));
		const stale = plateOf(rereview, "needsYou").querySelector('[data-pr="3394"]') as HTMLElement;
		expect(within(stale).getByText("re-review due").className).toContain("text-ink");
		expect(within(stale).getByText("you commented at aaaaaaa").className).toContain("text-muted");
		expect(within(stale).getByText("head moved").className).toContain("text-muted");
		/* A worker's question is an ask, not a failure: amber, the question muted after it. */
		const asking = pageOf(drawOf({ now: NOW, prs: [mine(3394, { waitingHours: 2, remembered: { fix: { state: "question", question: "keep both columns?" } } })] }));
		expect(asking.getByText("asks you").className).toContain("text-amber");
		expect(asking.getByText("keep both columns?").className).toContain("text-muted");
		/* Under Needs you the age is plain under a day — the wait, not the plate, warms it. */
		expect(asking.getByText("2h").className).toContain("text-faint");
	});

	test("a Working row wears Stop in red at rest without a redundant worker row", () => {
		const view = pageOf(draw);
		const working = plateOf(view, "working").querySelector('[data-pr="3300"]') as HTMLElement;
		const stop = within(working.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Stop" });
		expect(stop.className).toContain("text-red");
		/* Where Stop stands Mute does not: a mute would not stop the worker (ui-smells, found in the code). */
		expect(within(working).queryByRole("button", { name: "Mute" })).toBeNull();
		openMenu(within(working).getByRole("button", { name: "More on #3300" }));
		expect(view.queryByRole("menuitem", { name: "Mute" })).toBeNull();
		expect(within(working).queryByText("fixer")).toBeNull();
		const resting = pageOf(drawOf({ now: NOW, prs: [{ number: 3462, requestedReviewers: [ME], remembered: { session: { id: "sess-1", state: "resting" } } }] }));
		expect(resting.queryByText("reviewer")).toBeNull();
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
		const row = plateOf(view, "needsYou").querySelector('[data-pr="3394"]') as HTMLElement;
		expect(row.textContent).toContain("asks you");
		expect(row.textContent).toContain("keep both columns?");
		const answer = within(row.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Answer" });
		expect(answer.querySelector("svg")).not.toBeNull();
		fireEvent.click(answer);
		expect(opened).toEqual(["3394"]);
		await waitFor(() => expect(calls).toEqual([]));
	});

	test("a muted PR leaves Needs you for its own folded plate, where its press is Unmute; an unmuted row's hover press is Mute (PR-07)", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		/* #3473 asked Brian; muted at its head it files under Later, and Needs you counts one fewer — two: #3394 and #11, the with-author root #10 inside the folder but not the plate's (ledger 315). */
		const muted = drawOf({ ...world, prs: world.prs.map((pull) => (pull.number === 3473 ? { ...pull, remembered: { muted: "atHead" } } : pull)) });
		const view = pageOf(muted, async (action, input) => { calls.push({ action, input }); return {}; });
		expect(headerOf(view, "needsYou").textContent).toBe("Needs you2");
		expect(plateOf(view, "needsYou").querySelector('[data-pr="3473"]')).toBeNull();
		expect(headerOf(view, "later").textContent).toBe("Later2waiting 1 · with their author 1");
		expect(headerOf(view, "muted").textContent).toBe("Muted1");
		expect(headerOf(view, "muted").getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(headerOf(view, "muted"));
		const line = plateOf(view, "muted").querySelector('[data-pr="3473"]') as HTMLElement;
		expect(line.textContent).toContain("muted");
		fireEvent.click(within(line).getByRole("button", { name: "Unmute" }));
		/* An unmuted market row offers Mute beside its verb, never in its place. */
		fireEvent.click(headerOf(view, "later"));
		const waiting = plateOf(view, "later").querySelector('[data-pr="3220"]') as HTMLElement;
		openMenu(within(waiting).getByRole("button", { name: "More on #3220" }));
		fireEvent.click(view.getByRole("menuitem", { name: "Mute" }));
		/* The door onto the desk is the row itself, never an "Open" press (ruling 9). */
		expect(within(waiting).queryByRole("button", { name: "Open" })).toBeNull();
		await waitFor(() => expect(calls).toEqual([{ action: "unmute", input: { pr: 3473 } }, { action: "mute", input: { pr: 3220 } }]));
	});

	test("a fix held for Brian's eyes needs him: `Fix ready` amber with the fixer's reason muted after it, the dot haloed, Push as the lead; pushed, the row stands on Landed between Working and Yours — `Pushed` green, the reason after it, a hollow dot, no lead (land or hold)", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const drawn = drawOf({ now: NOW, prs: [
			mine(3260, { ci: "failing", remembered: { landing: { by: "fix", land: false, why: "touches the deadline migration" } } }),
			mine(3300, { ci: "failing", remembered: { fix: { state: "running", sessionId: lane.id } } }),
			mine(3190, { ci: "running", remembered: { landing: { by: "fix", land: true, why: "one-line version bump, tests green" } } }),
			mine(3080, { isApproved: true, waitingHours: 7 }),
		] });
		const view = pageOf(drawn, async (action, input) => { calls.push({ action, input }); return {}; });
		expect([...view.container.querySelectorAll("[data-plate]")].map((plate) => plate.getAttribute("data-plate"))).toEqual(["needsYou", "working", "landed", "yours"]);
		expect(headerOf(view, "landed").textContent).toBe("Landed1");
		expect(headerOf(view, "landed").getAttribute("aria-expanded")).toBe("true");
		const held = plateOf(view, "needsYou").querySelector('[data-pr="3260"]') as HTMLElement;
		expect(within(held).getByText("Fix ready").className).toContain("text-amber");
		expect(within(held).getByText("held: touches the deadline migration").className).toContain("text-muted");
		expect(held.querySelector("[data-state]")?.getAttribute("data-state")).toBe("needs");
		expect(held.querySelector("[data-state]")?.className).toContain("shadow-[0_0_0_3px_");
		const push = within(held.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Push" });
		expect(push.querySelector("svg")).not.toBeNull();
		fireEvent.click(push);
		await waitFor(() => expect(calls).toEqual([{ action: "push", input: { pr: 3260 } }]));
		const pushed = plateOf(view, "landed").querySelector('[data-pr="3190"]') as HTMLElement;
		expect(within(pushed).getByText("Pushed").className).toContain("text-green");
		expect(within(pushed).getByText("one-line version bump, tests green").className).toContain("text-muted");
		expect(pushed.querySelector("[data-state]")?.getAttribute("data-state")).toBe("resting");
		expect(pushed.querySelector("[data-state]")?.className).not.toContain("shadow-[0_0_0_3px_");
		expect(pushed.querySelector("[data-lead]")).toBeNull();
		/* The rows that need nothing from him are not haloed. */
		expect(plateOf(view, "yours").querySelector('[data-pr="3080"] [data-state]')?.className).not.toContain("shadow-[0_0_0_3px_");
	});

	test("Brian's drafts and muted PRs have quiet plates, with explicit draft-state actions", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const drawn = drawOf({ now: NOW, prs: [
			mine(4100, { isDraft: true }),
			mine(4101, { remembered: { muted: "atHead" } }),
			mine(4102, { isApproved: true }),
		] });
		const view = pageOf(drawn, async (action, input) => { calls.push({ action, input }); return {}; });

		expect(headerOf(view, "yourDrafts").textContent).toBe("Your drafts1");
		expect(plateOf(view, "yourDrafts").querySelector('[data-pr="4100"]')).not.toBeNull();
		expect(headerOf(view, "muted").textContent).toBe("Muted1");
		fireEvent.click(headerOf(view, "muted"));
		expect(plateOf(view, "muted").querySelector('[data-pr="4101"]')).not.toBeNull();

		/* The Draft switch stands on every row of his, pinned at the acts column's left edge (PR lane density). */
		const draft = plateOf(view, "yourDrafts").querySelector('[data-pr="4100"]') as HTMLElement;
		fireEvent.click(within(draft).getByRole("switch", { name: "Mark ready for review" }));
		const ready = plateOf(view, "yours").querySelector('[data-pr="4102"]') as HTMLElement;
		fireEvent.click(within(ready).getByRole("switch", { name: "Convert to draft" }));
		await waitFor(() => expect(calls).toEqual([
			{ action: "set-draft", input: { pr: 4100, draft: false } },
			{ action: "set-draft", input: { pr: 4102, draft: true } },
		]));
	});

	test("a draft separated from its live parent still names the stack on its row", () => {
		const drawn = drawOf({ now: NOW, prs: [
			mine(4200, { branch: "feature/base", base: "main", isApproved: true }),
			mine(4201, { branch: "feature/child", base: "feature/base", isDraft: true }),
		] });
		const view = pageOf(drawn);
		const draft = plateOf(view, "yourDrafts").querySelector('[data-pr="4201"]') as HTMLElement;
		expect(within(draft).getByText("on #4200")).toBeDefined();
	});

	test("the Draft switch is optimistic: it flips on the press, and flips back with the refusal beside the row when GitHub says no", async () => {
		let answer: () => void = () => {};
		const held = new Promise<void>((resolve) => { answer = resolve; });
		/* Its own repository: the optimistic flips live per station and repository, and the test above left #4102 flipped. */
		const view = pageOf(drawOf({ now: NOW, repository: "acme/optimism", prs: [mine(4102, { isApproved: true })] }), async () => { await held; throw new Error("GitHub said the PR is already queued"); });
		const ready = () => plateOf(view, "yours").querySelector('[data-pr="4102"]') as HTMLElement;
		fireEvent.click(within(ready()).getByRole("switch", { name: "Convert to draft" }));
		/* Flipped before GitHub answers — no leaf, no wait. */
		expect(within(ready()).getByRole("switch", { name: "Mark ready for review" }).getAttribute("aria-checked")).toBe("true");
		expect(within(ready()).queryByRole("switch", { busy: true })).toBeNull();
		answer();
		/* Two updates answer the refusal: the flip is withdrawn first, then the
		   verb's failure is recorded; the row settles when both have landed. */
		await waitFor(() => {
			expect(within(ready()).getByRole("switch", { name: "Convert to draft" }).getAttribute("aria-checked")).toBe("false");
			expect(within(ready()).getByRole("alert").textContent).toContain("GitHub said the PR is already queued");
		});
	});
});

/* ————— drafting the base of a stack offers to draft the stack ————— */

/** Brian's four-PR stack, every one ready for review: #3402 and #3407 on #3394 in turn, #3431 beside them on #3394. Its own repository each time: the optimistic flips live per station and repository. */
const stackOf = (repository: string): PrsDraw => drawOf({ now: NOW, repository, prs: [
	mine(3394, { branch: "brian/the-4932", base: "main", isApproved: true }),
	mine(3402, { branch: "brian/the-4955", base: "brian/the-4932", isApproved: true }),
	mine(3407, { branch: "brian/the-4943", base: "brian/the-4955", isApproved: true }),
	mine(3431, { branch: "brian/the-5006", base: "brian/the-4932", isApproved: true }),
] });
/** The row's own Draft switch: its line comes before the lines nested under it. */
const draftSwitchOf = (view: ReturnType<typeof render>, number: number) => within(view.container.querySelector(`[data-pr="${number}"]`) as HTMLElement).getAllByRole("switch", { name: "Convert to draft" })[0]!;
/* Polled as a boolean: a failed `toBeNull()` on a happy-dom element spends over a second printing it, starving the timer the card leaves on. */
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
		fireEvent.click(draftSwitchOf(view, 3394));
		const offer = view.getByRole("status");
		expect(offer.textContent).toContain("Draft the 3 PRs stacked on #3394 too?");
		const press = within(offer).getByRole("button", { name: "Draft all" });
		expect(press.querySelector("svg")).not.toBeNull();
		fireEvent.click(press);
		await advance(200);
		/* The press runs at once; the card slides out behind it. */
		await waitFor(() => expect(hasOfferGone(view)).toBe(true));
		await waitFor(() => expect(calls).toEqual([
			{ action: "set-draft", input: { pr: 3394, draft: true } },
			{ action: "set-draft", input: { pr: 3402, draft: true } },
			{ action: "set-draft", input: { pr: 3407, draft: true } },
			{ action: "set-draft", input: { pr: 3431, draft: true } },
		]));
	});

	test("the offer leaves by itself after eight seconds, and x dismisses it sooner", () => {
		/* The offer's stand runs on the kit's timers (clock.ts): a clock the
		   test steps, stood over the page. */
		const drawn = stackOf("acme/stack-clock");
		const { view, advance } = renderOnClock(
			<TendViewProvider runtime={{ ...prsRuntime, station: { ...prsRuntime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
				<PrsView draw={drawn} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
			</TendViewProvider>,
		);
		fireEvent.click(draftSwitchOf(view, 3394));
		expect(view.getByRole("status").textContent).toContain("stacked on #3394");
		advance(7_999);
		expect(view.getByRole("status").textContent).toContain("stacked on #3394");
		advance(1);
		expect(view.queryByRole("status")).toBeNull();
	});

	test("a refused draft flip withdraws the offer: GitHub says no, the base reads ready again, and Draft all is gone before it could draft the stack under a live base", async () => {
		const view = pageOf(stackOf("acme/stack-refused"), async () => { throw new Error("GitHub said the PR is already queued"); });
		fireEvent.click(draftSwitchOf(view, 3394));
		expect(view.getByRole("status").textContent).toContain("stacked on #3394");
		await waitFor(() => expect(hasOfferGone(view)).toBe(true));
		expect(draftSwitchOf(view, 3394).getAttribute("aria-checked")).toBe("false");
	});

	test("drafting a PR at the top of the stack offers nothing: the other direction is common and has nothing to draft", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf(stackOf("acme/stack-leaf"), async (action, input) => { calls.push({ action, input }); return {}; });
		fireEvent.click(draftSwitchOf(view, 3407));
		expect(view.queryByRole("status")).toBeNull();
		await waitFor(() => expect(calls).toEqual([{ action: "set-draft", input: { pr: 3407, draft: true } }]));
		expect(view.queryByRole("status")).toBeNull();
	});
});

/* ————— the desk: Next above the gates, tones on the marks (PR-05) ————— */

/** Brian's #3260 as the audit saw it: red CI, a conflict, approved, auto merge on. */
const red3260 = (): WorldPull => mine(3260, { title: "feat(infra): prototype Cloud Run", branch: "brian/the-2584", ci: "failing", hasConflicts: true, isApproved: true, isAutoMergeOn: true });
const deskOf = (drawn: PrsDraw, staged = "3260", dispatch: DeskArgs["dispatch"] = async () => ({})) =>
	render(
		<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
			<Desk {...deskProps(staged)} draw={drawn} dispatch={dispatch} />
		</TendViewProvider>,
	);
const desk3260 = () => drawOf({ now: NOW, prs: [red3260()] });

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
		const asked = plateOf(view, "needsYou").querySelector('[data-pr="3473"]') as HTMLElement;
		const number = within(asked).getByRole("link", { name: "#3473 on GitHub" });
		expect(number.getAttribute("href")).toBe("https://github.com/acme/repo/pull/3473");
		fireEvent.click(number);
		expect(opened).toEqual(["https://github.com/acme/repo/pull/3473"]);
		expect(staged).toEqual([]);
		/* The author's press still narrows the list; it is the filter, not a link out. */
		const stacked = plateOf(view, "needsYou").querySelector('[data-pr="11"]') as HTMLElement;
		fireEvent.click(within(stacked).getByRole("button", { name: "Show PRs by reviewer-beta" }));
		expect(staged).toEqual(["filters?author=reviewer-beta"]);
		/* #3300 is being fixed: its Next names no gate, so the lane's word stands first and every cell in the Next says something. */
		const fixing = plateOf(view, "working").querySelector('[data-pr="3300"]') as HTMLElement;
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
		/* The header: the row's word — `needs you`, never `yours` — GitHub,
		   split, ⋯; the press is the card's, not the header's. */
		const head = view.container.querySelector("[data-desk] > div") as HTMLElement;
		expect(head.textContent).toContain("needs you");
		expect(head.textContent).not.toContain("yours");
		expect(within(head).queryByRole("button", { name: "Fix" })).toBeNull();
		expect(within(head).getByRole("link", { name: "#3260 on GitHub" })).toBeDefined();
		/* The Land gate says its state once (defect 4): the switch, no `auto merge on` beside it. */
		const land = view.container.querySelector('[data-gate="land"]') as HTMLElement;
		expect(within(land).getByRole("switch", { name: "Auto merge" })).toBeDefined();
		expect(land.textContent).not.toContain("auto merge on");
		expect([...view.container.querySelectorAll("[data-gate]")].map((gate) => [gate.getAttribute("data-gate"), gate.getAttribute("data-tone")])).toEqual([
			["ci", "bad"],
			["review", "ok"],
			["rebase", "bad"],
			["land", "ok"],
		]);
		/* Without a worker the composer stands, unfolded. */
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

/* Its own repository: the pending presses live per station and repository, and the composer test above left #3260 pending. */
const landingWorld = (over: Partial<WorldPull>): PrsDraw => drawOf({ now: NOW, repository: "acme/landing", prs: [mine(3260, over)] });

describe("the desk speaks the worker's word on his own PR (land or hold)", () => {
	test("a pushed fix rests on the desk: the fixer's card quiet with `Pushed` and the reason, no press; the header word is Pushed", () => {
		const view = deskOf(landingWorld({ ci: "running", remembered: { landing: { by: "fix", land: true, why: "one-line version bump, tests green" } } }), "3260");
		const word = view.container.querySelector("[data-worker-word]") as HTMLElement;
		expect(word.textContent).toBe("FixPushedone-line version bump, tests green");
		expect(word.getAttribute("data-state")).toBe("resting");
		expect(word.className).not.toContain("border-amber");
		expect(word.querySelector("button")).toBeNull();
		expect((view.container.querySelector("[data-desk] > div") as HTMLElement).textContent).toContain("Pushed");
		/* Nothing held, nothing landed: no card. */
		expect(deskOf(landingWorld({ ci: "failing" })).container.querySelector("[data-worker-word]")).toBeNull();
	});

	test("a self-review that landed and marked the PR ready is said once on the desk: the header reads Ready and the kept review card carries the verdict and body — no worker card repeats it above the Next", () => {
		const view = deskOf(landingWorld({ remembered: { landing: { by: "self-review", land: true, why: "clean and small", verdict: "APPROVE" }, kept: { event: "APPROVE", summary: "Small and covered; nothing to change.", why: "clean and small" } } }), "3260");
		expect((view.container.querySelector("[data-desk] > div") as HTMLElement).textContent).toContain("Ready");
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

	test("once answered, the asking conversation stands where it stood — the same one, never mounted afresh at its top", () => {
		const mounts: string[] = [];
		function CountedConversation({ sessionId }: { readonly sessionId: string }) {
			useEffect(() => { mounts.push(sessionId); }, [sessionId]);
			return <div data-conversation={sessionId} />;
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

/* ————— the held desk: the board beside a decision rail (held-PR decision desk, 2026-10-01) ————— */

type Call = { action: string; input: unknown };
/** A desk on a clock the test moves by hand, lent a board that says where it was opened; `calls` is every press but the desk's own refresh. */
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
	const view = render(
		<TendViewProvider runtime={{ ...runtime, station: { ...runtime.station, draw: drawn } as unknown as TendViewRuntime["station"] }}>
			<TimersContext.Provider value={clock.timers}>
				<Desk {...deskProps(staged)} draw={drawn} dispatch={dispatch} {...(lent === "boards" ? { Boards: FakeBoards as unknown as DeskArgs["Boards"] } : {})} />
			</TimersContext.Provider>
		</TendViewProvider>,
	);
	const rail = () => view.container.querySelector("[data-decision]") as HTMLElement;
	const choice = (name: RegExp) => within(rail()).getByRole("radio", { name });
	const advance = (ms: number) => act(() => clock.advance(ms));
	const calls = () => pressed.filter((call) => call.action !== "refresh");
	return { view, rail, choice, advance, calls };
};

const reviewer = { id: lane.id, state: "resting", role: "review" } as const;
/** The rail's lines on why the work was held: the criteria once, then the worker's words. */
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

	test("leaving the desk mid-countdown lets the act go unrun", async () => {
		const { view, choice, advance, calls } = heldDeskOf(heldReview({ event: "APPROVE", heldFor: ["reaches-someone"], why: "the approval unblocks a deploy" }), "3676");
		fireEvent.click(choice(/Post the review/));
		advance(2_000);
		view.unmount();
		advance(60_000);
		await Promise.resolve();
		expect(calls()).toEqual([]);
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
	/** The held desk with the reviewer's conversation carrying `desk` as the daemon remembered it, and every write the shell would send. */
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
		expect(JSON.parse(first.written[0]!.desk!)).toEqual({ v: 2, opened: ["board", "chat"], sizes: { board: 1, chat: 1 }, tucked: [] });
		expect(first.region("chat")!.style.flexGrow).toBe("1");
		cleanup();
		const reopened = rememberingDeskOf(first.written[0]!.desk!);
		expect(reopened.region("board")!.style.flexGrow).toBe("1");
		expect(reopened.region("chat")!.style.flexGrow).toBe("1");
	});

	test("the board's stub brings it back from the rail, and See it on the board still frames the hold's section", () => {
		const { view, written } = rememberingDeskOf(arranged({ board: 4, chat: 3 }, ["board"]));
		fireEvent.click(view.getByRole("button", { name: "Bring Board back" }));
		expect(JSON.parse(written.at(-1)!.desk!).tucked).toEqual([]);
		const rail = view.container.querySelector("[data-decision]") as HTMLElement;
		fireEvent.click(within(rail).getByRole("button", { name: "See it on the board" }));
		expect(JSON.parse(view.container.querySelector("[data-board]")!.getAttribute("data-focus")!)).toMatchObject({ shape: "held-why", element: null });
	});
});

describe("a held self-review and a held fix take the same rail", () => {
	const selfReview = drawOf({ now: NOW, repository: "acme/held-self", prs: [{ number: 3470, author: ME, isDraft: true, remembered: { draft: { event: "REQUEST_CHANGES", findings: 1, heldFor: ["question-open"], why: "unclear whether the cache is meant to be shared" } } }] });

	test("a self-review of a draft of mine offers Send to the worker, never Post — it stays inside Tend", async () => {
		const { rail, choice, advance, calls } = heldDeskOf(selfReview, "3470");
		expect(rail().querySelector("[data-decision-question]")?.textContent).toBe("Send this review to the worker, or discard it?");
		expect(within(rail()).queryByRole("radio", { name: /Post/ })).toBeNull();
		expect(whyOf(rail())).toEqual(["The self-reviewer held it because a question is open.", "In its words: unclear whether the cache is meant to be shared"]);
		fireEvent.click(choice(/Send to the worker/));
		advance(5_000);
		await waitFor(() => expect(calls()).toEqual([{ action: "send-review", input: { pr: 3470 } }]));
	});

	test("an act the station refuses says why on the rail once its countdown ends", async () => {
		const { rail, choice, advance } = heldDeskOf({ ...selfReview, repository: "acme/held-self-refused" }, "3470", "send-review");
		fireEvent.click(choice(/Send to the worker/));
		advance(5_000);
		await waitFor(() => expect(within(rail()).getByRole("alert").textContent).toContain("#3470 has nothing to send-review"));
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

	test("a worker's question offers its choices on one click — each with what picking it does — and the answer is the choice's label once the countdown ends", async () => {
		const options = [{ label: "Keep warn-only", consequence: "Drop the fix; matches the plan." }, { label: "Stop on stale", consequence: "Push the fix; a hotfix waits for the host." }];
		const { rail, choice, advance, calls } = heldDeskOf(drawOf({ now: NOW, repository: "acme/held-question", prs: [mine(3261, { remembered: { fix: { state: "question", question: "Should a stale .env stop a deploy?", options } } })] }), "3261");
		expect(rail().querySelector("[data-decision-question]")?.textContent).toBe("Should a stale .env stop a deploy?");
		expect(choice(/Stop on stale/).textContent).toContain("Push the fix; a hotfix waits for the host.");
		fireEvent.click(choice(/Stop on stale/));
		advance(5_000);
		await waitFor(() => expect(calls()).toEqual([{ action: "answer", input: { pr: 3261, text: "Stop on stale" } }]));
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

 test("phone PR menu actions survive pointerdown and the menu closes with Escape", async () => {
  setScreenWidth(390);
  try {
   const calls: string[] = [];
   const view = pageOf(draw, async (action) => { calls.push(action); return {}; });
   fireEvent.click(view.getByRole("button", { name: "More on #3473" }));
   const mute = view.getByRole("menuitem", { name: "Mute" });
   fireEvent.pointerDown(mute);
   expect(mute.isConnected).toBe(true);
   fireEvent.click(mute);
   await waitFor(() => expect(calls).toContain("mute"));
   fireEvent.click(view.getByRole("button", { name: "More on #3473" }));
   fireEvent.keyDown(document, { key: "Escape" });
   expect(view.queryByRole("menu", { name: "#3473" })).toBeNull();
  } finally { cleanup(); setScreenWidth(1440); }
 });

describe("a landing stack on the page", () => {
	const landed = (reason: string, over: { isMerged?: boolean; hasEnded?: boolean } = {}) => ({ root: 1, reason, isMerged: over.isMerged ?? false, hasEnded: over.hasEnded ?? false });

	test("the lowest PR says the stack's state and which PR is next, the one above what it waits on, and the ⋯ offers Cancel land", async () => {
		const drawn = drawOf({ now: NOW, prs: [mine(1, { isApproved: true, branch: "feature/base" }), mine(2, { isApproved: true, branch: "feature/child", base: "feature/base" })] });
		const landing: Record<number, string> = { 1: "Landing · #2 next", 2: "Waiting · after #1" };
		const withLand: PrsDraw = { ...drawn, rows: drawn.rows.map((row) => ({ ...row, land: landed(landing[row.number]!) })) };
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf(withLand, async (action, input) => { calls.push({ action, input: input as object }); return {}; });
		const root = view.container.querySelector('[data-pr="1"]') as HTMLElement;
		expect(root.querySelector("[data-land]")?.textContent).toBe("Landing · #2 next");
		expect(view.container.querySelector('[data-pr="2"] [data-land]')?.textContent).toBe("Waiting · after #1");
		openMenu(within(root).getByRole("button", { name: "More on #1" }));
		expect(view.queryByRole("menuitem", { name: "Clear" })).toBeNull();
		fireEvent.click(view.getByRole("menuitem", { name: "Cancel land" }));
		await waitFor(() => expect(calls).toEqual([{ action: "cancel-land", input: { pr: 1 } }]));
	});

	test("a PR the land merged stands as Merged with no draft switch, and once the land ended its ⋯ offers Clear and nothing else of the PR's", async () => {
		const drawn = drawOf({ now: NOW, prs: [mine(1, { isApproved: true })] });
		const merged = mergedRowOf({ pr: 5, parent: null, title: "Base the ledger", url: "https://github.com/acme/repo/pull/5" }, "brian", landed("Landed", { isMerged: true, hasEnded: true }));
		const calls: Array<{ action: string; input: object }> = [];
		const view = pageOf({ ...drawn, rows: [...drawn.rows, merged] }, async (action, input) => { calls.push({ action, input: input as object }); return {}; });
		const row = view.container.querySelector('[data-pr="5"]') as HTMLElement;
		expect(row.querySelector("[data-land]")?.textContent).toBe("Landed");
		expect(row.querySelector("[data-next]")?.textContent).toContain("Merged");
		expect(within(row).queryByRole("switch")).toBeNull();
		openMenu(within(row).getByRole("button", { name: "More on #5" }));
		expect(view.queryByRole("menuitem", { name: "Mute" })).toBeNull();
		expect(view.queryByRole("menuitem", { name: "Cancel land" })).toBeNull();
		fireEvent.click(view.getByRole("menuitem", { name: "Clear" }));
		await waitFor(() => expect(calls).toEqual([{ action: "clear-land", input: { pr: 5 } }]));
	});

	test("a PR no land holds offers neither Cancel land nor Clear", () => {
		const view = pageOf(drawOf({ now: NOW, prs: [mine(1, { isApproved: true })] }));
		openMenu(within(view.container.querySelector('[data-pr="1"]') as HTMLElement).getByRole("button", { name: "More on #1" }));
		expect(view.queryByRole("menuitem", { name: "Cancel land" })).toBeNull();
		expect(view.queryByRole("menuitem", { name: "Clear" })).toBeNull();
		expect(view.container.querySelector("[data-land]")).toBeNull();
	});
});
