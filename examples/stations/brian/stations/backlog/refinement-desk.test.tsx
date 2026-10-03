/**
 * The refinement desk (DAY-03): the backlog by project. With a prep, a plate
 * per project Brian put in it — its summary as facts, a glyph to its agent —
 * each ticket with spec state, blockers, open questions and the proposal
 * waiting; the presenter's glyph opens its board. With none, the listed
 * tickets by project.
 */

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, within } from "../../../../../packages/renderer/test-support/render";

import { TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit";

import type { Refinement } from "./lib/refinement-items";
import { Desk } from "./tend.view";
import { drawOf } from "./testing/board";
import { NOW, type World } from "./testing/world";
import type { BacklogDrawLike } from "./presentation";

afterEach(() => { cleanup(); });

const world: World = {
	tickets: [
		{ id: "THE-1", title: "Stream the board", status: "inProgress", project: "Tend", remembered: { specced: true } },
		{ id: "THE-6", title: "A ticket nobody read", status: "backlog", project: "Tend" },
		{ id: "THE-9", title: "Loose end", status: "backlog" },
	],
};

const MEETING = { title: "Sprint Grooming", start: Date.parse("2026-10-02T13:00:00Z"), end: Date.parse("2026-10-02T14:00:00Z") };
const REFINEMENT: Refinement = {
	publishedAt: Date.parse(NOW),
	meeting: MEETING,
	presenter: { sessionId: "s-presenter", isAlive: true },
	isFollowedUp: false,
	projects: [{
		name: "Deadlines",
		agent: { sessionId: "s-deadlines", isAlive: true },
		summary: { specced: 1, speccing: 0, none: 1, open: 1, proposed: 1, split: 0 },
		tickets: [
			{ key: "THE-1", title: "Emit Deadline events", spec: "specced", blockedBy: [], questions: [], assignee: "Brian", proposals: [] },
			{ key: "THE-2", title: "Deadline digest", spec: "none", blockedBy: ["THE-1"], questions: ["Weekly or daily?"], assignee: "Alan", proposals: ["split", "assign"] },
		],
	}],
};

type Opened = { kind: "opened"; key: string } | { kind: "session"; id: string; how: string };

const mount = (draw: BacklogDrawLike) => {
	const opened: Opened[] = [];
	const stage: RegionStage = {
		key: "refinement",
		open: (key) => { opened.push({ kind: "opened", key }); },
		close: () => {},
		openSession: (id, how) => { opened.push({ kind: "session", id, how }); },
	};
	const runtime = { station: { id: "backlog", title: "Backlog", updatedRevision: 0, draw, view: null, pendingVersion: null, sessions: [], frame: null }, titleId: "t", now: Date.parse(NOW) } as unknown as TendViewRuntime;
	const view = render(
		<TendViewProvider runtime={runtime}>
			<Desk draw={draw} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} staged="refinement" Conversation={() => null} />
		</TendViewProvider>,
	);
	return { view, opened };
};

test("a prep draws a plate per project — the summary as its facts — and each ticket with its assignee, spec state, blockers, questions and every proposal waiting", () => {
	const { view } = mount({ ...drawOf(world), refinement: REFINEMENT });
	expect(view.container.textContent).toContain("Sprint Grooming");
	const project = view.container.querySelector("[data-refinement-project='Deadlines']") as HTMLElement;
	expect(project.textContent).toContain("specced");
	expect(project.textContent).toContain("open");
	const digest = within(project).getByText("Deadline digest").closest("[data-refinement-ticket]") as HTMLElement;
	expect(digest.textContent).toContain("No spec");
	expect(digest.textContent).toContain("Blocked by THE-1");
	expect(digest.textContent).toContain("Weekly or daily?");
	expect(digest.textContent).toContain("Split proposed");
	expect(digest.textContent).toContain("Reassign proposed");
	expect(digest.querySelector("[data-assignee]")!.textContent).toBe("Alan");
});

test("the project's glyph opens its agent beside, the presenter's its board, a ticket's its desk", () => {
	const { view, opened } = mount({ ...drawOf(world), refinement: REFINEMENT });
	fireEvent.click(view.getByRole("button", { name: "Talk to the Deadlines agent" }));
	fireEvent.click(view.getByRole("button", { name: "Open the presenting agent's board" }));
	fireEvent.click(view.getByRole("button", { name: "Open THE-2" }));
	expect(opened).toEqual([{ kind: "session", id: "s-deadlines", how: "beside" }, { kind: "session", id: "s-presenter", how: "beside" }, { kind: "opened", key: "THE-2" }]);
});

test("with no prep, the listed tickets read by project, the ones without a project last", () => {
	const { view } = mount(drawOf(world));
	expect([...view.container.querySelectorAll("[data-refinement-project]")].map((section) => section.getAttribute("data-refinement-project"))).toEqual(["Tend", "No project"]);
	expect(view.container.textContent).toContain("no refinement prep stands");
	const board = view.container.querySelector("[data-refinement-ticket='THE-1']") as HTMLElement;
	expect(board.textContent).toContain("Specced");
});
