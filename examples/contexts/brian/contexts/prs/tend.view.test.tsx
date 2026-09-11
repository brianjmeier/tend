/**
 * This context's desks are keyed by PR number, and every way into a session
 * opens a desk now (DK-09) — so its `Desk` must tell a key that names a
 * worker from one that names a pull request, and answer the first with that
 * worker's conversation instead of staging a PR that does not exist. The
 * page is five plates (redesign ruling 1) — Needs you · Working · Yours ·
 * Volunteers · Later — the view-model filing every row; the two switches
 * are header pills with their own facts (ruling 14); the press is on the
 * row where the next move is Brian's (ruling 9); the desk leads with the
 * Next card (ruling 18); and a muted PR files under Later with Unmute as
 * its press (PR-07).
 */

import "./lib/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";

import { sessionKey, TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit";

import type { FixLane } from "./internal/fix-runtime";
import type { DigestPr } from "./internal/review-digest";
import TeamPrsView, { screenOf } from "./team.view";
import { Desk } from "./tend.view";
import { computeBoard, type BoardRowFacts, type PrsBoard, type PrsRegion } from "./view-model";

afterEach(cleanup);

type Session = TendViewRuntime["context"]["sessions"][number];
const lane: Session = {
	id: "w-lane",
	displayName: "#3075 · fixing the registry",
	alive: true,
	machine: "dev-example",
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

const solo = {
  kind: "solo", profile: { id: "personal", label: "Personal" }, repository: "example-user/tend",
  prs: [{ number: 3075, title: "Preserve the solo desk", author: "example-user", state: "OPEN", isDraft: false, checks: { state: "passing", failing: [] }, headRefName: "fix", baseRefName: "main", url: "https://github.com/example-user/tend/pull/3075" }],
  workers: { workers: [] },
} as unknown as Extract<DeskArgs["draw"], { kind: "solo" }>;

test("a Personal PR number keeps the existing solo detail desk and explicit work action", () => {
  const view = render(<TendViewProvider runtime={runtime}><Desk {...deskProps("3075")} draw={solo} /></TendViewProvider>);
  expect(view.getByRole("heading", { name: "#3075 Preserve the solo desk" })).toBeDefined();
  expect(view.getByRole("button", { name: "Review & fix" })).toBeDefined();
  expect(view.container.querySelector("[data-conversation]")).toBeNull();
});

test("a Personal PR session opens its conversation without treating the session key as a PR number", () => {
  const view = render(<TendViewProvider runtime={runtime}><Desk {...deskProps(sessionKey(lane.id))} draw={solo} /></TendViewProvider>);
  expect(view.container.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe(lane.id);
  expect(view.queryByText("This pull request is no longer on the board")).toBeNull();
});

/* ————— the page: five plates, the switches' facts (rulings 1, 3, 14) ————— */

const digest = (pr: number, over: Partial<DigestPr> = {}): DigestPr => ({
	pr, title: `PR ${pr}`, url: `https://github.com/acme/repo/pull/${pr}`, author: "alanpog", isDraft: false, isAdr: false,
	headSha: `${pr}deadbeef`.padEnd(40, "0"), bucket: "first", waitingHours: pr, reviewable: false, needsVolunteer: false, waitingOnSpecific: false,
	named: [], requestedReviewers: [], staleApprovers: [], humansAtHead: [], engagedAtHead: [], mergeState: null, ...over,
});
const facts = (pr: DigestPr, ledger: BoardRowFacts["ledger"] = null): BoardRowFacts => ({
	pr, detail: null, landing: null, ledger, observedAt: "2026-09-11T11:59:00Z", digestAt: "2026-09-11T11:59:00Z", ticket: null,
});
const stale: BoardRowFacts["ledger"] = { lastReviewedSha: "a".repeat(40), headSha: "a".repeat(40), attempt: 1, status: "done", type: "review", slot: null, startedAt: "2026-09-10T12:00:00Z" };
const fixLane = (pr: number, state: FixLane["state"], laneRegion: FixLane["region"]): FixLane => ({ pr, title: `PR ${pr}`, branch: `fix/${pr}`, listed: true, live: laneRegion === "fixing", region: laneRegion, state, folds: [] });
/* One PR per market obligation, a with-author stack whose child asked Brian,
   three queued fixes and one running with Fixing off, and the pilot's plan. */
const region: PrsRegion = {
	drawnAt: "2026-09-11T12:00:00Z", switches: { reviewing: false, fixing: false }, reviewPublication: "agent-choice", dev: { ghLogin: "brian" }, repository: "acme/repo",
	feed: { generatedAt: "2026-09-11T11:59:00Z", fromCache: false, stale: false, ageMinutes: 1 }, feedError: null, budgetNote: null, boardError: null, fixingError: null, cronParked: null,
	wouldReview: [{ pr: 3473, type: "review" }, { pr: 3394, type: "re-review" }], pilotRefusal: null, reviewNotices: {}, projects: {},
	rows: [
		facts(digest(3473, { requestedReviewers: ["brian"], reviewable: true })),
		facts(digest(3394, { staleApprovers: ["brian"], headSha: "b".repeat(40) }), stale),
		facts(digest(3303, { needsVolunteer: true, reviewable: true })),
		facts(digest(3220, { waitingOnSpecific: true })),
		facts(digest(3467)),
		facts(digest(10, { author: "tiago", headRefName: "feat/a", baseRefName: "main", isCrossRepository: false })),
		facts(digest(11, { author: "tiago", headRefName: "feat/b", baseRefName: "feat/a", isCrossRepository: false, requestedReviewers: ["brian"] })),
	],
	lanes: [],
	fixing: { lanes: [fixLane(3300, "running", "fixing"), fixLane(1, "queued", "yours"), fixLane(2, "queued", "yours"), fixLane(3, "queued", "yours")], listed: [3300, 1, 2, 3], capacity: { active: 1, limit: 30 } },
	drafts: {}, reports: {}, answers: {}, hands: {}, muted: {},
};
const board = computeBoard(region, Date.parse("2026-09-11T12:00:00Z"));
const prsRuntime: TendViewRuntime = { ...runtime, context: { ...runtime.context, draw: board } as unknown as TendViewRuntime["context"] };

const plateOf = (view: ReturnType<typeof render>, id: string): HTMLElement => view.container.querySelector(`[data-plate="${id}"]`) as HTMLElement;
/** A plate's header: its label, count and inline facts in one button — the plate's first child. */
const headerOf = (view: ReturnType<typeof render>, id: string): HTMLElement => plateOf(view, id).querySelector(":scope > button") as HTMLElement;

describe("the Pull requests page", () => {
	test("the page is five plates, each counted, Later folded until opened; Needs you holds the market's asks by wait; the stack files under Needs you; no plate stands at 0", () => {
		const view = render(
			<TendViewProvider runtime={prsRuntime}>
				<TeamPrsView draw={board} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
			</TendViewProvider>,
		);
		/* The plates read in page order (ruling 1) — and only the plates that
		   hold something (review 1.1): nothing is his, so Yours prints no "0"
		   over an open chevron. */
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
		for (const gone of ["asked", "re-review", "waiting", "with-author", "drafts", "muted", "market"]) expect(view.container.querySelector(`[data-plate="${gone}"]`)).toBeNull();
		/* Needs you by wait, longest first (ruling 3): #3473 (asked, 3473h),
		   #3394 (re-review, 3394h), then the stack — #10 with its author, #11
		   asked Brian — one tree under Needs you, #11 nested under its root,
		   filed at #11's wait. */
		expect([...plateOf(view, "needsYou").querySelectorAll("[data-pr]")].map((line) => line.getAttribute("data-pr"))).toEqual(["3473", "3394", "10", "11"]);
		expect(plateOf(view, "needsYou").querySelector('[data-pr="10"] [data-pr="11"]')).not.toBeNull();
		/* Later is folded by default (ruling 5); a press opens it onto the
		   waiting row and the with-author row, in that order. */
		expect(headerOf(view, "later").getAttribute("aria-expanded")).toBe("false");
		expect(plateOf(view, "later").querySelector("[data-pr]")).toBeNull();
		expect(headerOf(view, "needsYou").getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(headerOf(view, "later"));
		expect([...plateOf(view, "later").querySelectorAll("[data-pr]")].map((line) => line.getAttribute("data-pr"))).toEqual(["3220", "3467"]);
		/* The pilot's plan is the Reviewing switch's fact (ruling 14), never a
		   line under a plate nor a chip per row. */
		expect(view.container.querySelector("[data-pilot]")).toBeNull();
		expect(view.queryByText(/would review/)).toBeNull();
		expect(view.queryByText(/pilot:/)).toBeNull();
		/* Under Needs you the row leads with its obligation (ruling 8; ledger
		   314) — asks and re-reviews share the plate, so the row says which; a
		   bare ask prints `asked you`, never nothing. Under Volunteers and
		   Later the plate says it and the word is the next fact or nothing. */
		const lineOf = (plate: string, pr: number) => (plateOf(view, plate).querySelector(`[data-pr="${pr}"]`) as HTMLElement).textContent ?? "";
		expect(lineOf("needsYou", 3473)).toContain("asked you · CI + CodeRabbit at head");
		expect(lineOf("needsYou", 11)).toContain("asked you");
		expect(lineOf("needsYou", 3394)).toContain("re-review due · you reviewed aaaaaaa");
		expect(lineOf("volunteers", 3303)).toContain("CI + CodeRabbit at head");
		expect(lineOf("volunteers", 3303)).not.toContain("needs volunteers");
		expect(lineOf("later", 3220)).not.toContain("waiting on others");
		expect(lineOf("later", 3467)).not.toContain("with their author");
	});

	test("the obligation's label stays a Filters search term though neither the row nor a plate prints it", () => {
		/* The unmatched root #10 is filtered before stacking, so #11 stands alone. */
		const asked = screenOf(board, "asked").needsYou.map((node) => node.row.pr);
		expect(asked).toEqual([3473, 11]);
		expect(screenOf(board, "asked").later).toEqual([]);
		expect(screenOf(board, "volunteers").volunteers.map((node) => node.row.pr)).toEqual([3303]);
	});

	test("the two switches are header pills beside Filters, each flipping its action, each with its own fact (ruling 14); no strip, no Filters bar, no read-age fact under the header", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		/* The shell's title slot, as ContextPage lends it: the pills portal in. */
		const slot = document.createElement("span");
		document.body.appendChild(slot);
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, titleActions: slot }}>
				<TeamPrsView draw={board} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={stage} />
			</TendViewProvider>,
		);
		const pills = within(slot);
		expect(pills.getByRole("button", { name: "Filters" })).toBeDefined();
		expect(pills.getByRole("switch", { name: "Reviewing" }).getAttribute("aria-checked")).toBe("false");
		expect(pills.getByRole("switch", { name: "Fixing" }).getAttribute("aria-checked")).toBe("false");
		const reviewing = slot.querySelector('[data-switch="reviewing"]') as HTMLElement;
		const fixing = slot.querySelector('[data-switch="fixing"]') as HTMLElement;
		expect(reviewing.textContent).toBe("Reviewingoff · would start 2");
		expect(reviewing.getAttribute("title")).toBe("#3473, #3394");
		expect(fixing.textContent).toBe("Fixingoff · 3 queued · 1 running");
		/* The pilot's plan in the UI face — the state word muted, the fact in
		   ink — never a mono faint debug string (visual review 2, 1.4). */
		const plan = reviewing.querySelector("[data-switch-fact]") as HTMLElement;
		expect(plan.className).toContain("text-note");
		expect(plan.className).not.toContain("font-mono");
		expect(within(plan).getByText("would start 2").className).toContain("text-ink");
		expect(pills.getByRole("button", { name: "Refresh" })).toBeDefined();
		/* Nothing of the strip or the bar stands under the header (rulings 14, 16). */
		expect(view.queryByRole("status", { name: "Pull request status" })).toBeNull();
		expect(view.container.querySelector("[data-strip]")).toBeNull();
		expect(view.container.textContent).not.toContain("switch off");
		expect(view.container.textContent).not.toContain("GitHub read");
		fireEvent.click(pills.getByRole("switch", { name: "Fixing" }));
		fireEvent.click(pills.getByRole("switch", { name: "Reviewing" }));
		await waitFor(() => expect(calls).toEqual([{ action: "fixing", input: { on: true } }, { action: "reviewing", input: { on: true } }]));
		expect(view.queryByText(/workers active/)).toBeNull();
		expect(view.queryByRole("status", { name: "Pull request data status" })).toBeNull();
		slot.remove();
	});

	test("a board drawn from the last-good cache (B2.a): the refresh glyph goes amber and says the read's age; a row's age carries how old its facts are as its title", () => {
		const resting = computeBoard({ ...region, rows: region.rows.map((row) => ({ ...row, factsAge: 14 })), feed: { generatedAt: "2026-09-11T11:45:00Z", fromCache: true, stale: true, ageMinutes: 15 } }, Date.parse("2026-09-11T12:00:00Z"));
		const slot = document.createElement("span");
		document.body.appendChild(slot);
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, titleActions: slot, context: { ...prsRuntime.context, draw: resting } as unknown as TendViewRuntime["context"] }}>
				<TeamPrsView draw={resting} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
			</TendViewProvider>,
		);
		const refresh = within(slot).getByRole("button", { name: "Refresh" });
		expect(refresh.className).toContain("text-amber");
		expect(refresh.getAttribute("title")).toContain("read 15m ago · may be stale");
		const asked = plateOf(view, "needsYou").querySelector('[data-pr="3473"]') as HTMLElement;
		expect(within(asked).getByText("145d").getAttribute("title")).toBe("facts 14m old");
		slot.remove();
	});

	test("the press is on the row (ruling 9): Review at rest on a Needs-you market row with Mute · ↗ · ⋯ under the pointer; a Volunteers row keeps Review under the pointer; the age wears its wait (ruling 11)", () => {
		const view = render(
			<TendViewProvider runtime={prsRuntime}>
				<TeamPrsView draw={board} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
			</TendViewProvider>,
		);
		const asked = plateOf(view, "needsYou").querySelector('[data-pr="3473"]') as HTMLElement;
		/* The visible press is the lead, in flow at the line's end; the hover
		   verbs overlay to its left (ruling 10). */
		const lead = asked.querySelector("[data-lead]") as HTMLElement;
		expect(within(lead).getByRole("button", { name: "Review" })).toBeDefined();
		expect(within(asked).getByRole("button", { name: "Mute" })).toBeDefined();
		expect(within(asked).getByRole("link", { name: "#3473 on GitHub" })).toBeDefined();
		expect(within(asked).getByRole("button", { name: "More on #3473" })).toBeDefined();
		expect(lead.contains(within(asked).getByRole("button", { name: "Mute" }))).toBe(false);
		/* A market row carries no landing bar (ruling 12); the age of a row
		   3473h old under Needs you is red (ruling 11). */
		expect(asked.querySelector("[data-landing]")).toBeNull();
		expect(within(asked).getByText("145d").className).toContain("text-red");
		/* Under Volunteers nobody waits on Brian: no lead press, Review under the pointer. */
		const volunteer = plateOf(view, "volunteers").querySelector('[data-pr="3303"]') as HTMLElement;
		expect(volunteer.querySelector("[data-lead]")).toBeNull();
		expect(within(volunteer).getByRole("button", { name: "Review" })).toBeDefined();
		expect(within(volunteer).getByText("138d").className).toContain("text-faint");
		/* The stack's fold chip is a chevron and a count, never a word (ruling 13). */
		const root = plateOf(view, "needsYou").querySelector('[data-pr="10"]') as HTMLElement;
		const chip = within(root).getByRole("button", { name: "Fold 1 inside" });
		expect(chip.textContent).toBe("1");
		fireEvent.click(chip);
		expect(root.querySelector('[data-pr="11"]')).toBeNull();
	});

	test("Brian's own red PR wears the landing bar, the Next sentence in red and Fix at rest; a green one wears Auto merge (rulings 7, 9, 12)", () => {
		const mine = computeBoard({ ...region, rows: [mine3260(), { ...facts(digest(3080, { author: "brian", waitingHours: 7 })), detail: { checks: { state: "passing", failing: [] }, hasConflict: false, approvalsAtHead: 1, changesRequestedAtHead: [], mergeQueueEntry: null, headRefName: "brian/canary", baseRefName: "main", isCrossRepository: false, headSha: SHA }, landing: { state: "OPEN", isDraft: false, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", autoMerge: false, queue: null, headSha: SHA, checks: null, readAt: "2026-09-11T11:58:00Z" } }] }, Date.parse("2026-09-11T12:00:00Z"));
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, context: { ...prsRuntime.context, draw: mine } as unknown as TendViewRuntime["context"] }}>
				<TeamPrsView draw={mine} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
			</TendViewProvider>,
		);
		const red = plateOf(view, "needsYou").querySelector('[data-pr="3260"]') as HTMLElement;
		expect(red.querySelector("[data-landing]")?.getAttribute("data-landing")).toBe("bad ok bad ok");
		expect(within(red).getByText("rebase onto main — conflict").className).toContain("text-red");
		expect(within(red.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Fix" })).toBeDefined();
		expect(red.textContent).not.toContain("✕");
		const green = plateOf(view, "yours").querySelector('[data-pr="3080"]') as HTMLElement;
		expect(green.querySelector("[data-landing]")?.getAttribute("data-landing")).toBe("ok ok ok ok");
		expect(within(green.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Auto merge" })).toBeDefined();
		expect(within(green).getByText("ready to merge").className).toContain("text-green");
		/* The pointer's cluster carries Watch on a green row of his (ruling 9;
		   visual review 2, 1.5), beside the lead — never in its place; the ⋯
		   carries it too, so touch loses nothing. */
		const watch = within(green).getByRole("button", { name: "Watch" });
		expect((green.querySelector("[data-lead]") as HTMLElement).contains(watch)).toBe(false);
		fireEvent.click(within(green).getByRole("button", { name: "More on #3080" }));
		expect(within(green).getByRole("menuitem", { name: "Watch" })).toBeDefined();
		/* The red row's cluster holds no Watch: its fix press is the lead, Fix. */
		expect(within(red).queryByRole("button", { name: "Watch" })).toBeNull();
	});

	test("a Working row's pointer cluster carries Stop fixing in red, the same verb its ⋯ holds (ruling 9; visual review 2, 1.5)", () => {
		const view = render(
			<TendViewProvider runtime={prsRuntime}>
				<TeamPrsView draw={board} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
			</TendViewProvider>,
		);
		const working = plateOf(view, "working").querySelector('[data-pr="3300"]') as HTMLElement;
		expect(working.querySelector("[data-lead]")).toBeNull();
		const stop = within(working).getByRole("button", { name: "Stop fixing" });
		expect(stop.className).toContain("text-red");
		fireEvent.click(within(working).getByRole("button", { name: "More on #3300" }));
		expect(within(working).getByRole("menuitem", { name: "Stop fixing" })).toBeDefined();
	});

	test("a failed lane's row under Needs you wears `fix failed · reason` in red, Watch again at rest, and Unwatch in its ⋯ (X2; ruling 9)", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const failed = computeBoard({ ...region, rows: [facts(digest(3394, { author: "brian" }))], fixing: { lanes: [{ pr: 3394, title: "PR 3394", branch: "fix/3394", listed: true, live: false, region: "your-call", state: "failed", reason: "returned without reporting ×2", folds: [] }], listed: [3394], capacity: { active: 0, limit: 30 } } }, Date.parse("2026-09-11T12:00:00Z"));
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, context: { ...prsRuntime.context, draw: failed } as unknown as TendViewRuntime["context"] }}>
				<TeamPrsView draw={failed} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={stage} />
			</TendViewProvider>,
		);
		const row = plateOf(view, "needsYou").querySelector('[data-pr="3394"]') as HTMLElement;
		expect(within(row).getByText("fix failed").className).toContain("text-red");
		expect(row.textContent).toContain("returned without reporting ×2");
		expect(within(row.querySelector("[data-lead]") as HTMLElement).getByRole("button", { name: "Watch again" })).toBeDefined();
		fireEvent.click(within(row).getByRole("button", { name: "More on #3394" }));
		const unwatch = within(row).getByRole("menuitem", { name: "Unwatch" });
		fireEvent.click(unwatch);
		fireEvent.click(within(row).getByRole("button", { name: "Watch again" }));
		await waitFor(() => expect(calls).toEqual([{ action: "stop-fixing", input: { pr: 3394 } }, { action: "watch", input: { pr: 3394 } }]));
	});

	test("a muted PR leaves Needs you for Later, folded until opened, where its press is Unmute; an unmuted row's hover press is Mute (PR-07)", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		/* #3473 asked Brian; muted at its head it files under Later, and Needs you counts one fewer — two: #3394 and #11, the with-author root #10 inside the folder but not the plate's (ledger 315). */
		const muted = computeBoard({ ...region, muted: { "3473": region.rows[0]!.pr.headSha } }, Date.parse("2026-09-11T12:00:00Z"));
		const view = render(
			<TendViewProvider runtime={{ ...runtime, context: { ...runtime.context, draw: muted } as unknown as TendViewRuntime["context"] }}>
				<TeamPrsView draw={muted} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={stage} />
			</TendViewProvider>,
		);
		expect(headerOf(view, "needsYou").textContent).toBe("Needs you2");
		expect(plateOf(view, "needsYou").querySelector('[data-pr="3473"]')).toBeNull();
		expect(headerOf(view, "later").textContent).toBe("Later3waiting 1 · with their author 1 · muted 1");
		expect(headerOf(view, "later").getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(headerOf(view, "later"));
		/* Later reads fold by fold (ruling 5): waiting, with their author, then muted. */
		expect([...plateOf(view, "later").querySelectorAll("[data-pr]")].map((line) => line.getAttribute("data-pr"))).toEqual(["3220", "3467", "3473"]);
		const line = plateOf(view, "later").querySelector('[data-pr="3473"]') as HTMLElement;
		expect(line.textContent).toContain("muted");
		fireEvent.click(within(line).getByRole("button", { name: "Unmute" }));
		/* An unmuted market row offers Mute beside its verb, never in its place. */
		const waiting = plateOf(view, "later").querySelector('[data-pr="3220"]') as HTMLElement;
		fireEvent.click(within(waiting).getByRole("button", { name: "Mute" }));
		/* The door onto the desk is the row itself, never an "Open" press (ruling 9). */
		expect(within(waiting).queryByRole("button", { name: "Open" })).toBeNull();
		await waitFor(() => expect(calls).toEqual([{ action: "unmute", input: { pr: 3473 } }, { action: "mute", input: { pr: 3220 } }]));
	});
});

