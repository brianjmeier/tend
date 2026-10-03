/**
 * The Retrospective's page, drawn from what the station draws: Run in the
 * title's actions; the Runs plate, one line per run, the newest open, a
 * finished run quiet and the run's row a door to its worker; the run's
 * word with a door to its worker; a reported run's Findings plate — one
 * line per finding, the worst first, the severity as a chip, the row a
 * press to the finding's desk — its proposed edits as cards with Copy and
 * Discard, and the Kept card listing the facts the worker wrote to shared
 * memory. The desk is the finding's conversation: its head — the finding
 * in full, its subject a link when the ledger gave one — over a composer
 * whose first words dispatch `discuss` and start the session; the wrapped
 * desk draws a standing discussion's conversation under the same head, and
 * a session key the worker's.
 */

import { openMenu, setScreenWidth } from "../../testing/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "../../../../../packages/renderer/test-support/render";
import type { ReactNode } from "react";

import { TendViewProvider, type RegionStage, type TendViewRuntime } from "tend/kit";
import { standKit } from "../../../../../packages/kit/test-support/render-on-clock";

import RetrospectiveView, { Desk as FindingDesk } from "./region";
import { Desk, present } from "./tend.view";
import type { DrawnRun, RetrospectiveDraw } from "./view";

afterEach(() => { cleanup(); setScreenWidth(1440); });

const NOW = "2026-09-15T10:00:00.000Z";

type Session = { id: string; displayName: string; alive: boolean; machine: string; terminal: string; mail: { revision: number; count: number }; card: { station: null; agent: null } };
const sessionOf = (id: string): Session => ({ id, displayName: id, alive: true, machine: "m", terminal: "t", mail: { revision: 0, count: 0 }, card: { station: null, agent: null } });

const runtimeOf = (draw: RetrospectiveDraw | null, sessions: Session[] = []): TendViewRuntime => ({
	station: { id: "retrospective", title: "Retrospective", updatedRevision: 0, draw, view: null, pendingVersion: null, sessions, frame: null } as unknown as TendViewRuntime["station"],
	titleId: "retrospective-title",
	now: Date.parse(NOW),
});

type Happened = { kind: "dispatched"; action: string; input: object } | { kind: "sessionOpened"; id: string; how: string } | { kind: "opened"; key: string; how: string | undefined } | { kind: "closed" };

const stageOf = (happened: Happened[]): RegionStage => ({
	key: null,
	open: (key, how) => { happened.push({ kind: "opened", key, how }); },
	close: () => { happened.push({ kind: "closed" }); },
	openSession: (id, how) => { happened.push({ kind: "sessionOpened", id, how }); },
});

