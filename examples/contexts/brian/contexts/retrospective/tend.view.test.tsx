/**
 * The Retrospective's page, drawn from what the context draws: Run in the
 * title's actions; the Runs plate, one line per run, the newest open; a
 * running run's word with a door to its worker; a reported run's Findings
 * plate — one line per finding, the worst first, the severity as the dot —
 * its proposed edits as cards with Copy and Discard, and the Kept card
 * listing the facts the worker wrote to shared memory.
 */

import { setScreenWidth } from "./lib/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";

import { TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit";

import RetrospectiveView from "./region";
import { present } from "./tend.view";
import type { DrawnRun, RetrospectiveDraw } from "./view";

afterEach(() => { cleanup(); setScreenWidth(1440); });

const NOW = "2026-09-15T10:00:00.000Z";

const runtimeOf = (draw: RetrospectiveDraw | null): TendViewRuntime => ({
	context: { id: "retrospective", title: "Retrospective", updatedRevision: 0, draw, view: null, pendingVersion: null, sessions: [], frame: null } as unknown as TendViewRuntime["context"],
	titleId: "retrospective-title",
	now: Date.parse(NOW),
});

type Happened = { kind: "dispatched"; action: string; input: object } | { kind: "sessionOpened"; id: string; how: string };

const stageOf = (happened: Happened[]): RegionStage => ({
	key: null,
	open: () => {},
	close: () => {},
	openSession: (id, how) => { happened.push({ kind: "sessionOpened", id, how }); },
});

const reported: DrawnRun = {
	id: "run-2026-09-08T10:00:00.000Z", at: "2026-09-08T10:00:00.000Z", session: "sess-1", state: "reported",
	findings: [
		{ id: "run-1:f0", question: 5, subject: "THE-4290", what: "The build folded the sidebar the ticket asked to keep", since: "Alan reopened the ticket with 'keep the fold'", severity: "low" },
		{ id: "run-1:f1", question: 2, subject: "#5190", what: "The bump broke the relay handshake", since: "Reverted in #5203 a day later", severity: "high" },
		{ id: "run-1:f2", question: 1, subject: "#5172", what: "The migration's down step was missed", since: "Dana's review on #5172 the next morning", severity: "medium" },
	],
	edits: [
		{ id: "run-1:e0", index: 0, isDiscarded: false, criterion: "The evidence is thin.", current: "- The evidence is thin. Tests do not cover what you changed, CI has not spoken, or you could not verify it.", proposed: "- The evidence is thin. Tests do not cover what you changed, CI has not spoken on main, or you could not verify it.", cases: ["#5190", "#5201"] },
		{ id: "run-1:e1", index: 1, isDiscarded: true, criterion: "It is the first time.", current: "- It is the first time. You have not seen this kind of change land on this repo or ticket before.", proposed: "- It is the first time. You have not seen this kind of change land on this repo, this ticket or this file before.", cases: ["THE-4290"] },
	],
	facts: [{ tags: ["acme/repo", "relay"], sentence: "The relay's handshake test is skipped on CI; a green run says nothing about it." }],
};
const running: DrawnRun = { id: "run-2026-09-15T10:00:00.000Z", at: NOW, session: "sess-2", state: "working", findings: [], edits: [], facts: [] };
const gone: DrawnRun = { ...running, id: "run-2026-09-14T10:00:00.000Z", at: "2026-09-14T10:00:00.000Z", session: "sess-3", state: "gone" };

const window = { from: "2026-09-08T10:00:00.000Z", to: "2026-09-14T10:00:00.000Z" };
const drawOf = (runs: DrawnRun[]): RetrospectiveDraw => ({ runs, window });

/** The shell's title slot, as ContextPage lends it: the header's actions portal in. */
const slotOf = () => {
	const slot = document.createElement("span");
	slot.setAttribute("data-title-slot", "");
	document.body.appendChild(slot);
	return slot;
};

const mount = (drawn: RetrospectiveDraw | null) => {
	const happened: Happened[] = [];
	const slot = slotOf();
	const view = render(
		<TendViewProvider runtime={{ ...runtimeOf(drawn), titleActions: slot }}>
			<RetrospectiveView draw={drawn} sessions={[]} frame={null} dispatch={async (action, input) => { happened.push({ kind: "dispatched", action, input }); return {}; }} stage={stageOf(happened)} />
		</TendViewProvider>,
	);
	return { view, happened, slot };
};

afterEach(() => { for (const slot of document.querySelectorAll("[data-title-slot]")) slot.remove(); });

const runLineOf = (view: ReturnType<typeof render>, id: string): HTMLElement => view.container.querySelector(`[data-run="${id}"]`) as HTMLElement;
const findingsOf = (view: ReturnType<typeof render>): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>("[data-finding]")];
const editsOf = (view: ReturnType<typeof render>): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>("[data-edit]")];
const pressIn = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll("button")].find((button) => button.textContent?.trim() === label) as HTMLButtonElement;
const dispatched = (happened: Happened[]) => happened.filter((event): event is Extract<Happened, { kind: "dispatched" }> => event.kind === "dispatched").map(({ action, input }) => ({ action, input }));

