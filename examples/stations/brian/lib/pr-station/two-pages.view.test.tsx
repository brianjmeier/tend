import "../../testing/test-dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render, within } from "../../../../../packages/renderer/test-support/render";

import { TendViewProvider, type RegionStage } from "tend/kit";

import { pageOf } from "./page";
import PrsView from "./region";
import { drawOf } from "./testing/board";
import { ME, NOW, type World } from "./testing/world";
import type { PrsDraw } from "./view";

afterEach(() => { cleanup(); window.localStorage.clear(); });

const world: World = { now: NOW, prs: [{ number: 7, requestedReviewers: [ME] }, { number: 8, author: ME, ci: "failing" }] };
const stage = { key: null, close: () => {}, open: () => {} } as unknown as RegionStage;

const pageFor = (station: string, draw: PrsDraw) => {
	const slot = document.createElement("span");
	document.body.appendChild(slot);
	const runtime = { station: { id: station, title: station, updatedRevision: 0, draw, view: null, sessions: [], frame: null }, titleActions: slot } as never;
	const view = render(<TendViewProvider runtime={runtime}><PrsView draw={draw} sessions={[]} frame={null} dispatch={async () => ({})} stage={stage} /></TendViewProvider>);
	return { view, rail: within(slot) };
};

const RULE = { logins: ["tarun"], project: null, setBy: "brian", setAt: 0 } as unknown as PrsDraw["reviewerRule"];
const FIXERS_DRAW: PrsDraw = { ...drawOf(world), reviewerRule: RULE, offersReviewerRule: true, rows: drawOf(world).rows.filter((row) => row.isMine), switch: { name: "fixing", mode: "on" }, lead: { ref: "fixers-lead", name: "Fixers lead" } };
const REVIEWERS_DRAW: PrsDraw = { ...drawOf(world), reviewerRule: RULE, offersReviewerRule: false, rows: drawOf(world).rows.filter((row) => !row.isMine), switch: { name: "reviewing", mode: "off" }, lead: { ref: "reviewers-lead", name: "Reviewers lead" } };

test("Fixers shows its own switch, lead and reviewer rule, and only Brian's rows", () => {
	const { view, rail } = pageFor("fixers", FIXERS_DRAW);
	expect(rail.getByRole("switch", { name: "Auto-fix" })).toBeDefined();
	expect(rail.queryByRole("switch", { name: "Auto-review" })).toBeNull();
	expect(view.container.querySelector("[data-reviewer-rule]")).not.toBeNull();
	expect(view.container.textContent).toContain("Fixers lead");
	expect(view.container.querySelector("[data-pr-grid]")?.textContent).toContain("#8");
});

test("Reviewers shows its own switch and lead, no reviewer rule, and only others' rows", () => {
	const { view, rail } = pageFor("reviewers", REVIEWERS_DRAW);
	expect(rail.getByRole("switch", { name: "Auto-review" })).toBeDefined();
	expect(rail.queryByRole("switch", { name: "Auto-fix" })).toBeNull();
	expect(view.container.querySelector("[data-reviewer-rule]")).toBeNull();
	expect(view.container.textContent).toContain("Reviewers lead");
});

test("a stack whose parent is on the other side draws as a root", () => {
	const stacked = drawOf({ now: NOW, prs: [{ number: 2, author: ME, branch: "feat/child", base: "feat/parent" }] });
	const page = pageOf(stacked.rows, stacked.projects);
	expect(page.tiers.flatMap((tier) => tier.cells.flatMap((cell) => cell.rows.map((node) => node.item.row.number)))).toEqual([2]);
});