/* ————— the desk: Next above the ledger, tones on the marks, the report first (PR-05, PR-06) ————— */

const SHA = "f".repeat(40);
/** Brian's #3260 as the audit saw it: red CI (the ADR gate), three approvals,
 *  a conflict, auto merge on — and a worker's report kept from an earlier
 *  fold, the lane long gone. */
const mine3260 = (): BoardRowFacts => ({
	...facts(digest(3260, { author: "brian", headSha: SHA, headRefName: "brian/the-2584", baseRefName: "main", title: "feat(infra): prototype Cloud Run" })),
	detail: { checks: { state: "failing", failing: ["ADR Approval Gate"] }, hasConflict: true, approvalsAtHead: 3, changesRequestedAtHead: [], mergeQueueEntry: null, headRefName: "brian/the-2584", baseRefName: "main", isCrossRepository: false, headSha: SHA },
	landing: { state: "OPEN", isDraft: false, mergeable: "CONFLICTING", mergeStateStatus: "DIRTY", autoMerge: true, queue: null, headSha: SHA, checks: null, readAt: "2026-09-11T11:58:00Z" },
});
/* The report's writer is the lane still on the board (`lane`), so its
   transcript is the folded conversation (ruling 21). */
const kept = {
	report: { pr: 3260, verdict: "needs-brian" as const, summary: "Rebased onto main; the ADR gate wants a sign-off I cannot give.", questions: ["Approve the ADR yourself, or ask @alanpog?", "Keep the fallback route?"], observedAt: "2026-09-11T10:00:00Z", headSha: SHA, ciStatus: "failing", threadsAnswered: [], followUps: [] },
	fold: "Rebase · conflict",
	sessionId: lane.id,
	verifiedSha: "a".repeat(40),
};
const deskBoard = (withReport: boolean) =>
	computeBoard({ ...region, rows: [mine3260()], fixing: { lanes: [], listed: [], ...(withReport ? { reports: { "3260": kept } } : {}) } }, Date.parse("2026-09-11T12:00:00Z"));
