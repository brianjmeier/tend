import "../../testing/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "../../../../../packages/renderer/test-support/render";

import { TendViewProvider, type CommandCenterItem, type CommandCenterMode, type RegionStage, type TendViewRuntime } from "tend/kit";

import BacklogView from "./region";
import { drawOf } from "./testing/board";
import { NOW, type World } from "./testing/world";
import type { BacklogDrawLike } from "./presentation";
import type { PageFilterStore, StoredFilter } from "./lib/filter-kit";

afterEach(() => { cleanup(); for (const slot of document.querySelectorAll("[data-title-slot]")) slot.remove(); window.localStorage.clear(); });

const world: World = { now: NOW, tickets: [{ id: "THE-1", title: "Stream the board", status: "inProgress", priority: "medium" }] };

const memoryStore = (start: Readonly<Record<string, StoredFilter>> = {}) => {
	const pages = new Map<string, StoredFilter>(Object.entries(start));
	const store: PageFilterStore = { read: async (page) => pages.get(page) ?? null, write: async (page, stored) => { pages.set(page, stored); } };
	return { pages, store };
};

type Probe = { registered: (() => CommandCenterMode) | null; opened: CommandCenterMode[]; dispatched: Array<{ action: string; input: object }> };
const probeOf = (): Probe => ({ registered: null, opened: [], dispatched: [] });

const mount = (draw: BacklogDrawLike, probe: Probe, filters: PageFilterStore | undefined) => {
	const stage = {
		key: null, open: () => {}, close: () => {},
		openCommandCenter: (mode: CommandCenterMode) => { probe.opened.push(mode); return () => {}; },
		registerCommandCenter: (mode: () => CommandCenterMode) => { probe.registered = mode; return () => { if (probe.registered === mode) probe.registered = null; }; },
		...(filters === undefined ? {} : { filters }),
	} as RegionStage;
	const slot = document.createElement("span");
	slot.setAttribute("data-title-slot", "");
	document.body.appendChild(slot);
	const runtime = { station: { id: "backlog", title: "Backlog", updatedRevision: 0, draw, view: null, sessions: [], frame: null }, titleId: "backlog-title", now: Date.parse(NOW), titleActions: slot } as unknown as TendViewRuntime;
	const view = render(
		<TendViewProvider runtime={runtime}>
			<BacklogView draw={draw} sessions={[]} frame={null} dispatch={async (action, input) => { probe.dispatched.push({ action, input }); return {}; }} stage={stage} />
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

describe("Backlog filters on a Tend that has the filter library and the daemon's store", () => {
	test("the first read imports the filter the station file holds, once and not again", async () => {
		const { pages, store } = memoryStore();
		const first = mount(drawOf(world), probeOf(), store);
		await waitFor(() => expect(pages.get("backlog")?.current.clauses).toEqual([
			{ assignee: ["me"], status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] },
			{ cycle: ["current"], status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] },
		]));
		const imported = pages.get("backlog");
		first.view.unmount();
		const later = probeOf();
		mount(drawOf({ ...world, filter: { clauses: [{ assignee: "alan" }] } }), later, store);
		await waitFor(() => expect(later.dispatched).toContainEqual({ action: "filters", input: { clauses: [
			{ assignee: "me", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] },
			{ cycle: "current", status: ["triage", "backlog", "prioritized", "inProgress", "inReview"] },
		] } }));
		expect(pages.get("backlog")).toBe(imported);
	});

	test("Cmd K and the Filters button open the same filter mode, and a choice in it is stored and drives the station's query", async () => {
		const { pages, store } = memoryStore({ backlog: { current: { clauses: [{ assignee: ["me"] }], text: "", options: {} }, saved: null } });
		const probe = probeOf();
		const { bar } = mount(drawOf({ ...world, filter: { clauses: [{ assignee: "me" }] } }), probe, store);
		await waitFor(() => expect(probe.registered).not.toBeNull());
		fireEvent.click(bar.getByRole("button", { name: "Filters" }));
		expect(shape(probe.opened[0]!)).toEqual(shape(probe.registered!()));
		pick(pick(probe.registered!(), "Cycle") as CommandCenterMode, "Current");
		await waitFor(() => expect(pages.get("backlog")?.current.clauses).toEqual([{ assignee: ["me"], cycle: ["current"] }]));
		await waitFor(() => expect(probe.dispatched).toContainEqual({ action: "filters", input: { clauses: [{ assignee: "me", cycle: "current", status: [] }] } }));
	});
});

describe("Backlog filters on a Tend before the filter library", () => {
	test("the page keeps its own filters: no Cmd K mode is registered and the Filters button opens its own mode", () => {
		const probe = probeOf();
		const { bar } = mount(drawOf(world), probe, undefined);
		fireEvent.click(bar.getByRole("button", { name: "Filters" }));
		expect(probe.registered).toBeNull();
		expect(probe.opened[0]!.title).toBe("Backlog filters");
		expect(probe.opened[0]!.search("").map((section) => section.label)).toEqual(["Filters", "or", "Filter settings"]);
	});
});
