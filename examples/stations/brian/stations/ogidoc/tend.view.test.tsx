import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "../../../../../packages/renderer/test-support/render";
import { TendViewProvider, type TendViewRuntime } from "tend/kit";

import type { OgidocDraw, SessionRow } from "./controller";
import OgidocView from "./tend.view";

afterEach(() => cleanup());

const row = (change: Partial<SessionRow>): SessionRow => ({
	name: "greet", repo: "/work/greet", turn: "Your turn · turn 1", stopped: false, working: false, canUndo: false, done: false, choices: [], ...change,
});

const mount = (draw: OgidocDraw, refusal?: string) => {
	const calls: { action: string; input: object }[] = [];
	const runtime: TendViewRuntime = {
		station: { id: "ogidoc", title: "Ogidoc", updatedRevision: 0, draw, view: null, sessions: [], frame: null } as TendViewRuntime["station"],
		titleId: "ogidoc-title", now: 0, titleActions: null,
	} as TendViewRuntime;
	const view = render(<TendViewProvider runtime={runtime}><OgidocView draw={draw} sessions={[]} frame={null} stage={{ key: null, open: () => {}, close: () => {} }} dispatch={async (action, input) => { calls.push({ action, input }); if (refusal !== undefined) throw new Error(refusal); return {}; }} /></TendViewProvider>);
	return { view, calls };
};

test("on the person's turn the turn controls hand to the agent, and undo waits for a turn to undo", () => {
	const { view, calls } = mount({ sessions: [row({})] });
	expect(view.getByText("Your turn · turn 1")).toBeTruthy();
	expect((view.getByRole("button", { name: "Undo last turn" }) as HTMLButtonElement).disabled).toBe(true);
	fireEvent.click(view.getByRole("button", { name: "Hand to the agent" }));
	expect(calls).toEqual([{ action: "handToAgent", input: { name: "greet" } }]);
});

test("a refused press says why", async () => {
	const { view } = mount({ sessions: [row({ canUndo: true })] }, "The agent's turn is running.");
	fireEvent.click(view.getByRole("button", { name: "Undo last turn" }));
	await waitFor(() => expect(view.getByText("The agent's turn is running.")).toBeTruthy());
});

test("a stopped session offers Start again, and a choice shows its options to switch to or keep", async () => {
	const stopped = mount({ sessions: [row({ stopped: true, turn: "Ogidoc stopped: Its server stopped answering." })] });
	fireEvent.click(stopped.view.getByRole("button", { name: "Start again" }));
	expect(stopped.calls).toEqual([{ action: "startAgain", input: { name: "greet" } }]);
	cleanup();
	const choosing = mount({ sessions: [row({ choices: [{ id: "c1", current: 0, options: ["does nothing", "shakes"] }] })] });
	fireEvent.click(choosing.view.getByRole("button", { name: "shakes" }));
	await waitFor(() => expect((choosing.view.getByRole("button", { name: "Keep: does nothing" }) as HTMLButtonElement).disabled).toBe(false));
	fireEvent.click(choosing.view.getByRole("button", { name: "Keep: does nothing" }));
	expect(choosing.calls).toEqual([
		{ action: "choose", input: { name: "greet", choice: "c1", option: 2 } },
		{ action: "settle", input: { name: "greet", choice: "c1" } },
	]);
});
