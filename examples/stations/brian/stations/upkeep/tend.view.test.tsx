import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "../../../../../packages/renderer/test-support/render";
import type { ReactNode } from "react";

import { TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit";
import { standKit } from "../../../../../packages/kit/test-support/render-on-clock";

import UpkeepView from "./region";
import { Desk, present } from "./tend.view";
import type { DrawnCase, DrawnClones, DrawnStation, DrawnWatcher, UpkeepDraw } from "./view";

afterEach(() => { cleanup(); for (const slot of document.querySelectorAll("[data-title-slot]")) slot.remove(); });

const NOW = "2026-10-09T12:00:00.000Z";

type Session = { id: string; displayName: string; alive: boolean; machine: string; terminal: string; mail: { revision: number; count: number }; card: { station: null; agent: null } };
const sessionOf = (id: string, displayName: string): Session => ({ id, displayName, alive: true, machine: "local", terminal: "t", mail: { revision: 0, count: 0 }, card: { station: null, agent: null } });

const runtimeOf = (draw: UpkeepDraw | null, sessions: Session[] = []): TendViewRuntime => ({
	station: { id: "upkeep", title: "Upkeep", updatedRevision: 0, draw, view: null, sessions, frame: null } as unknown as TendViewRuntime["station"],
	titleId: "upkeep-title",
	now: Date.parse(NOW),
});

type Happened = { kind: "dispatched"; action: string; input: object } | { kind: "sessionOpened"; id: string; how: string } | { kind: "closed" };
const stageOf = (happened: Happened[]): RegionStage => ({
	key: null,
	open: () => {},
	close: () => { happened.push({ kind: "closed" }); },
	openSession: (id, how) => { happened.push({ kind: "sessionOpened", id, how }); },
});

const ready: DrawnCase = {
	id: "R-14", title: "Push on an ADR question refused although Brian pressed it", phase: "asking", source: "agent", count: 2,
	meta: "keeper asks you · from #3820 fixer in prs", byline: "Reported by #3820 fixer (Claude Code) · joined by 1 other", session: "sess-keeper",
	question: "Should Push on an ADR be Brian's own, or may the lead press it?",
	said: { kind: "report", tried: "Brian pressed Push on my question.", happened: "Tend refused it.", expected: "His Push approves the held commit.", evidence: [] },
	facts: [{ k: "Action", v: "actions.fixers.choose {\"pr\":3820,\"option\":0}" }, { k: "Build", v: "0.0.1-alpha.89 · station prs 7621" }],
	spec: { problem: "p", cause: "c", change: "ch", tests: "t", size: "reload" }, outcome: { kind: "open" },
};
const speccing: DrawnCase = { ...ready, id: "R-15", title: "Tend ran git outside a repository", phase: "building", source: "log watcher", count: 3, session: "sess-15", question: null,
	said: { kind: "report", tried: "pushPrepared on #3820", happened: "git exited 128", expected: "a push from the clone", evidence: ["fatal: not a git repository"] }, spec: null }
const installing: DrawnCase = { ...ready, id: "R-13", title: "The fold reads as a heavy band", phase: "installing", source: "you", count: 1, session: "sess-13", question: null, said: { kind: "conversation" }, outcome: { kind: "landed", commit: "abc1234", size: "install" } };

const watching: DrawnWatcher = { on: true, session: "sess-luna", lastPassAt: "2026-10-09T11:58:00.000Z", filtered: 41, sent: 3, filed: 1,
	groups: [{ key: "local\ngit", machine: "local", kind: "git", message: "fatal: not a git repository", count: 3, detail: [], firstAt: "2026-10-09T11:00:00.000Z", lastAt: "2026-10-09T11:57:00.000Z", recurring: false, subjects: [], moreSubjects: 0 }] };

const failingPrs: DrawnStation = { key: "brian@dev-brian/prs", stationId: "prs", machine: "brian@dev-brian", title: "Pull requests", phase: "failing",
	failure: { kind: "stopped-after-failure", detail: "Stopped: its code failed again after a restart", stack: [] }, fix: null, fixer: null, meta: "brian@dev-brian · Stopped: its code failed again after a restart" };
const stuck: DrawnStation = { ...failingPrs, key: "F-2", stationId: "backlog", title: "Backlog", machine: "local", phase: "needs-you", fix: "F-2", fixer: "sess-fix-2", meta: "F-2 · local · The Linear token expired" };

const NO_CLONES: DrawnClones = { sweep: null, kept: [] };

const drawOf = (cases: DrawnCase[], watcher: DrawnWatcher = watching, stations: readonly DrawnStation[] = [], clones: DrawnClones = NO_CLONES): UpkeepDraw => ({
	stations,
	tiers: [
		{ phase: "asking" as const, label: "Needs your answer", cases: cases.filter((drawn) => drawn.phase === "asking") },
		{ phase: "installing" as const, label: "In the next install", cases: cases.filter((drawn) => drawn.phase === "installing") },
		{ phase: "building" as const, label: "Building", cases: cases.filter((drawn) => drawn.phase === "building") },
	].filter((tier) => tier.cases.length > 0),
	needs: cases.filter((drawn) => drawn.phase === "asking").length,
	keeper: { session: "sess-keeper", open: cases.length },
	agents: {
		uplifter: { id: "claude-code:claude-opus-5-5", label: "Claude Code · claude-opus-5-5" },
		watcher: { id: "pi:openai-codex/gpt-6-luna", label: "Pi · openai-codex/gpt-6-luna" },
		offered: [
			{ id: "claude-code:claude-opus-5-5", label: "Claude Code · claude-opus-5-5" },
			{ id: "pi:openai-codex/gpt-6.1-sol", label: "Pi · openai-codex/gpt-6.1-sol" },
			{ id: "pi:openai-codex/gpt-6-luna", label: "Pi · openai-codex/gpt-6-luna" },
		],
	},
	watcher,
	clones,
	unread: [],
});

const mount = (drawn: UpkeepDraw, answer: object = {}) => {
	const happened: Happened[] = [];
	const slot = document.createElement("span");
	slot.setAttribute("data-title-slot", "");
	document.body.appendChild(slot);
	const view = render(standKit(
		<TendViewProvider runtime={{ ...runtimeOf(drawn), titleActions: slot }}>
			<UpkeepView draw={drawn} sessions={[]} frame={null} dispatch={async (action, input) => { happened.push({ kind: "dispatched", action, input }); if (answer instanceof Error) throw answer; return answer; }} stage={stageOf(happened)} />
		</TendViewProvider>,
		{ tipDelay: 0 },
	));
	return { view, happened, slot };
};

const Conversation = ({ sessionId, head }: { readonly sessionId: string; readonly head?: ReactNode }) => <div data-conversation={sessionId}>{head}</div>;

const mountDesk = (drawn: UpkeepDraw, staged: string, sessions: Session[]) => {
	const happened: Happened[] = [];
	const view = render(standKit(
		<TendViewProvider runtime={runtimeOf(drawn, sessions)}>
			<Desk draw={drawn} sessions={[]} frame={null} dispatch={async (action, input) => { happened.push({ kind: "dispatched", action, input }); return {}; }} stage={stageOf(happened)} staged={`session:${staged}`} Conversation={Conversation} />
		</TendViewProvider>,
		{ tipDelay: 0 },
	));
	return { view, happened };
};

const pressIn = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll("button")].find((button) => button.textContent?.trim() === label) as HTMLButtonElement;
const dispatched = (happened: Happened[]) => happened.flatMap((event) => event.kind === "dispatched" ? [{ action: event.action, input: event.input }] : []);