describe("the Retrospective page", () => {
	test("before the first run the page says so and offers Run; Run in the title's actions is the same press — both dispatch `run`", () => {
		const { view, happened, slot } = mount(drawOf([]));
		expect(view.container.querySelector("[data-empty-state]")?.textContent).toContain("No retrospective yet");
		fireEvent.click(pressIn(view.container.querySelector("[data-empty-state]")!, "Run"));
		fireEvent.click(pressIn(slot, "Run"));
		expect(dispatched(happened)).toEqual([{ action: "run", input: {} }, { action: "run", input: {} }]);
		expect(view.container.querySelectorAll("[data-plate]")).toHaveLength(0);
	});

	test("one line per run, the newest first and open: the state's dot, the day, what it found; a running run says the worker is on it, with a door to the worker; a gone one says it left without a word", () => {
		const { view, happened } = mount(drawOf([running, gone, reported]));
		expect([...view.container.querySelectorAll("[data-run]")].map((line) => [line.getAttribute("data-run"), line.getAttribute("data-state"), line.querySelector("[data-findings]")?.textContent])).toEqual([
			[running.id, "working", "running"],
			[gone.id, "gone", "gone"],
			[reported.id, "reported", "3 findings"],
		]);
		expect(runLineOf(view, running.id).getAttribute("aria-pressed")).toBe("true");
		expect(runLineOf(view, running.id).querySelector("[data-state]")?.getAttribute("data-state")).toBe("working");
		const word = view.container.querySelector("[data-run-word]") as HTMLElement;
		expect(word.getAttribute("data-state")).toBe("working");
		expect(word.textContent).toContain("Running");
		expect(word.textContent).toContain("The worker is reading the ledger and what happened since.");
		fireEvent.click(pressIn(word, "Open"));
		expect(happened).toEqual([{ kind: "sessionOpened", id: "sess-2", how: "beside" }]);
		expect(findingsOf(view)).toHaveLength(0);
		fireEvent.click(runLineOf(view, gone.id));
		expect(view.container.querySelector("[data-run-word]")?.textContent).toContain("The worker left without filing a report.");
	});

	test("a reported run's findings stand on their plate, the worst first: the severity as the dot — red and amber haloed, low at rest with no halo, its Q chip and subject carrying the line — then Q, the subject, what went wrong, what happened since; the Q chip names its question", () => {
		const { view } = mount(drawOf([reported]));
		expect(view.container.querySelector("[data-run-detail]")?.getAttribute("data-run-detail")).toBe(reported.id);
		const lines = findingsOf(view);
		expect(lines.map((line) => [line.getAttribute("data-severity"), line.querySelector("[data-state]")?.getAttribute("data-state"), line.querySelector("[data-subject]")?.textContent])).toEqual([
			["high", "broken", "#5190"],
			["medium", "needs", "#5172"],
			["low", "resting", "THE-4290"],
		]);
		expect(lines[0]!.querySelector("[data-state]")?.className).toContain("shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-red)_22%,transparent)]");
		expect(lines[1]!.querySelector("[data-state]")?.className).toContain("var(--color-amber)_22%");
		expect(lines[2]!.querySelector("[data-state]")?.className).not.toContain("shadow-");
		expect(lines[0]!.textContent).toBe("Q2#5190The bump broke the relay handshakeReverted in #5203 a day later");
		expect(lines[0]!.querySelector("[title]")?.getAttribute("title")).toBe("A PR we pushed or approved introduced a bug");
		expect(lines[0]!.querySelector("[data-what]")?.getAttribute("title")).toBe("The bump broke the relay handshake");
	});

	test("one card per proposed edit that stands: the criterion, the line as it stands, the new line, the cases — Copy takes the proposal as the file a person posts and says Copied, Discard dispatches `discard` with the run and the edit; a discarded edit is counted, not drawn", async () => {
		const written: string[] = [];
		Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => { written.push(text); } }, configurable: true });
		const { view, happened } = mount(drawOf([reported]));
		const cards = editsOf(view);
		expect(cards.map((card) => card.getAttribute("data-edit"))).toEqual(["run-1:e0"]);
		const card = cards[0]!;
		expect(card.textContent).toContain("Proposed edit");
		expect(card.textContent).toContain("The evidence is thin.");
		expect(card.querySelector("[data-current]")?.textContent).toBe("- The evidence is thin. Tests do not cover what you changed, CI has not spoken, or you could not verify it.");
		expect(card.querySelector("[data-proposed]")?.textContent).toBe("- The evidence is thin. Tests do not cover what you changed, CI has not spoken on main, or you could not verify it.");
		expect(card.querySelector("[data-cases]")?.textContent).toBe("#5190#5201");
		fireEvent.click(pressIn(card, "Copy"));
		expect(written).toEqual([[
			"# Criteria proposal · 2026-09-08",
			"",
			"## The evidence is thin.",
			"",
			"Current:",
			"",
			"> - The evidence is thin. Tests do not cover what you changed, CI has not spoken, or you could not verify it.",
			"",
			"Proposed:",
			"",
			"> - The evidence is thin. Tests do not cover what you changed, CI has not spoken on main, or you could not verify it.",
			"",
			"Cases:",
			"",
			"- #5190",
			"- #5201",
			"",
		].join("\n")]);
		expect(pressIn(card, "Copied")).toBeDefined();
		fireEvent.click(pressIn(card, "Discard"));
		expect(dispatched(happened)).toEqual([{ action: "discard", input: { run: reported.id, edit: 0 } }]);
		expect(view.container.textContent).toContain("1 discarded");
	});

	test("the Kept card lists the facts the worker wrote to shared memory with their tags — or says nothing was missing; a run that proposed no edit says the criteria held", () => {
		const { view } = mount(drawOf([reported]));
		const kept = view.container.querySelector("[data-kept]") as HTMLElement;
		expect(kept.textContent).toContain("Kept · 1");
		expect(kept.querySelector("[data-fact]")?.textContent).toBe("The relay's handshake test is skipped on CI; a green run says nothing about it.acme/reporelay");
		cleanup();
		const bare = mount(drawOf([{ ...reported, edits: [], facts: [] }]));
		expect(bare.view.container.querySelector("[data-kept]")?.textContent).toContain("Nothing was missing.");
		expect(bare.view.container.querySelector("[data-no-edits]")?.textContent).toBe("No edit proposed: the criteria held.");
		expect(editsOf(bare.view)).toHaveLength(0);
	});

	test("the shell's subtitle counts the runs and says what the latest one is at", () => {
		expect(present({ draw: null } as never)).toEqual({});
		expect(present({ draw: drawOf([]) } as never)).toEqual({ subtitle: "No run yet" });
		expect(present({ draw: drawOf([running, reported]) } as never)).toEqual({ subtitle: "2 runs · last 2026-09-15 · running" });
		expect(present({ draw: drawOf([reported]) } as never)).toEqual({ subtitle: "1 run · last 2026-09-08 · 3 findings" });
	});
});
