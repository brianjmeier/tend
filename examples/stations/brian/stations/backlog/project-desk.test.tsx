import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "../../../../../packages/renderer/test-support/render";
import { TendViewProvider, TimersContext, type KitTimers, type TendViewRuntime } from "tend/kit";

import { setScreenWidth } from "../../testing/test-dom";
import { Desk } from "./region";
import type { DeskRead, ThreadPage, TicketsRead } from "./project-desk-model";
import { drawOf } from "./testing/board";
import { NOW } from "./testing/world";

afterEach(() => { cleanup(); setScreenWidth(1440); });

const PROJECT_REF = { kind: "project", id: "p1", target: { station: "backlog", desk: "project:p1" } };
const onTicket = (ticket: string) => [{ kind: "ticket", id: ticket, target: { station: "backlog", desk: ticket } }, PROJECT_REF];
const message = (id: string, minutes: number, body: string) => ({ id, revision: minutes, at: new Date(Date.parse(NOW) - (60 - minutes) * 60_000).toISOString(), from: { id: "w-build", callsign: "brave-heron" }, to: { id: "p-review", callsign: "quiet-otter" }, delivery: "steer" as const, body });

const READ: DeskRead = {
	kind: "known",
	project: { id: "p1", name: "Deadlines" },
	tickets: { kind: "read", tickets: [
		{ id: "THE-1", title: "Read this ticket", url: null, priority: "medium", status: "prioritized", state: "Prioritized", cycle: null, sortOrder: 20 },
		{ id: "THE-3", title: "Deadline digest", url: "https://linear.app/the/issue/THE-3", priority: "high", status: "inProgress", state: "In Progress", cycle: 42, sortOrder: 10 },
	] },
	peers: [
		{ id: "w-build", callsign: "brave-heron", displayName: "Deadline digest", refs: onTicket("THE-3"), station: { id: "workers", name: "Workers" }, archived: false, glance: { status: "running", pendingRequests: 0, asks: { waiting: 0, open: 0 } } },
		{ id: "p-review", callsign: "quiet-otter", displayName: "Review #212", refs: [...onTicket("THE-3"), { kind: "pr", id: "#212" }], station: { id: "prs", name: "Pull Requests" }, archived: false, glance: { status: "waiting", pendingRequests: 0, asks: { waiting: 0, open: 0 } } },
	],
	prs: { kind: "published", published: { station: "prs-brian", readAt: new Date(Date.parse(NOW) - 2 * 60 * 60_000).toISOString(), prs: [
		{ number: 212, title: "Ship the deadline digest", url: "https://github.com/acme/repo/pull/212", ticket: "THE-3", project: "p1", state: "needs", word: "Needs you" },
		{ number: 218, title: "Draft the digest template", url: "https://github.com/acme/repo/pull/218", ticket: "THE-3", project: "p1", state: "resting", word: "Your drafts" },
		{ number: 230, title: "Drop the polling fallback", url: "https://github.com/acme/repo/pull/230", ticket: "THE-9", project: "p1", state: "needs", word: "Needs you" },
	] } },
	thread: { messages: [message("m2", 30, "The payload moved to ISO dates.\nParse them as such.")], older: "c1" },
};

const OLDER: ThreadPage = { messages: [message("m1", 10, "Which payload shape stands?")], older: null };

const QUIET: KitTimers = { now: () => Date.parse(NOW), setTimeout: () => null, clearTimeout: () => {} };

const armedTimers = () => {
	const armed = new Map<number, () => void>();
	let serial = 0;
	const timers: KitTimers = {
		now: () => Date.parse(NOW),
		setTimeout: (run, ms) => {
			serial += 1;
			armed.set(serial, run);
			expect(ms).toBe(30_000);
			return serial;
		},
		clearTimeout: (handle) => { armed.delete(handle as number); },
	};
	const fire = () => { const runs = [...armed.values()]; armed.clear(); runs.forEach((run) => run()); };
	return { timers, armed, fire };
};

const LEAD_REFS = [PROJECT_REF, { kind: "project-lead", id: "p1", target: { station: "backlog", desk: "project:p1" } }];
const leadSession = (alive: boolean, status: "idle" | "running" | "exited") => ({
	id: "lead-p1", callsign: "still-heron", identityRevision: 0, displayName: "Lead · Deadlines", refs: LEAD_REFS, alive, machine: "m", terminal: "zellij",
	mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, conversation: { program: "pi", status, revision: 1, epoch: 1, pendingRequests: 0 },
});