describe("the Upkeep page", () => {
	test("a machine whose reports Upkeep could not read says since when, until they are read again", () => {
		const { view } = mount({ ...drawOf([ready]), unread: [{ machine: "brian@dev-brian", since: "2026-10-09T11:49:00.000Z" }] });
		expect(view.container.querySelector("[data-reports-unread=\"brian@dev-brian\"]")!.textContent).toContain("brian@dev-brian reports unread since 11:49 UTC");
		cleanup();
		expect(mount(drawOf([ready])).view.container.querySelector("[data-reports-unread]")).toBeNull();
	});
	test("the clones Upkeep freed stand under Clones with what the last sweep gave back, and each clone it kept says why", () => {
		const kept = { slot: "a1", label: "R-12 · build · Fix the fold", reason: "kept: local commits outside origin" };
		const { view } = mount(drawOf([ready], watching, [], { sweep: { at: "2026-10-09T11:55:00.000Z", freed: 124, bytes: 124 * 1.8 * 1024 ** 3 }, kept: [kept] }));
		const block = view.container.querySelector("[data-upkeep-clones]")!;
		expect(block.textContent).toContain("Freed 124 clones, 223.2 GB · 5m ago");
		expect(block.querySelector("[data-kept-clone=\"a1\"]")!.textContent).toBe("R-12 · build · Fix the fold · kept: local commits outside origin");
		cleanup();
		expect(mount(drawOf([ready])).view.container.querySelector("[data-upkeep-clones]")).toBeNull();
	});

	test("reports stand in tiers, what needs Brian first; each row names its source and count, a keeper's question, and opens who works it", () => {
		const { view, happened } = mount(drawOf([speccing, ready, installing]));
		expect([...view.container.querySelectorAll("[data-tier]")].map((tier) => tier.getAttribute("data-tier"))).toEqual(["asking", "installing", "building"]);
		const row = view.container.querySelector("[data-report=\"R-15\"]") as HTMLButtonElement;
		expect(row.textContent).toContain("Tend ran git outside a repository");
		expect(row.textContent).toContain("log watcher");
		expect(row.textContent).toContain("×3");
		fireEvent.click(row);
		expect(happened).toEqual([{ kind: "sessionOpened", id: "sess-15", how: "replace" }]);
		const asking = view.container.querySelector("[data-report=\"R-14\"]") as HTMLButtonElement;
		expect(asking.textContent).toContain("Should Push on an ADR be Brian's own");
		expect(pressIn(view.container, "Go ahead")).toBeUndefined();
		fireEvent.click(asking);
		expect(happened.at(-1)).toEqual({ kind: "sessionOpened", id: "sess-keeper", how: "replace" });
	});

	test("Report a problem opens the keeper on Brian's report, and Open the keeper opens it", async () => {
		const { slot, happened } = mount(drawOf([ready]), { report: "R-16", session: "sess-keeper" });
		fireEvent.click(pressIn(slot, "Report a problem"));
		await waitFor(() => expect(happened).toContainEqual({ kind: "sessionOpened", id: "sess-keeper", how: "replace" }));
		fireEvent.click(pressIn(slot, "Open the keeper"));
		await waitFor(() => expect(dispatched(happened)).toEqual([{ action: "report", input: {} }, { action: "keeper", input: {} }]));
	});

	test("the watcher strip says what it reads, and its switch turns it off", () => {
		const { view, happened } = mount(drawOf([ready]));
		const strip = view.getByRole("region", { name: "Log watcher" });
		expect(strip.textContent).toContain("reads both daemons' logs");
		expect(strip.textContent).toContain("Pi · openai-codex/gpt-6-luna");
		expect(strip.textContent).toContain("last pass 2m ago · 41 error lines kept · 3 sent to Luna · 1 filed");
		fireEvent.click(view.getByRole("switch", { name: "Log watcher on" }));
		expect(dispatched(happened)).toEqual([{ action: "watch", input: { on: false } }]);
		fireEvent.click(pressIn(strip, "What it saw"));
		expect(view.getByRole("list", { name: "What the watcher saw" }).textContent).toContain("fatal: not a git repository");
	});

	test("off, the strip says nothing is read", () => {
		const { view } = mount(drawOf([ready], { ...watching, on: false }));
		expect(view.getByRole("region", { name: "Log watcher" }).textContent).toContain("off: no logs are read, nothing is filed on its own");
	});

	test("a failing station offers Fix in Upkeep, which starts its fixer and opens it; a fix that needs Brian offers Let it go and opens its fixer", async () => {
		const { view, happened } = mount(drawOf([], watching, [failingPrs, stuck]), { fix: "F-3", session: "sess-fix-3", open: { session: "sess-fix-3" } });
		const section = view.getByRole("region", { name: "Stations" });
		const failing = section.querySelector("[data-station-fix=\"brian@dev-brian/prs\"]") as HTMLElement;
		expect(failing.textContent).toContain("Pull requests · Failing");
		expect(failing.textContent).toContain("brian@dev-brian · Stopped: its code failed again after a restart");
		expect(pressIn(failing, "Let it go")).toBeUndefined();
		fireEvent.click(pressIn(failing, "Fix in Upkeep"));
		await waitFor(() => expect(happened).toContainEqual({ kind: "sessionOpened", id: "sess-fix-3", how: "replace" }));
		expect(dispatched(happened)).toEqual([{ action: "fix", input: { stationId: "prs", machine: "brian@dev-brian" } }]);
		const needing = section.querySelector("[data-station-fix=\"F-2\"]") as HTMLElement;
		expect(needing.textContent).toContain("Backlog · Needs you");
		expect(pressIn(needing, "Fix in Upkeep")).toBeUndefined();
		fireEvent.click(pressIn(needing, "Let it go"));
		expect(dispatched(happened).at(-1)).toEqual({ action: "letGo", input: { fix: "F-2" } });
		fireEvent.click(needing.querySelector("button") as HTMLButtonElement);
		expect(happened.at(-1)).toEqual({ kind: "sessionOpened", id: "sess-fix-2", how: "replace" });
	});

	test("a Fix in Upkeep Upkeep refuses says why on the row, not in a tooltip", async () => {
		const { view } = mount(drawOf([], watching, [failingPrs]), new Error("Every uplifter model refused: no room"));
		const failing = view.getByRole("region", { name: "Stations" }).querySelector("[data-station-fix=\"brian@dev-brian/prs\"]") as HTMLElement;
		fireEvent.click(pressIn(failing, "Fix in Upkeep"));
		await waitFor(() => expect(failing.textContent).toContain("Every uplifter model refused: no room"));
	});

	test("with nothing failing there is no Stations section", () => {
		const { view } = mount(drawOf([ready]));
		expect(view.queryByRole("region", { name: "Stations" })).toBeNull();
	});

	test("the station's subtitle counts what needs Brian", () => {
		expect(present({ draw: drawOf([ready, installing, speccing]) } as never)).toEqual({ subtitle: "1 needs you · 3 open · keeper and builders start on Claude Code · claude-opus-5-5 · this Mac" });
	});
});

