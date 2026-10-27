import "../../testing/test-dom";

import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "../../../../../packages/renderer/test-support/render";

import { TendViewProvider, type CommandCenterItem, type CommandCenterMode, type RegionStage, type TendViewRuntime } from "tend/kit";

import PrsView from "./region";
import { Desk } from "./tend.view";
import { drawOf } from "./testing/board";
import { ME, NOW, type World } from "./testing/world";
import type { PageFilterStore, StoredFilter } from "./lib/filter-kit";

afterEach(() => { cleanup(); window.localStorage.clear(); });

const world: World = {
	now: NOW,
	prs: [
		{ number: 3473, requestedReviewers: [ME], waitingHours: 3473 },
		{ number: 10, author: "reviewer-beta", branch: "feat/a", base: "main", ci: "failing", waitingHours: 10 },
		{ number: 3300, author: ME, ci: "failing", waitingHours: 3300 },
	],
};
const draw = drawOf(world);
const runtime = {
	station: { id: "prs", title: "Pull requests", updatedRevision: 0, draw, view: null, sessions: [], frame: null },
	titleId: "prs-title",
	now: 0,
} as unknown as TendViewRuntime;

const memoryStore = () => {
	const pages = new Map<string, StoredFilter>();
	const store: PageFilterStore = { read: async (page) => pages.get(page) ?? null, write: async (page, stored) => { pages.set(page, stored); } };
	return { pages, store };
};

type Probe = { registered: (() => CommandCenterMode) | null; opened: CommandCenterMode[] };

const stageOf = (probe: Probe, filters: PageFilterStore | undefined, key: string | null = null): RegionStage => ({
	key, open: () => {}, close: () => {},
	openCommandCenter: (mode) => { probe.opened.push(mode); return () => {}; },
	registerCommandCenter: (mode) => { probe.registered = mode; return () => { if (probe.registered === mode) probe.registered = null; }; },
	...(filters === undefined ? {} : { filters }),
} as RegionStage);

const shown = (view: { readonly container: HTMLElement }): number[] =>
	[...view.container.querySelectorAll("[data-pr]")].map((row) => Number(row.getAttribute("data-pr"))).sort((left, right) => left - right);

const rowsOf = (mode: CommandCenterMode, query = ""): CommandCenterItem[] => mode.search(query).flatMap((section) => section.rows);
const pick = (mode: CommandCenterMode, title: string): CommandCenterMode | void => {
	const row = rowsOf(mode).find((candidate) => candidate.title === title);
	if (row === undefined) throw new Error(`No row "${title}" in ${rowsOf(mode).map((candidate) => candidate.title).join(", ")}`);
	return row.onSelect();
};
const shape = (mode: CommandCenterMode) => mode.search("").map((section) => [section.label, section.rows.map((row) => `${row.title}: ${row.subtitle ?? ""}`)]);

const page = (stage: RegionStage) => {
	const slot = document.createElement("span");
	document.body.appendChild(slot);
	const view = render(
		<TendViewProvider runtime={{ ...runtime, titleActions: slot }}>
			<PrsView draw={draw} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} />
		</TendViewProvider>,
	);
	return { ...view, bar: within(slot), unmount: () => { view.unmount(); slot.remove(); } };
};

describe("PRs filters on a Tend that has the filter library and the daemon's store", () => {
	test("Cmd K and the Filters button open the same filter mode, and a choice in it narrows the list and is kept after leaving the page", async () => {
		const { pages, store } = memoryStore();
		const probe: Probe = { registered: null, opened: [] };
		const first = page(stageOf(probe, store));
		await waitFor(() => expect(probe.registered).not.toBeNull());
		fireEvent.click(first.bar.getByRole("button", { name: "Filters" }));
		expect(shape(probe.opened[0]!)).toEqual(shape(probe.registered!()));
		pick(pick(probe.registered!(), "Author") as CommandCenterMode, "@reviewer-beta");
		await waitFor(() => expect(shown(first)).toEqual([10]));
		expect(first.bar.getByLabelText("Applied filters").textContent).toBe("Author · @reviewer-beta");
		expect(pages.get("prs")?.current.clauses).toEqual([{ author: ["reviewer-beta"] }]);
		first.unmount();
		const again = page(stageOf({ registered: null, opened: [] }, store));
		await waitFor(() => expect(shown(again)).toEqual([10]));
	});

	test("a desk key that names a filter opens with it, and it becomes the current filter", async () => {
		const { pages, store } = memoryStore();
		const view = render(
			<TendViewProvider runtime={runtime}>
				<Desk draw={draw} sessions={[]} frame={null} dispatch={async () => ({})} stage={stageOf({ registered: null, opened: [] }, store, "filters?author=reviewer-beta")} staged="filters?author=reviewer-beta" Conversation={() => null} />
			</TendViewProvider>,
		);
		await waitFor(() => expect(shown(view)).toEqual([10]));
		await waitFor(() => expect(pages.get("prs")?.current.clauses).toEqual([{ author: ["reviewer-beta"], status: [], project: [], pr: [] }]));
	});
});

describe("PRs filters on a Tend before the filter library", () => {
	test("the page keeps its own filters: no Cmd K mode is registered and the Filters button opens its own mode", async () => {
		const probe: Probe = { registered: null, opened: [] };
		const view = page(stageOf(probe, undefined));
		fireEvent.click(view.bar.getByRole("button", { name: "Filters" }));
		expect(probe.registered).toBeNull();
		expect(probe.opened[0]!.title).toBe("Filter pull requests");
		expect(probe.opened[0]!.search("").map((section) => section.label)).not.toContain("Filter settings");
		const narrowed = rowsOf(probe.opened[0]!, "reviewer").find((row) => row.title === "@reviewer-beta")!;
		narrowed.onSelect();
		await waitFor(() => expect(shown(view)).toEqual([10]));
	});
});