const CLOSED: TicketsRead = { kind: "read", tickets: [
	{ id: "THE-8", title: "Drop the old digest", url: "https://linear.app/the/issue/THE-8", priority: "low", status: "done", state: "Canceled", cycle: null, sortOrder: 30 },
	{ id: "THE-7", title: "Emit Deadline events", url: "https://linear.app/the/issue/THE-7", priority: "high", status: "done", state: "Done", cycle: 41, sortOrder: -5 },
] };

const ANSWERS: Readonly<Record<string, object>> = { projectThread: OLDER, projectLead: { sessionId: "lead-new" }, projectClosed: CLOSED };

type Hands = "shell" | "harness";

const mount = (timers: KitTimers = QUIET, answer: (action: string) => object = (action) => ANSWERS[action] ?? READ, standing: readonly object[] = [], hands: Hands = "shell") => {
	const asked: [string, object][] = [];
	const desks: [object, string | undefined][] = [];
	const opened: string[] = [];
	const sessions: [string, object | undefined][] = [];
	const dispatch = async (action: string, input: object) => {
		asked.push([action, input]);
		return answer(action);
	};
	const draw = drawOf({ now: NOW, tickets: [{ id: "THE-1", title: "Read this ticket", status: "backlog" }] });
	const runtime: TendViewRuntime = {
		station: { id: "backlog", title: "Backlog", updatedRevision: 0, draw, view: null, sessions: standing, frame: null } as unknown as TendViewRuntime["station"],
		titleId: "backlog-title", now: Date.parse(NOW),
	};
	const shell = hands === "shell" ? { openDesk: (target: object, how?: string) => { desks.push([target, how]); } } : {};
	const stage = { key: "project:p1", open: (key: string) => { opened.push(key); }, close: () => {}, openSession: (id: string, _how: string, options?: object) => { sessions.push([id, options]); }, ...shell };
	const view = render(
		<TimersContext.Provider value={timers}>
			<TendViewProvider runtime={runtime}>
				<Desk draw={draw} sessions={[]} frame={null} dispatch={dispatch} stage={stage} staged="project:p1" Conversation={({ sessionId }) => <div data-conversation={sessionId} />} />
			</TendViewProvider>
		</TimersContext.Provider>,
	);
	return { view, asked, opened, sessions, desks };
};

const settled = () => act(async () => { await Promise.resolve(); });

test("the project chip's desk shows the project's tickets in Linear's order with their facts, the work on each in its state, and a ticket the page lists opens its desk", async () => {
	const { view, asked, opened, sessions } = mount();
	await settled();
	expect(asked).toEqual([["projectDesk", { project: "p1", tickets: "cached" }]]);
	const tickets = [...view.container.querySelectorAll("[data-ticket]")].map((row) => row.getAttribute("data-ticket"));
	expect(tickets).toEqual(["THE-3", "THE-1"]);
	const digest = view.container.querySelector("[data-ticket='THE-3']") as HTMLElement;
	expect(digest.querySelector("[data-ticket-facts]")?.textContent).toBe("In progress · High · Cycle 42");
	expect([...digest.querySelectorAll("[data-work]")].map((row) => [row.getAttribute("data-work"), row.querySelector("[data-standing]")?.textContent])).toEqual([["w-build", "working"], ["p-review", "needs you"]]);
	expect(within(digest).getAllByText("Deadline digest")).toHaveLength(1);
	fireEvent.click(within(digest.querySelector("[data-work='w-build']") as HTMLElement).getByText("brave-heron"));
	fireEvent.click(within(digest).getByText("Review #212"));
	expect(sessions.map(([id]) => id)).toEqual(["w-build", "p-review"]);
	fireEvent.click(within(view.container.querySelector("[data-ticket='THE-1']") as HTMLElement).getByText("Read this ticket"));
	expect(opened).toEqual(["THE-1"]);
});

test("the desk reads again every half minute as Backlog holds the tickets, and Read again asks for them from Linear now", async () => {
	const { view, asked } = mount();
	await settled();
	fireEvent.click(within(view.container).getByRole("button", { name: "Read again" }));
	await settled();
	expect(asked).toEqual([["projectDesk", { project: "p1", tickets: "cached" }], ["projectDesk", { project: "p1", tickets: "fresh" }]]);
});