const reported: DrawnRun = {
	id: "run-2026-09-08T10:00:00.000Z", at: "2026-09-08T10:00:00.000Z", session: "sess-1", state: "reported",
	findings: [
		{ id: "run-1:f0", question: 5, subject: "THE-4290", what: "The build folded the sidebar the ticket asked to keep", since: "Alan reopened the ticket with 'keep the fold'", severity: "low", discussion: null },
		{ id: "run-1:f1", question: 2, subject: "#5190", url: "https://github.com/acme/repo/pull/5190", what: "The bump broke the relay handshake", since: "Reverted in #5203 a day later", severity: "high", discussion: null },
		{ id: "run-1:f2", question: 1, subject: "#5172", url: "https://github.com/acme/repo/pull/5172", what: "The migration's down step was missed", since: "Dana's review on #5172 the next morning", severity: "medium", discussion: { id: "sess-d2", state: "working" } },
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

/** The shell's title slot, as StationPage lends it: the header's actions portal in. */
const slotOf = () => {
	const slot = document.createElement("span");
	slot.setAttribute("data-title-slot", "");
	document.body.appendChild(slot);
	return slot;
};

const mount = (drawn: RetrospectiveDraw | null) => {
	const happened: Happened[] = [];
	const slot = slotOf();
	/* Tips stand as the pointer rests: the delay is injected (kit tip.tsx),
	   and its default is proven once, in the kit's tip.test.tsx. */
	const view = render(standKit(
		<TendViewProvider runtime={{ ...runtimeOf(drawn), titleActions: slot }}>
			<RetrospectiveView draw={drawn} sessions={[]} frame={null} dispatch={async (action, input) => { happened.push({ kind: "dispatched", action, input }); return {}; }} stage={stageOf(happened)} />
		</TendViewProvider>,
		{ tipDelay: 0 },
	));
	return { view, happened, slot };
};

/** The shell's conversation, as the desk would place it: the session, with the head the desk lends it. */
const Conversation = ({ sessionId, head }: { readonly sessionId: string; readonly head?: ReactNode }) => <div data-conversation={sessionId}>{head}</div>;

/** The finding desk as the shell mounts it: the region's own from ./region, or the wrapped one from ./tend.view that also takes a session key. A dispatch answers `answer`, or refuses with it when it is an Error. */
const mountDesk = (drawn: RetrospectiveDraw, staged: string, { answer = {}, sessions = [], wrapped = false }: { answer?: object; sessions?: Session[]; wrapped?: boolean } = {}) => {
	const happened: Happened[] = [];
	const Mounted = wrapped ? Desk : FindingDesk;
	const dispatch = async (action: string, input: object) => {
		happened.push({ kind: "dispatched", action, input });
		if (answer instanceof Error) throw answer;
		return answer;
	};
	const view = render(
		<TendViewProvider runtime={runtimeOf(drawn, sessions)}>
			<Mounted draw={drawn} sessions={[]} frame={null} dispatch={dispatch} stage={stageOf(happened)} staged={staged} Conversation={Conversation} />
		</TendViewProvider>,
	);
	return { view, happened };
};
const composerOf = (view: ReturnType<typeof render>): HTMLTextAreaElement => view.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;
const say = (view: ReturnType<typeof render>, words: string) => {
	fireEvent.change(composerOf(view), { target: { value: words } });
	fireEvent.keyDown(composerOf(view), { key: "Enter" });
};

afterEach(() => { for (const slot of document.querySelectorAll("[data-title-slot]")) slot.remove(); });

const runLineOf = (view: ReturnType<typeof render>, id: string): HTMLElement => view.container.querySelector(`[data-run="${id}"]`) as HTMLElement;
const findingsOf = (view: ReturnType<typeof render>): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>("[data-finding]")];
const editsOf = (view: ReturnType<typeof render>): HTMLElement[] => [...view.container.querySelectorAll<HTMLElement>("[data-edit]")];
const pressIn = (root: ParentNode, label: string): HTMLButtonElement => [...root.querySelectorAll("button")].find((button) => button.textContent?.trim() === label) as HTMLButtonElement;
const dispatched = (happened: Happened[]) => happened.filter((event): event is Extract<Happened, { kind: "dispatched" }> => event.kind === "dispatched").map(({ action, input }) => ({ action, input }));
const chipsOf = (root: ParentNode): [string | null, string | null][] => [...root.querySelectorAll<HTMLElement>("[data-tone]")].map((chip) => [chip.getAttribute("data-tone"), chip.textContent]);

describe("the Retrospective page", () => {
	test("before the first run the page says so and offers Run; Run in the title's actions is the same press — both dispatch `run`", () => {
		const { view, happened, slot } = mount(drawOf([]));
		expect(view.container.querySelector("[data-empty-state]")?.textContent).toContain("No retrospective yet");
		fireEvent.click(pressIn(view.container.querySelector("[data-empty-state]")!, "Run"));
		fireEvent.click(pressIn(slot, "Run"));
		expect(dispatched(happened)).toEqual([{ action: "run", input: {} }, { action: "run", input: {} }]);
		expect(view.container.querySelectorAll("[data-plate]")).toHaveLength(0);
	});

	test("one line per run, the newest first and open: the day, then the dot and the word — a running run's dot is live, a reported one is the quiet ✓ Reported · findings, a gone one is silent and says its session is no longer on the daemon", () => {
		const { view } = mount(drawOf([running, gone, reported]));
		expect([...view.container.querySelectorAll("[data-run]")].map((line) => [line.getAttribute("data-run"), line.getAttribute("data-state"), line.querySelector("[data-state]")?.getAttribute("data-state"), line.querySelector("[data-findings]")?.textContent])).toEqual([
			[running.id, "working", "working", "Running"],
			[gone.id, "gone", "gone", "Gone · session no longer on the daemon"],
			[reported.id, "reported", "returned", "Reported · 3 findings"],
		]);
		expect(runLineOf(view, running.id).getAttribute("aria-pressed")).toBe("true");
		expect(runLineOf(view, running.id).querySelector("[data-state]")?.hasAttribute("data-silent")).toBe(false);
		expect(runLineOf(view, reported.id).querySelector("[data-state]")?.hasAttribute("data-silent")).toBe(true);
		expect(runLineOf(view, gone.id).querySelector("[data-state]")?.hasAttribute("data-silent")).toBe(true);
	});

	test("the run's row is a door: pressing it selects the run and opens its worker beside, as the header's Open does — a gone run's row only selects and its header has no Open", () => {
		const { view, happened } = mount(drawOf([running, gone, reported]));
		const word = view.container.querySelector("[data-run-word]") as HTMLElement;
		expect(word.getAttribute("data-state")).toBe("working");
		expect(word.textContent).toContain("Running");
		expect(word.textContent).toContain("The worker is reading the ledger and what happened since.");
		fireEvent.click(pressIn(word, "Open"));
		expect(happened).toEqual([{ kind: "sessionOpened", id: "sess-2", how: "beside" }]);
		expect(findingsOf(view)).toHaveLength(0);
		fireEvent.click(runLineOf(view, gone.id));
		expect(happened).toHaveLength(1);
		const goneWord = view.container.querySelector("[data-run-word]") as HTMLElement;
		expect(goneWord.getAttribute("data-state")).toBe("gone");
		expect(goneWord.textContent).toContain("Gone · session no longer on the daemon");
		expect(goneWord.textContent).toContain("The worker left without filing a report.");
		expect(pressIn(goneWord, "Open")).toBeUndefined();
		fireEvent.click(runLineOf(view, reported.id));
		expect(happened.at(-1)).toEqual({ kind: "sessionOpened", id: "sess-1", how: "beside" });
		const reportedWord = view.container.querySelector("[data-run-word]") as HTMLElement;
		expect(reportedWord.getAttribute("data-state")).toBe("reported");
		expect(reportedWord.textContent).toContain("Reported · 3 findings");
		expect(reportedWord.textContent).toContain("The worker filed its report.");
		fireEvent.click(pressIn(reportedWord, "Open"));
		expect(happened.at(-1)).toEqual({ kind: "sessionOpened", id: "sess-1", how: "beside" });
		expect(happened.filter((event) => event.kind === "sessionOpened")).toHaveLength(3);
	});

	test("a reported run's findings stand on their plate, the worst first: the severity a chip of its own tone and word — never a dot — then Q, the subject, what went wrong, what happened since; a finding with a discussion wears the discussion's dot and word; the Q chip names its question; the chip tracks are fixed so every row's subject starts on the same line", async () => {
		const { view } = mount(drawOf([reported]));
		expect(view.container.querySelector("[data-run-detail]")?.getAttribute("data-run-detail")).toBe(reported.id);
		const lines = findingsOf(view);
		expect(lines.every((line) => /\[grid-template-columns:\d+px_\d+px_/.test(line.className))).toBe(true);
		expect(lines.map((line) => [line.getAttribute("data-severity"), ...chipsOf(line)[0]!, line.querySelector("[data-subject]")?.textContent])).toEqual([
			["high", "red", "High", "#5190"],
			["medium", "amber", "Medium", "#5172"],
			["low", "neutral", "Low", "THE-4290"],
		]);
		expect(lines[0]!.querySelector("[data-state]")).toBeNull();
		expect(lines[2]!.querySelector("[data-state]")).toBeNull();
		expect(lines[1]!.getAttribute("data-discussion")).toBe("sess-d2");
		expect(lines[1]!.querySelector("[data-state]")?.getAttribute("data-state")).toBe("working");
		expect(lines[1]!.textContent).toContain("Discussing");
		expect(lines[0]!.textContent).toBe("HighQ2#5190The bump broke the relay handshakeReverted in #5203 a day later");
		const tipTexts = () => [...document.body.querySelectorAll('[role="tooltip"]')].map((tip) => tip.textContent);
		const hover = async (element: Element) => {
			await act(async () => {
				fireEvent.pointerEnter(element, { pointerType: "mouse" });
				fireEvent.mouseEnter(element);
				fireEvent.mouseMove(element);
			});
		};
		await hover(within(lines[0]!).getByText("Q2"));
		expect(tipTexts()).toContain("A PR we pushed or approved introduced a bug");
		await hover(lines[0]!.querySelector("[data-what]") as HTMLElement);
		expect(tipTexts()).toContain("The bump broke the relay handshake");
	});

	test("a finding's row is the press to its desk: a click opens the finding's key, ⌘-click opens it as a tab", () => {
		const { view, happened } = mount(drawOf([reported]));
		const [worst] = findingsOf(view);
		fireEvent.click(worst!.querySelector("[data-what]")!);
		expect(happened).toEqual([{ kind: "opened", key: "run-1:f1", how: undefined }]);
		fireEvent.click(worst!, { metaKey: true });
		expect(happened).toEqual([{ kind: "opened", key: "run-1:f1", how: undefined }, { kind: "opened", key: "run-1:f1", how: "tab" }]);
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

describe("the finding's desk", () => {
	test("the finding in full as the head: the question as the eyebrow, the severity chip, the subject a link to its source when the ledger gave one, what went wrong, what happened since, the run's day — and a subject without a url is plain text", () => {
		const { view } = mountDesk(drawOf([reported]), "run-1:f1");
		const desk = view.container.querySelector("[data-desk]") as HTMLElement;
		expect(desk.getAttribute("data-desk")).toBe("run-1:f1");
		expect(desk.getAttribute("data-severity")).toBe("high");
		expect(desk.textContent).toContain("Retrospective›Q2");
		expect(desk.querySelector("[data-finding-head]")?.getAttribute("data-finding-head")).toBe("run-1:f1");
		expect(desk.querySelector("[data-question]")?.textContent).toBe("Q2 · A PR we pushed or approved introduced a bug");
		expect(chipsOf(desk)).toEqual([["red", "High"]]);
		const link = desk.querySelector("a") as HTMLAnchorElement;
		expect(link.getAttribute("href")).toBe("https://github.com/acme/repo/pull/5190");
		expect(link.querySelector("[data-subject]")?.textContent).toBe("#5190");
		expect(desk.querySelector("[data-what]")?.textContent).toBe("The bump broke the relay handshake");
		expect(desk.querySelector("[data-since]")?.textContent).toBe("Reverted in #5203 a day later");
		expect(desk.querySelector("[data-run-day]")?.textContent).toBe("Retrospective of 2026-09-08");
		expect(desk.querySelector("[data-state]")).toBeNull();
		cleanup();
		const plain = mountDesk(drawOf([reported]), "run-1:f0");
		const plainDesk = plain.view.container.querySelector("[data-desk]") as HTMLElement;
		expect(plainDesk.querySelector("a")).toBeNull();
		expect(plainDesk.querySelector("[data-subject]")?.textContent).toBe("THE-4290");
		expect(chipsOf(plainDesk)).toEqual([["neutral", "Low"]]);
	});

	test("a finding with no discussion draws its head over a composer and spawns nothing: no Discuss press, no dispatch, no session opened", () => {
		const { view, happened } = mountDesk(drawOf([reported]), "run-1:f1");
		const desk = view.container.querySelector("[data-desk]") as HTMLElement;
		expect(desk.querySelector("[data-first-words]")?.getAttribute("data-first-words")).toBe("run-1:f1");
		expect(desk.querySelector("[data-composer]")).not.toBeNull();
		expect(composerOf(view).getAttribute("placeholder")).toBe("Say what you make of it — the first message starts the discussion");
		expect(pressIn(desk, "Discuss")).toBeUndefined();
		expect(desk.querySelector("[data-state]")).toBeNull();
		expect(happened).toEqual([]);
	});

	test("the first words dispatch `discuss` with the finding and the message — ⏎ sends, ⇧⏎ and empty words do not — and the field clears on the answer; a refusal is said under the composer and the words stay", async () => {
		const { view, happened } = mountDesk(drawOf([reported]), "run-1:f1", { answer: { session: "sess-d1", how: "created" } });
		fireEvent.keyDown(composerOf(view), { key: "Enter" });
		fireEvent.change(composerOf(view), { target: { value: "Open a ticket for the relay" } });
		fireEvent.keyDown(composerOf(view), { key: "Enter", shiftKey: true });
		expect(dispatched(happened)).toEqual([]);
		fireEvent.keyDown(composerOf(view), { key: "Enter" });
		expect(dispatched(happened)).toEqual([{ action: "discuss", input: { finding: "run-1:f1", message: "Open a ticket for the relay" } }]);
		expect(composerOf(view).disabled).toBe(true);
		await waitFor(() => expect(composerOf(view).value).toBe(""));
		expect(composerOf(view).disabled).toBe(false);
		expect(happened.filter((event) => event.kind === "sessionOpened")).toEqual([]);
		cleanup();
		const refused = mountDesk(drawOf([reported]), "run-1:f1", { answer: new Error("The clone is not ready.") });
		say(refused.view, "Is the revert enough?");
		await waitFor(() => expect(refused.view.container.querySelector("[role=alert]")?.textContent).toBe("The clone is not ready."));
		expect(composerOf(refused.view).value).toBe("Is the revert enough?");
	});

	test("a finding whose discussion stands on the board is that session's conversation under the finding's head on the wrapped desk — no composer of the desk's own; one whose discussion left the board draws the composer again and says so", () => {
		const { view, happened } = mountDesk(drawOf([reported]), "run-1:f2", { wrapped: true, sessions: [sessionOf("sess-d2")] });
		expect(view.container.querySelector("[data-worker-desk]")?.getAttribute("data-worker-desk")).toBe("sess-d2");
		const conversation = view.container.querySelector("[data-conversation]") as HTMLElement;
		expect(conversation.getAttribute("data-conversation")).toBe("sess-d2");
		expect(conversation.querySelector("[data-finding-head]")?.getAttribute("data-finding-head")).toBe("run-1:f2");
		expect(conversation.querySelector("[data-what]")?.textContent).toBe("The migration's down step was missed");
		expect(view.container.querySelector("[data-first-words]")).toBeNull();
		expect(view.container.querySelector("[data-desk]")).toBeNull();
		expect(happened).toEqual([]);
		cleanup();
		const gone: DrawnRun = { ...reported, findings: reported.findings.map((finding) => (finding.id === "run-1:f2" ? { ...finding, discussion: { id: "sess-d2", state: "gone" } } : finding)) };
		const left = mountDesk(drawOf([gone]), "run-1:f2", { wrapped: true, sessions: [] });
		expect(left.view.container.querySelector("[data-conversation]")).toBeNull();
		expect(left.view.container.querySelector("[data-first-words]")?.getAttribute("data-first-words")).toBe("run-1:f2");
		const desk = left.view.container.querySelector("[data-desk]") as HTMLElement;
		expect(desk.querySelector("[data-state]")?.getAttribute("data-state")).toBe("gone");
		expect(desk.textContent).toContain("Discussion gone");
	});

	test("a key no run drew says so, with a way back to the board; the menu's Close closes the desk", () => {
		const { view, happened } = mountDesk(drawOf([reported]), "run-9:f9");
		expect(view.container.querySelector("[data-empty-state]")?.textContent).toContain("Finding run-9:f9 is not on the board");
		fireEvent.click(pressIn(view.container, "Back to the board"));
		expect(happened).toEqual([{ kind: "closed" }]);
		cleanup();
		const found = mountDesk(drawOf([reported]), "run-1:f1");
		openMenu(found.view.container.querySelector('[aria-label="More"]')!);
		fireEvent.click(found.view.getByRole("menuitem", { name: "Close" }));
		expect(found.happened).toEqual([{ kind: "closed" }]);
	});

	test("the wrapped desk takes a session key too: a worker on the board draws its conversation, one no longer on the board says so", () => {
		const { view } = mountDesk(drawOf([reported]), "session:sess-2", { wrapped: true, sessions: [sessionOf("sess-2")] });
		expect(view.container.querySelector("[data-worker-desk]")?.getAttribute("data-worker-desk")).toBe("sess-2");
		expect(view.container.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe("sess-2");
		cleanup();
		const left = mountDesk(drawOf([reported]), "session:sess-3", { wrapped: true, sessions: [sessionOf("sess-2")] });
		expect(left.view.container.querySelector("[data-empty-state]")?.textContent).toContain("This worker is no longer on the board");
		fireEvent.click(pressIn(left.view.container, "Back to the board"));
		expect(left.happened).toEqual([{ kind: "closed" }]);
		cleanup();
		const finding = mountDesk(drawOf([reported]), "run-1:f1", { wrapped: true });
		expect(finding.view.container.querySelector("[data-desk]")?.getAttribute("data-desk")).toBe("run-1:f1");
	});
});

describe("a run a station asked on its friction (DAY-06)", () => {
	const friction: DrawnRun = {
		id: "friction-rq-1", at: NOW, session: "sess-f", state: "reported",
		findings: [{ id: "friction-rq-1:f0", question: 8, subject: "Night · start", what: "Starts were refused for a missing repository", since: "fr-1: Workers refused twice", severity: "medium", discussion: null }],
		edits: [], facts: [],
		friction: { station: "day", title: "Day", why: "Night refused two starts this week", records: 2, improvements: [{ askId: "ask:7", stationId: "day", subject: "Ask for a repository before Night starts", why: "Answers finding 1; Day's tests pass" }] },
	};

	test("its row wears the station by its title; the page shows why it was asked, its findings, and each improvement as a card that lands only on the Allow in Day's Needs you — no criteria edit, no Discard", () => {
		const { view } = mount(drawOf([friction, reported]));
		expect(runLineOf(view, friction.id).textContent).toContain("Friction · Day");
		const asked = view.container.querySelector("[data-friction='day']")!;
		expect(asked.textContent).toContain("Friction · Day · 2 records");
		expect(asked.textContent).toContain("Night refused two starts this week");
		expect(findingsOf(view).map((row) => row.getAttribute("data-finding"))).toEqual(["friction-rq-1:f0"]);
		const card = view.container.querySelector("[data-improvement='ask:7']")!;
		expect(card.textContent).toContain("Proposed improvement · Day");
		expect(card.textContent).toContain("Ask for a repository before Night starts");
		expect(card.textContent).toContain("Lands only on your Allow, in Day's Needs you under Day.");
		expect(view.container.querySelector("[data-edit]")).toBeNull();
		expect(view.container.querySelector("[data-no-edits]")).toBeNull();
	});
});
