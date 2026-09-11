/**
 * This context's desks are keyed by PR number, and every way into a session
 * opens a desk now (DK-09) — so its `Desk` must tell a key that names a
 * worker from one that names a pull request, and answer the first with that
 * worker's conversation instead of staging a PR that does not exist. The
 * page is five plates (redesign ruling 1) — Needs you · Working · Yours ·
 * Volunteers · Later — the view-model filing every row; the two switches
 * stand under the header with their own facts (ruling 14), and a muted PR
 * files under Later with Unmute as its press (PR-07).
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
/** A plate's header: its label and count in one button. */
const headerOf = (view: ReturnType<typeof render>, id: string): HTMLElement => within(plateOf(view, id)).getByRole("button", { name: /^\S.*\d$/ });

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
		expect(headerOf(view, "needsYou").textContent).toBe("Needs you4");
		expect(headerOf(view, "volunteers").textContent).toBe("Volunteers1");
		expect(headerOf(view, "later").textContent).toBe("Later2");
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
		/* No row repeats its obligation (review 1.2): the word is the next
		   fact or nothing, never "asked you". */
		const lineOf = (plate: string, pr: number) => (plateOf(view, plate).querySelector(`[data-pr="${pr}"]`) as HTMLElement).textContent ?? "";
		expect(lineOf("needsYou", 3473)).toContain("CI + CodeRabbit at head");
		expect(lineOf("needsYou", 3473)).not.toContain("asked you");
		expect(lineOf("needsYou", 11)).not.toContain("asked you");
		expect(lineOf("needsYou", 3394)).toContain("you reviewed aaaaaaa");
		expect(lineOf("needsYou", 3394)).not.toContain("re-review due");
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

	test("the two switches stand under the header, each flipping its action, each with its own fact (ruling 14); the read age, the queue's 'switch off' and the footer's Fixing sentence are gone", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		const view = render(
			<TendViewProvider runtime={prsRuntime}>
				<TeamPrsView draw={board} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={stage} />
			</TendViewProvider>,
		);
		const strip = view.getByRole("status", { name: "Pull request status" });
		expect(within(strip).getByRole("switch", { name: "Reviewing" }).getAttribute("aria-checked")).toBe("false");
		expect(within(strip).getByRole("switch", { name: "Fixing" }).getAttribute("aria-checked")).toBe("false");
		expect(within(strip).getByText("would start 2").getAttribute("title")).toBe("#3473, #3394");
		expect(strip.textContent).toContain("3 queued · 1 running");
		expect(strip.textContent).not.toContain("switch off");
		expect(strip.textContent).not.toContain("#3300");
		expect(strip.textContent).not.toContain("GitHub read");
		fireEvent.click(within(strip).getByRole("switch", { name: "Fixing" }));
		fireEvent.click(within(strip).getByRole("switch", { name: "Reviewing" }));
		await waitFor(() => expect(calls).toEqual([{ action: "fixing", input: { on: true } }, { action: "reviewing", input: { on: true } }]));
		expect(view.queryByText(/workers active/)).toBeNull();
		expect(view.queryByRole("status", { name: "Pull request data status" })).toBeNull();
	});

	test("a muted PR leaves Needs you for Later, folded until opened, where its press is Unmute; an unmuted row's hover press is Mute (PR-07)", async () => {
		const calls: Array<{ action: string; input: object }> = [];
		/* #3473 asked Brian; muted at its head it files under Later, and Needs you counts one fewer. */
		const muted = computeBoard({ ...region, muted: { "3473": region.rows[0]!.pr.headSha } }, Date.parse("2026-09-11T12:00:00Z"));
		const view = render(
			<TendViewProvider runtime={{ ...runtime, context: { ...runtime.context, draw: muted } as unknown as TendViewRuntime["context"] }}>
				<TeamPrsView draw={muted} sessions={[]} frame={null} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} stage={stage} />
			</TendViewProvider>,
		);
		expect(headerOf(view, "needsYou").textContent).toBe("Needs you3");
		expect(plateOf(view, "needsYou").querySelector('[data-pr="3473"]')).toBeNull();
		expect(headerOf(view, "later").textContent).toBe("Later3");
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
		expect(within(waiting).getByRole("button", { name: "Open" })).toBeDefined();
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
const kept = {
	report: { pr: 3260, verdict: "needs-brian" as const, summary: "Rebased onto main; the ADR gate wants a sign-off I cannot give.", questions: ["Approve the ADR yourself, or ask @alanpog?", "Keep the fallback route?"], observedAt: "2026-09-11T10:00:00Z", headSha: SHA, ciStatus: "failing", threadsAnswered: [], followUps: [] },
	fold: "Rebase · conflict",
	sessionId: "worker:3260",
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
	test("the Next line stands above the ledger and each step's mark wears its gate's tone", () => {
		const view = deskOf(deskBoard(false));
		const next = view.container.querySelector("[data-next]") as HTMLElement;
		expect(next.textContent).toBe("Nextrebase onto main — conflict");
		const ledger = view.container.querySelector("[data-step]")!.parentElement!;
		expect(next.compareDocumentPosition(ledger) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
		expect([...view.container.querySelectorAll("[data-step]")].map((step) => [step.getAttribute("data-step"), step.getAttribute("data-tone")])).toEqual([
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
		fireEvent.click(view.getByRole("button", { name: "Fix" }));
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
		expect(card.textContent).toContain("needs-brian");
		expect(card.textContent).toContain("Rebase · conflict");
		expect(card.textContent).toContain("Rebased onto main; the ADR gate wants a sign-off I cannot give.");
		expect(card.textContent).toContain("verified at aaaaaaa");
		expect([...card.querySelectorAll("[data-question]")].map((question) => question.textContent)).toEqual([
			"1Approve the ADR yourself, or ask @alanpog?Answer",
			"2Keep the fallback route?Answer",
		]);
		const fold = view.getByRole("button", { name: /^Conversation/ });
		expect(fold.getAttribute("aria-expanded")).toBe("false");
		expect(view.container.querySelector("[data-first-message]")).toBeNull();
		fireEvent.click(fold);
		expect(fold.getAttribute("aria-expanded")).toBe("true");
		expect(view.container.querySelector("[data-first-message]")).not.toBeNull();
	});

	test("a question's press opens the composer with the question as its first lines; Dismiss dispatches the PR", async () => {
		const calls: Array<{ action: string; input: unknown }> = [];
		const view = deskOf(deskBoard(true), async (action, input) => { calls.push({ action, input }); return {}; });
		fireEvent.click(view.getByRole("button", { name: "Answer question 2" }));
		const composer = view.container.querySelector("[data-first-message] textarea") as HTMLTextAreaElement;
		expect(composer.value).toBe("> Keep the fallback route?\n\n");
		fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
		await waitFor(() => expect(calls.filter((call) => call.action !== "refresh")).toEqual([{ action: "dismiss-report", input: { pr: 3260 } }]));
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