const deskOf = (board: PrsBoard, dispatch: DeskArgs["dispatch"] = async () => ({})) =>
	render(
		<TendViewProvider runtime={{ ...runtime, context: { ...runtime.context, draw: board } as unknown as TendViewRuntime["context"] }}>
			<Desk {...deskProps("3260")} draw={board} dispatch={dispatch} />
		</TendViewProvider>,
	);

describe("the Pull requests desk says what to do next (PR-05)", () => {
	test("the Next card leads the desk — the gate, the `then` clause, the bar, the one primary press — the header carries the state word and no verb, and each step's mark wears its gate's tone (rulings 18, 19, 25)", () => {
		const view = deskOf(deskBoard(false));
		const next = view.container.querySelector("[data-next]") as HTMLElement;
		expect(next.textContent).toBe("Nextrebase onto main — conflictthen fix CI — ADR Approval GateFix");
		expect(next.querySelector("[data-landing]")?.getAttribute("data-landing")).toBe("bad ok bad ok");
		expect(within(next).getByRole("button", { name: "Fix" }).className).toContain("bg-ink");
		const ledger = view.container.querySelector("[data-step]")!.parentElement!;
		expect(next.compareDocumentPosition(ledger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		/* The header: the row's word — `needs you`, never `yours` — GitHub,
		   split, ⋯; the press is the card's, not the header's. */
		const head = view.container.querySelector("[data-desk] > div") as HTMLElement;
		expect(head.textContent).toContain("needs you");
		expect(head.textContent).not.toContain("yours");
		expect(within(head).queryByRole("button", { name: "Fix" })).toBeNull();
		expect(within(head).getByRole("link", { name: "#3260 on GitHub" })).toBeDefined();
		/* No chip row above the title (ruling 20). */
		expect(view.container.textContent).not.toContain("changes requested");
		expect(view.queryByText("conflict")).toBeNull();
		/* The Land step says its state once (defect 4): the switch, no `auto merge on` beside it. */
		const land = view.container.querySelector('[data-step="land"]') as HTMLElement;
		expect(within(land).getByRole("switch", { name: "Auto merge" })).toBeDefined();
		expect(land.textContent).not.toContain("auto merge on");
		expect([...view.container.querySelectorAll("[data-step][data-state]")].map((step) => [step.getAttribute("data-step"), step.getAttribute("data-tone")])).toEqual([
			["ci", "bad"],
			["review", "ok"],
			["rebase", "bad"],
			["land", "ok"],
		]);
		/* Without a report the composer stands as before, unfolded. */
		expect(view.queryByRole("button", { name: /^Conversation/ })).toBeNull();
		expect(view.container.querySelector("[data-first-message]")).not.toBeNull();
	});

	test("opening the desk asks refresh for this PR's facts — the input the action declares", async () => {
		const calls: Array<{ action: string; input: unknown }> = [];
		deskOf(deskBoard(false), async (action, input) => { calls.push({ action, input }); return {}; });
		await waitFor(() => expect(calls).toEqual([{ action: "refresh", input: { pr: 3260 } }]));
	});

	/* B4: what Brian types under his PR rides the Fix press as the lane's
	   instruction — `watch { pr, instruction }` — never a separate hand that
	   the fold then talks over. */
	test("the composer's Fix press carries the typed words to watch as the instruction", async () => {
		const calls: Array<{ action: string; input: unknown }> = [];
		const view = deskOf(deskBoard(false), async (action, input) => { calls.push({ action, input }); return {}; });
		const composer = view.container.querySelector("[data-first-message] textarea") as HTMLTextAreaElement;
		fireEvent.input(composer, { target: { value: "rebase first, then squash the fixups" } });
		/* The composer's own press — the Next card's Fix reads the same words (R3). */
		fireEvent.click(within(view.container.querySelector("[data-first-message]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(calls.filter((call) => call.action !== "refresh")).toEqual([
			{ action: "watch", input: { pr: 3260, instruction: "rebase first, then squash the fixups" } },
		]));
	});
});

describe("the Pull requests desk keeps the report (PR-06)", () => {
	test("the report card is the first card after the ledger; the conversation folds under it until asked for", () => {
		const view = deskOf(deskBoard(true));
		const card = view.container.querySelector('[data-report="3260"]') as HTMLElement;
		expect(card).not.toBeNull();
		expect(card.previousElementSibling?.querySelector('[data-step="land"]')).not.toBeNull();
		/* The verdict in the board's words (ruling 21), the list without the browser's indent (defect 1). */
		expect(card.textContent).toContain("needs you");
		expect(card.textContent).not.toContain("needs-brian");
		expect(card.querySelector("ol")?.className).toContain("list-none");
		expect(card.textContent).toContain("Rebase · conflict");
		expect(card.textContent).toContain("Rebased onto main; the ADR gate wants a sign-off I cannot give.");
		expect(card.textContent).toContain("verified at aaaaaaa");
		expect([...card.querySelectorAll("[data-question]")].map((question) => question.textContent)).toEqual([
			"1Approve the ADR yourself, or ask @alanpog?Answer",
			"2Keep the fallback route?Answer",
		]);
		/* Folded, the composer still stands (the artboard; what Brian types is
		   the launch's instruction); unfolded, the writer's transcript takes
		   its place — the shell's Conversation carries its own composer. */
		const fold = view.getByRole("button", { name: /^Conversation/ });
		expect(fold.getAttribute("aria-expanded")).toBe("false");
		expect(view.container.querySelector("[data-first-message]")).not.toBeNull();
		expect(view.container.querySelector("[data-conversation]")).toBeNull();
		fireEvent.click(fold);
		expect(fold.getAttribute("aria-expanded")).toBe("true");
		expect(view.container.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe(lane.id);
		expect(view.container.querySelector("[data-first-message]")).toBeNull();
	});

	test("a kept report whose writer left the board folds nothing: no Conversation line, the composer alone", () => {
		const gone = computeBoard({ ...region, rows: [mine3260()], fixing: { lanes: [], listed: [], reports: { "3260": { ...kept, sessionId: "worker:gone" } } } }, Date.parse("2026-09-11T12:00:00Z"));
		const view = deskOf(gone);
		expect(view.container.querySelector('[data-report="3260"]')).not.toBeNull();
		expect(view.queryByRole("button", { name: /^Conversation/ })).toBeNull();
		expect(view.container.querySelector("[data-first-message]")).not.toBeNull();
	});

	test("a question's press seeds the composer with the question when no transcript stands, and unfolds the writer's conversation with the question as its lead when one does; Dismiss dispatches the PR", async () => {
		const calls: Array<{ action: string; input: unknown }> = [];
		/* The writer gone: the question becomes the composer's first lines. */
		const gone = computeBoard({ ...region, rows: [mine3260()], fixing: { lanes: [], listed: [], reports: { "3260": { ...kept, sessionId: "worker:gone" } } } }, Date.parse("2026-09-11T12:00:00Z"));
		const alone = deskOf(gone);
		fireEvent.click(alone.getByRole("button", { name: "Answer question 2" }));
		expect((alone.container.querySelector("[data-first-message] textarea") as HTMLTextAreaElement).value).toBe("> Keep the fallback route?\n\n");
		cleanup();
		/* The writer on the board: its transcript unfolds, the question rides as the lead. */
		const view = deskOf(deskBoard(true), async (action, input) => { calls.push({ action, input }); return {}; });
		fireEvent.click(view.getByRole("button", { name: "Answer question 2" }));
		expect(view.container.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe(lane.id);
		expect(view.getByRole("button", { name: /^Conversation/ }).getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
		await waitFor(() => expect(calls.filter((call) => call.action !== "refresh")).toEqual([{ action: "dismiss-report", input: { pr: 3260 } }]));
	});

	test("what Brian types rides the launch as `instruction`: the composer's Fix and the Next card's Fix both send it; a bare press sends the plain input", async () => {
		const calls: Array<{ action: string; input: unknown }> = [];
		const view = deskOf(deskBoard(false), async (action, input) => { calls.push({ action, input }); return {}; });
		const composer = () => view.container.querySelector("[data-first-message] textarea") as HTMLTextAreaElement;
		const launches = () => calls.filter((call) => call.action !== "refresh");
		/* Between launches the desk says "Fix…" while the press is busy; the
		   composer is back once the dispatch answered. (Enter shares `send`
		   with the press; happy-dom does not deliver React's onKeyDown on a
		   textarea, so the press stands for both here.) */
		const settled = () => waitFor(() => expect(composer()?.disabled).toBe(false));
		/* Typed, then the composer's press: the row's `watch`, the text along, the composer cleared. */
		fireEvent.input(composer(), { target: { value: "Take the other policy and rebase." } });
		fireEvent.click(within(view.container.querySelector("[data-first-message]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(launches()).toHaveLength(1));
		await settled();
		expect(composer().value).toBe("");
		/* Typed, then the card's press: the card reads the composer too. */
		fireEvent.input(composer(), { target: { value: "Ask @alanpog first." } });
		fireEvent.click(within(view.container.querySelector("[data-next]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(launches()).toHaveLength(2));
		/* Nothing typed: the bare input. */
		await settled();
		fireEvent.click(within(view.container.querySelector("[data-next]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(launches()).toEqual([
			{ action: "watch", input: { pr: 3260, instruction: "Take the other policy and rebase." } },
			{ action: "watch", input: { pr: 3260, instruction: "Ask @alanpog first." } },
			{ action: "watch", input: { pr: 3260 } },
		]));
	});
});

describe("the composer never drops Brian's words (Y1.1)", () => {
	/* The daemon hands words it cannot launch with to a conversation on the
	   PR (controller); when it refuses outright, the composer keeps the text
	   with the refusal under it instead of clearing on the press. */
	test("a refused press leaves the words in the composer with the refusal; the next press that lands clears them", async () => {
		let refuse = true;
		const calls: Array<{ action: string; input: unknown }> = [];
		const view = deskOf(deskBoard(false), async (action, input) => {
			calls.push({ action, input });
			if (action === "watch" && refuse) throw new Error("Pull request #3260 is closed.");
			return {};
		});
		const composer = () => view.container.querySelector("[data-first-message] textarea") as HTMLTextAreaElement;
		fireEvent.input(composer(), { target: { value: "rebase onto main and squash" } });
		fireEvent.click(within(view.container.querySelector("[data-first-message]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(view.getByText("Pull request #3260 is closed.")).toBeDefined());
		expect(composer().value).toBe("rebase onto main and squash");
		expect(composer().disabled).toBe(false);
		/* The same words, pressed again once the daemon takes them: cleared. */
		refuse = false;
		fireEvent.click(within(view.container.querySelector("[data-first-message]") as HTMLElement).getByRole("button", { name: "Fix" }));
		await waitFor(() => expect(composer().value).toBe(""));
		expect(calls.filter((call) => call.action === "watch")).toEqual([
			{ action: "watch", input: { pr: 3260, instruction: "rebase onto main and squash" } },
			{ action: "watch", input: { pr: 3260, instruction: "rebase onto main and squash" } },
		]);
		expect(view.queryByText("Pull request #3260 is closed.")).toBeNull();
	});
});

describe("a market PR's desk leads with the obligation (ruling 22)", () => {
	test("the lead card says asked you · the wait · the fact with Mute and Review; Land reads theirs to land; the size line prints once read", () => {
		const sized: PrsRegion = { ...region, rows: [{ ...facts(digest(3473, { requestedReviewers: ["brian"], reviewable: true, waitingHours: 31, author: "tiago" })), size: { files: 14, additions: 412, deletions: 88, commits: 3 } } as BoardRowFacts] };
		const market = computeBoard(sized, Date.parse("2026-09-11T12:00:00Z"));
		const view = render(
			<TendViewProvider runtime={{ ...runtime, context: { ...runtime.context, draw: market } as unknown as TendViewRuntime["context"] }}>
				<Desk {...deskProps("3473")} draw={market} />
			</TendViewProvider>,
		);
		const lead = view.container.querySelector("[data-lead]") as HTMLElement;
		expect(lead.textContent).toBe("asked you1d ago · CI + CodeRabbit at headMuteReview");
		expect(within(lead).getByRole("button", { name: "Review" }).className).toContain("bg-ink");
		expect(view.container.querySelector("[data-next]")).toBeNull();
		expect((view.container.querySelector('[data-step="land"]') as HTMLElement).textContent).toContain("theirs to land");
		expect(view.queryByRole("switch", { name: "Auto merge" })).toBeNull();
		expect((view.container.querySelector("[data-size]") as HTMLElement).textContent).toBe("14 files+412 −883 commits");
		const head = view.container.querySelector("[data-desk] > div") as HTMLElement;
		expect(head.textContent).toContain("needs you");
	});

	test("the lead card names who else GitHub still asks — `@mariana also asked` — and says the obligation once, though the row's word leads with it (ruling 22; ledger 311)", () => {
		const shared: PrsRegion = { ...region, rows: [facts(digest(3473, { requestedReviewers: ["mariana", "brian"], reviewable: true, waitingHours: 31, author: "tiago" }))] };
		const market = computeBoard(shared, Date.parse("2026-09-11T12:00:00Z"));
		expect(market.market[0]!.glance.word).toBe("asked you · CI + CodeRabbit at head");
		const view = render(
			<TendViewProvider runtime={{ ...runtime, context: { ...runtime.context, draw: market } as unknown as TendViewRuntime["context"] }}>
				<Desk {...deskProps("3473")} draw={market} />
			</TendViewProvider>,
		);
		const lead = view.container.querySelector("[data-lead]") as HTMLElement;
		expect(lead.textContent).toBe("asked you1d ago · CI + CodeRabbit at head · @mariana also askedMuteReview");
	});
});

describe("the Pull requests page's lane rows are session rows (WK-03)", () => {
	/* WK-03: a lane row under a PR is a session row too — right-click is its
	   ⋯ menu at the pointer, WebKit's own held back. */
	test("right-click on a lane row opens the session menu at the pointer instead of WebKit's own", () => {
		const menus: Array<{ id: string; at: { x: number; y: number } }> = [];
		const withLane: PrsRegion = { ...region, fixing: { lanes: [{ ...fixLane(3300, "running", "fixing"), sessionId: lane.id }, ...region.fixing!.lanes.slice(1)], listed: [3300, 1, 2, 3], capacity: { active: 1, limit: 30 } } };
		const laneBoard = computeBoard(withLane, Date.parse("2026-09-11T12:00:00Z"));
		type PageSession = Parameters<typeof TeamPrsView>[0]["sessions"][number];
		const view = render(
			<TendViewProvider runtime={{ ...prsRuntime, context: { ...prsRuntime.context, draw: laneBoard } as unknown as TendViewRuntime["context"] }}>
				<TeamPrsView draw={laneBoard} sessions={[lane as unknown as PageSession]} frame={null} dispatch={async () => ({})} stage={{ ...stage, sessionMenu: (id, at) => menus.push({ id, at }) }} />
			</TendViewProvider>,
		);
		const laneRow = view.getByText("fix lane").parentElement as HTMLElement;
		expect(fireEvent.contextMenu(laneRow, { clientX: 300, clientY: 120 })).toBe(false);
		expect(menus).toEqual([{ id: lane.id, at: { x: 300, y: 120 } }]);
	});
});