describe("a builder's desk", () => {
	test("the report stands at the top of the builder's conversation with what Tend attached and the spec it builds", () => {
		const drawn = drawOf([{ ...speccing, spec: ready.spec }]);
		const { view, happened } = mountDesk(drawn, "sess-15", [sessionOf("sess-15", "R-15 · build · Tend ran git")]);
		const head = view.container.querySelector("[data-conversation=\"sess-15\"] [data-report-head=\"R-15\"]") as HTMLElement;
		expect(head.textContent).toContain("R-15 · Building");
		expect(head.textContent).toContain("pushPrepared on #3820");
		expect(head.querySelector("[aria-label=\"Attached by Tend\"]")?.textContent).toContain("actions.fixers.choose");
		expect(head.querySelector("[data-spec]")?.textContent).toContain("Cause");
		expect(pressIn(head, "Not a Tend problem")).toBeUndefined();
		fireEvent.click(pressIn(head, "Upkeep"));
		expect(happened.at(-1)).toEqual({ kind: "closed" });
	});

	test("the keeper's desk is its conversation with no report on top", () => {
		const { view } = mountDesk(drawOf([ready]), "sess-keeper", [sessionOf("sess-keeper", "Upkeep keeper")]);
		expect(view.container.querySelector("[data-conversation=\"sess-keeper\"]")?.textContent).toBe("");
	});

	test("Not a Tend problem asks why before it closes, because the reporters are told", () => {
		const queued = { ...ready, phase: "queued" as const, session: "sess-14" };
		const { view, happened } = mountDesk({ ...drawOf([]), tiers: [{ phase: "queued", label: "Queued for a builder", cases: [queued] }] }, "sess-14", [sessionOf("sess-14", "R-14")]);
		fireEvent.click(pressIn(view.container, "Not a Tend problem"));
		const close = pressIn(view.container, "Close it");
		fireEvent.click(close);
		expect(dispatched(happened)).toEqual([]);
		fireEvent.change(view.getByRole("textbox", { name: "Why it is not a Tend problem" }), { target: { value: "An agent pressed it." } });
		fireEvent.click(pressIn(view.container, "Close it"));
		expect(dispatched(happened)).toEqual([{ action: "dismiss", input: { report: "R-14", reason: "An agent pressed it." } }]);
	});

	test("an app fix in the next install offers no press: Upkeep sees the install on its own", () => {
		const { view } = mountDesk(drawOf([installing]), "sess-13", [sessionOf("sess-13", "R-13")]);
		expect(view.container.textContent).toContain("R-13 · In the next install");
		expect(view.container.querySelector("button[data-press]")).toBeNull();
	});

	test("a fixer's desk carries the failure on top of its conversation, and Let it go while it needs Brian", () => {
		const { view, happened } = mountDesk(drawOf([], watching, [stuck]), "sess-fix-2", [sessionOf("sess-fix-2", "F-2 · fix · Backlog")]);
		const head = view.container.querySelector("[data-conversation=\"sess-fix-2\"] [data-fix-head=\"F-2\"]") as HTMLElement;
		expect(head.textContent).toContain("F-2 · Needs you");
		expect(head.textContent).toContain("Fix Backlog on local");
		expect(head.querySelector("[data-failure]")?.textContent).toContain("Stopped after its one restart");
		fireEvent.click(pressIn(head, "Let it go"));
		expect(dispatched(happened)).toEqual([{ action: "letGo", input: { fix: "F-2" } }]);
	});

	test("the watcher's desk is its conversation with no report on top, and a gone uplifter says so", () => {
		const { view } = mountDesk(drawOf([ready]), "sess-luna", [sessionOf("sess-luna", "Log watcher · Luna")]);
		expect(view.container.querySelector("[data-conversation=\"sess-luna\"]")?.textContent).toBe("");
		cleanup();
		const gone = mountDesk(drawOf([ready]), "sess-14", []);
		expect(gone.view.container.textContent).toContain("This agent is no longer on the board");
	});
});
