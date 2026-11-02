import "../../testing/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor, within } from "../../../../../packages/renderer/test-support/render";

import { TendViewProvider, type CommandCenterItem, type CommandCenterMode, type RegionProps, type RegionStage, type TendViewRuntime } from "tend/kit";

import WorkersView from "./tend.view";
import type { WorkerCard, WorkerRegion, WorkerSummary } from "./controller";
import type { PageFilterStore, StoredFilter } from "./lib/filter-kit";

afterEach(() => { cleanup(); window.localStorage.clear(); for (const slot of document.querySelectorAll("[data-title-slot]")) slot.remove(); });

const AT = Date.parse("2026-10-02T12:00:00.000Z");

type Session = RegionProps<WorkerRegion, WorkerCard>["sessions"][number];
const session = (id: string, displayName: string, status: "idle" | "running", machine: string): Session => ({
	id, callsign: `called-${id}`, identityRevision: 0, displayName, alive: true, machine, terminal: "zellij",
	mail: { revision: 0, count: 0 }, card: { station: null, agent: null },
	conversation: { program: "pi", status, revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } },
	createdAt: new Date(AT - 14 * 60_000).toISOString(),
});
const fix = session("w-fix", "Fix the wheel focus ring", "running", "brian@dev.internal");
const docs = session("w-docs", "Write the release notes", "running", "brian@laptop.internal");

const worker = (slot: string, sessionId: string, goal: string): WorkerSummary => ({
	slot, workerId: slot, sessionId, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, depth: 0, goal, state: "running", tickets: [], createdAt: fix.createdAt!, workspace: { mode: "foreign" },
});
const draw: WorkerRegion = {
	summary: { live: 2, resting: 0, returned: 0, pending: 0, failed: 0, leaving: 0, departed: 0, archived: 0, migratedConversations: 0 },
	groups: [
		{ head: { kind: "frontline", sessionId: fix.id, slot: "s-fix" }, members: [{ slot: "s-fix", sessionId: fix.id, role: "frontline", depth: 0, status: "running" }] },
		{ head: { kind: "frontline", sessionId: docs.id, slot: "s-docs" }, members: [{ slot: "s-docs", sessionId: docs.id, role: "frontline", depth: 0, status: "running" }] },
	],
	workers: [worker("s-fix", fix.id, "Fix the wheel focus ring"), worker("s-docs", docs.id, "Write the release notes")],
	ungrouped: [],
	cleanupFailures: [],
	login: "brian",
	backlog: "backlog",
};

const memoryStore = () => {
	const pages = new Map<string, StoredFilter>();
	const store: PageFilterStore = { read: async (page) => pages.get(page) ?? null, write: async (page, stored) => { pages.set(page, stored); } };
	return { pages, store };
};

type Probe = { registered: (() => CommandCenterMode) | null; opened: CommandCenterMode[] };
const probeOf = (): Probe => ({ registered: null, opened: [] });

const mount = (probe: Probe, filters: PageFilterStore | undefined) => {
	const stage = {
		key: null, open: () => {}, close: () => {},
		openCommandCenter: (mode: CommandCenterMode) => { probe.opened.push(mode); return () => {}; },
		registerCommandCenter: (mode: () => CommandCenterMode) => { probe.registered = mode; return () => { if (probe.registered === mode) probe.registered = null; }; },
		...(filters === undefined ? {} : { filters }),
	} as RegionStage;
	const slot = document.createElement("span");
	slot.setAttribute("data-title-slot", "");
	document.body.appendChild(slot);
	const runtime = {
		station: { id: "workers", title: "Workers", updatedRevision: 0, draw, view: null, sessions: [fix, docs], frame: null },
		titleId: "workers-title", now: AT, titleActions: slot,
	} as unknown as TendViewRuntime;
	const view = render(
		<TendViewProvider runtime={runtime}>
			<WorkersView draw={draw} sessions={[fix, docs]} frame={null} dispatch={async () => ({})} stage={stage} />
		</TendViewProvider>,
	);
	return { view, bar: within(slot) };
};

const rowsOf = (mode: CommandCenterMode): CommandCenterItem[] => mode.search("").flatMap((section) => section.rows);
const pick = (mode: CommandCenterMode, title: string): CommandCenterMode | void => {
	const row = rowsOf(mode).find((candidate) => candidate.title === title);
	if (row === undefined) throw new Error(`No row "${title}" in ${rowsOf(mode).map((candidate) => candidate.title).join(", ")}`);
	return row.onSelect();
};
const shape = (mode: CommandCenterMode) => mode.search("").map((section) => [section.label, section.rows.map((row) => `${row.title}: ${row.subtitle ?? ""}`)]);

describe("Workers filters on a Tend that has the filter library and the daemon's store", () => {
	test("Cmd K and the Filters button open the same filter mode, and a machine choice narrows the list and is kept", async () => {
		const { pages, store } = memoryStore();
		const probe = probeOf();
		const { view, bar } = mount(probe, store);
		await waitFor(() => expect(probe.registered).not.toBeNull());
		expect(view.getByText("Write the release notes")).toBeDefined();
		fireEvent.click(bar.getByRole("button", { name: "Filters" }));
		expect(shape(probe.opened[0]!)).toEqual(shape(probe.registered!()));
		act(() => { pick(pick(probe.registered!(), "Machine") as CommandCenterMode, "brian@laptop.internal"); });
		await waitFor(() => expect(view.queryByText("Fix the wheel focus ring")).toBeNull());
		expect(view.getByText("Write the release notes")).toBeDefined();
		expect(pages.get("workers")?.current.clauses).toEqual([{ machine: ["brian@laptop.internal"] }]);
		expect(view.getByLabelText("Applied filters").textContent).toBe("Machine · brian@laptop.internal");
	});

	test("a state choice narrows the list to the workers in that state", async () => {
		const { store } = memoryStore();
		const probe = probeOf();
		const { view } = mount(probe, store);
		await waitFor(() => expect(probe.registered).not.toBeNull());
		act(() => { pick(pick(probe.registered!(), "State") as CommandCenterMode, "Done"); });
		await waitFor(() => expect(view.queryByText("Write the release notes")).toBeNull());
		expect(view.queryByText("Fix the wheel focus ring")).toBeNull();
	});
});

describe("Workers on a Tend before the filter library", () => {
	test("the page has no Filters button and registers no Cmd K mode", () => {
		const probe = probeOf();
		const { view, bar } = mount(probe, undefined);
		expect(bar.queryByRole("button", { name: "Filters" })).toBeNull();
		expect(probe.registered).toBeNull();
		expect(view.getByText("Write the release notes")).toBeDefined();
	});
});