test("a lead standing on another station is the desk's lead, found among the project's sessions: its conversation stands in place, and no composer offers to open another", async () => {
	const moved: DeskRead = READ.kind === "known" ? { ...READ, peers: [...READ.peers, { id: "lead-p1", callsign: "still-heron", displayName: "Lead · Deadlines", refs: LEAD_REFS, station: { id: "workers", name: "Workers" }, archived: false, glance: { status: "idle", pendingRequests: 0, asks: { waiting: 0, open: 0 } } }] } : READ;
	const { view } = mount(QUIET, (action) => (action === "projectThread" ? OLDER : moved));
	await settled();
	const slot = view.container.querySelector("[data-project-lead]") as HTMLElement;
	expect(slot.getAttribute("data-project-lead")).toBe("standing");
	expect(slot.querySelector("[data-standing]")?.textContent).toBe("settled");
	expect(within(slot).getByText("still-heron")).toBeTruthy();
	expect(slot.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe("lead-p1");
	expect(slot.querySelector("textarea")).toBeNull();
});

test("a pull request no session works stands under its ticket with its state and opens its desk on the PRs station that published it; one on a ticket the desk does not list stands with the other tickets; one its lane works shows once, as the lane; the facts say when PRs read GitHub", async () => {
	const { view, desks } = mount();
	await settled();
	const digest = view.container.querySelector("[data-ticket='THE-3']") as HTMLElement;
	expect([...digest.querySelectorAll("[data-pr]")].map((row) => [row.getAttribute("data-pr"), row.querySelector("[data-standing]")?.textContent])).toEqual([["218", "Your drafts"]]);
	fireEvent.click(within(digest.querySelector("[data-pr='218']") as HTMLElement).getByRole("button", { name: "Open #218" }));
	expect(desks).toEqual([[{ station: "prs-brian", desk: "218" }, "beside"]]);
	expect(digest.querySelector("[data-pr='218'] a")).toBeNull();
	expect(view.container.querySelector("[data-pr='212']")).toBeNull();
	const elsewhere = view.container.querySelector("[data-project-elsewhere]") as HTMLElement;
	expect([...elsewhere.querySelectorAll("[data-pr]")].map((row) => row.textContent)).toEqual([expect.stringContaining("THE-9#230Drop the polling fallback")]);
	expect(view.container.querySelector("[data-facts]")?.textContent).toContain("Pull requests read2h ago");
});

test("where the shell cannot open another station's desk, a pull request opens on GitHub", async () => {
	const { view } = mount(QUIET, (action) => ANSWERS[action] ?? READ, [], "harness");
	await settled();
	const link = view.container.querySelector("[data-pr='218'] a") as HTMLAnchorElement;
	expect(link.getAttribute("href")).toBe("https://github.com/acme/repo/pull/218");
});

test("a desk showing no pull request says nothing of when PRs read GitHub", async () => {
	const bare: DeskRead = READ.kind === "known" ? { ...READ, prs: { kind: "unpublished" } } : READ;
	const { view } = mount(QUIET, (action) => (action === "projectDesk" ? bare : ANSWERS[action] ?? READ));
	await settled();
	expect(view.container.querySelector("[data-pr]")).toBeNull();
	expect(view.container.querySelector("[data-facts]")?.textContent).not.toContain("Pull requests read");
});

test("with no lead standing, the desk offers Brian's words to the project's lead; sending them asks Backlog for it and its conversation opens in place, and no press starts, wakes or proposes work", async () => {
	const { view, asked } = mount();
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
	expect(asked.filter(([action]) => action === "projectLead")).toEqual([["projectLead", { project: "p1", words: "Is anything blocked by the review on THE-3?" }]]);
	expect(view.container.querySelector("[data-project-lead] [data-conversation]")?.getAttribute("data-conversation")).toBe("lead-new");
});

test("Enter sends Brian's words to the lead, and an Enter that ends an IME composition does not", async () => {
	const { view, asked } = mount();
	await settled();
	const field = within(view.container.querySelector("[data-project-lead]") as HTMLElement).getByPlaceholderText("Ask the lead about Deadlines");
	fireEvent.input(field, { target: { value: "締め切りは？" } });
	fireEvent.keyDown(field, { key: "Enter", isComposing: true });
	await settled();
	expect(asked.filter(([action]) => action === "projectLead")).toEqual([]);
	fireEvent.keyDown(field, { key: "Enter" });
	await settled();
	expect(asked.filter(([action]) => action === "projectLead")).toEqual([["projectLead", { project: "p1", words: "締め切りは？" }]]);
});

const LEAD_AMONG_PEERS: DeskRead = READ.kind === "known" ? { ...READ, peers: [...READ.peers, { id: "lead-p1", callsign: "still-heron", displayName: "Lead · Deadlines", refs: LEAD_REFS, station: { id: "backlog", name: "Backlog" }, archived: false, glance: { status: "exited", pendingRequests: 0, asks: { waiting: 0, open: 0 } } }] } : READ;

test("the lead standing on Backlog's board is named by its callsign and state, its conversation in place on the desk, and stands in no work row though the desk lists it among the project's sessions", async () => {
	const { view, asked } = mount(QUIET, (action) => (action === "projectThread" ? OLDER : LEAD_AMONG_PEERS), [leadSession(false, "exited")]);
	await settled();
	const slot = view.container.querySelector("[data-project-lead]") as HTMLElement;
	expect(slot.getAttribute("data-project-lead")).toBe("standing");
	expect(slot.querySelector("[data-standing]")?.textContent).toBe("resting");
	expect(within(slot).getByText("still-heron")).toBeTruthy();
	expect(slot.querySelector("[data-conversation]")?.getAttribute("data-conversation")).toBe("lead-p1");
	expect(slot.querySelector("textarea")).toBeNull();
	expect(view.container.querySelector("[data-work='lead-p1']")).toBeNull();
	expect([...view.container.querySelectorAll("[data-work]")].map((row) => row.getAttribute("data-work"))).toEqual(["w-build", "p-review"]);
	expect(asked.map(([action]) => action)).toEqual(["projectDesk"]);
});

test("the lead on Backlog's board with a question pending reads as needing you, as Workers reads it", async () => {
	const asking = { ...leadSession(true, "running"), conversation: { ...leadSession(true, "running").conversation, pendingRequests: 1 } };
	const { view } = mount(QUIET, (action) => (action === "projectThread" ? OLDER : LEAD_AMONG_PEERS), [asking]);
	await settled();
	expect(view.container.querySelector("[data-project-lead] [data-standing]")?.textContent).toBe("needs you");
});

test("the thread shows each message oldest first, from the sender's chip to the recipient's with its first line, and reads the older page on asking", async () => {
	const { view, asked, sessions } = mount();
	await settled();
	const thread = view.container.querySelector("[data-project-thread]") as HTMLElement;
	expect([...thread.querySelectorAll("[data-message]")].map((row) => row.getAttribute("data-message"))).toEqual(["m2"]);
	const row = thread.querySelector("[data-message='m2']") as HTMLElement;
	expect([...row.querySelectorAll("[data-session-chip]")].map((chip) => [chip.getAttribute("data-session-chip"), chip.textContent])).toEqual([["w-build", "brave-heron"], ["p-review", "quiet-otter"]]);
	expect(thread.querySelector("[data-folded-gist]")?.textContent).toBe("The payload moved to ISO dates.");
	fireEvent.click(within(thread).getByText("Older messages"));
	await settled();
	expect(asked.at(-1)).toEqual(["projectThread", { project: "p1", before: "c1" }]);
	expect([...thread.querySelectorAll("[data-message]")].map((row) => row.getAttribute("data-message"))).toEqual(["m1", "m2"]);
	expect(within(thread).queryByText("Older messages")).toBeNull();
	const shown = thread.querySelector("[data-message='m2']") as HTMLElement;
	fireEvent.click(shown.querySelector("[data-session-chip='w-build']") as HTMLElement);
	fireEvent.click(shown.querySelector("[data-session-chip='p-review']") as HTMLElement);
	expect(sessions).toEqual([["w-build", undefined], ["p-review", { atMail: 30 }]]);
	expect(shown.querySelector("[data-folded-body]")).toBeNull();
	expect(shown.getAttribute("data-place-revision")).toBe("30");
});

test("on a phone each message's callsign chips sit inline in its folded row, as they do at every width", async () => {
	setScreenWidth(390);
	const { view } = mount();
	await settled();
	const row = view.container.querySelector("[data-message='m2']") as HTMLElement;
	expect([...row.querySelectorAll("[data-turn] [data-session-chip]")].map((chip) => chip.textContent)).toEqual(["brave-heron", "quiet-otter"]);
	expect([...row.querySelectorAll("[data-session-chip]")]).toHaveLength(2);
});

test("a re-read whose newest page skips past the thread held reads back until it meets it, and every message stays", async () => {
	const clock = armedTimers();
	let reads = 0;
	const skipped: DeskRead = { ...READ, thread: { messages: [message("m5", 50, "Fifth.")], older: "c5" } };
	const before: Readonly<Record<string, ThreadPage>> = { c5: { messages: [message("m3", 35, "Third."), message("m4", 40, "Fourth.")], older: "c3" }, c3: { messages: [message("m2", 30, "The payload moved to ISO dates.")], older: "c1" } };
	const { view, asked } = mount(clock.timers, (action) => {
		if (action === "projectThread") return before[(asked.at(-1)![1] as { before: string }).before]!;
		reads += 1;
		return reads === 1 ? READ : skipped;
	});
	await settled();
	await act(async () => { clock.fire(); await Promise.resolve(); });
	await settled();
	await settled();
	expect(asked.filter(([action]) => action === "projectThread").map(([, input]) => input)).toEqual([{ project: "p1", before: "c5" }, { project: "p1", before: "c3" }]);
	const thread = view.container.querySelector("[data-project-thread]") as HTMLElement;
	expect([...thread.querySelectorAll("[data-message]")].map((row) => row.getAttribute("data-message"))).toEqual(["m2", "m3", "m4", "m5"]);
	expect(within(thread).getByText("Older messages")).toBeTruthy();
});

test("closed tickets stand folded under one press, unread until it unfolds them; then they are read once, counted, in Linear's order with their own state", async () => {
	const { view, asked } = mount();
	await settled();
	const tickets = view.container.querySelector("[data-project-tickets]") as HTMLElement;
	expect([...tickets.querySelectorAll("[data-ticket]")].map((row) => row.getAttribute("data-ticket"))).toEqual(["THE-3", "THE-1"]);
	const toggle = within(tickets).getByRole("button", { name: /Closed/ });
	expect(toggle.getAttribute("aria-expanded")).toBe("false");
	expect(toggle.textContent).toBe("Closed");
	expect(asked.filter(([action]) => action === "projectClosed")).toEqual([]);
	fireEvent.click(toggle);
	await settled();
	expect(asked.filter(([action]) => action === "projectClosed")).toEqual([["projectClosed", { project: "p1", tickets: "cached" }]]);
	expect(toggle.getAttribute("aria-expanded")).toBe("true");
	expect(toggle.textContent).toContain("2");
	const closed = view.container.querySelector("[data-project-closed]") as HTMLElement;
	expect([...closed.querySelectorAll("[data-ticket]")].map((row) => [row.getAttribute("data-ticket"), row.querySelector("[data-ticket-facts]")?.textContent])).toEqual([["THE-7", "Done · High · Cycle 41"], ["THE-8", "Canceled · Low"]]);
	const titleVoice = (row: Element) => row.querySelector("[data-ticket-title]")?.className ?? "";
	expect([...closed.querySelectorAll("[data-ticket]")].map(titleVoice).every((voice) => voice.includes("text-muted") && !voice.includes("text-ink"))).toBe(true);
	expect([...tickets.querySelectorAll(":scope > ul > [data-ticket]")].map(titleVoice).every((voice) => voice.includes("text-ink"))).toBe(true);
	fireEvent.click(toggle);
	expect(view.container.querySelector("[data-project-closed]")).toBeNull();
});

test("the desk's filter press opens Backlog's filters on this project by its id", async () => {
	const { view, opened } = mount();
	await settled();
	fireEvent.click(view.getByRole("button", { name: "Filter Backlog by Deadlines" }));
	expect(opened).toEqual(["filters?project=p1"]);
});

test("the desk reads again every 30 seconds through the kit's timers, keeps what it holds when a read fails, and stops reading once it closes", async () => {
	const clock = armedTimers();
	let failing = false;
	const { view, asked } = mount(clock.timers, (action) => {
		if (failing) throw new Error("Backlog could not read the project");
		return action === "projectThread" ? OLDER : READ;
	});
	await settled();
	expect(asked).toHaveLength(1);
	failing = true;
	await act(async () => { clock.fire(); await Promise.resolve(); });
	await settled();
	expect(asked).toHaveLength(2);
	expect(view.container.querySelector("[data-project-desk='p1']")).not.toBeNull();
	expect(view.getByText("Backlog could not read the project")).toBeTruthy();
	expect(clock.armed.size).toBe(1);
	view.unmount();
	expect(clock.armed.size).toBe(0);
});
