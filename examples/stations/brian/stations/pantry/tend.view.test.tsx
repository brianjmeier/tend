import { boardStation } from "../../../../../packages/protocol/test-support/board-snapshots"
import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, render } from "../../../../../packages/renderer/test-support/render";
import { TendViewProvider, type TendViewRuntime } from "tend/kit";

import PantryView from "./tend.view";
import { NOT_YET_DRAWN, type DrawnInstance, type DrawnLease, type PantryDraw } from "./view";

afterEach(() => cleanup());

const LONG = "THE-6128 worker review of the dashboard intake filters and their saved views across every workspace";

const lease = (fields: Partial<DrawnLease>): DrawnLease => ({ id: "l-1", holder: "sess-1", name: "THE-6327", station: "workers", since: "2026-10-26T15:00:00.000Z", configured: true, paused: false, kept: false, lastUsedAt: "2026-10-26T15:20:00.000Z", ...fields });

const instance = (fields: Partial<DrawnInstance>): DrawnInstance => ({
	id: "1", mode: "shared", needs: "auth", state: "ready", block: 13, dirty: false, digest: "abc", bytes: 512e6, address: "127.0.0.1:56322", leases: [lease({})], ...fields,
});

const mount = (instances: DrawnInstance[]) => {
	const calls: { action: string; input: object }[] = [];
	const draw: PantryDraw = { ...NOT_YET_DRAWN, instances };
	const runtime: TendViewRuntime = {
		station: boardStation("pantry", { title: "Pantry", draw }),
		titleId: "pantry-title", now: Date.parse("2026-10-26T15:30:00.000Z"),
	};
	const view = render(<TendViewProvider runtime={runtime}><PantryView draw={draw} sessions={[]} frame={null} stage={{ key: null, open: () => {}, close: () => {} }} dispatch={async (action, input) => { calls.push({ action, input }); return {}; }} /></TendViewProvider>);
	return { view, calls };
};

test("a long holder name truncates while its status, size and address cells stay whole", () => {
	const { view } = mount([instance({ leases: [lease({ name: LONG, paused: true })] })]);
	expect(view.getByText(LONG).className).toContain("truncate");
	for (const whole of ["paused", "0.5 GB", "127.0.0.1:56322", "auth"]) {
		const cell = view.getByText(whole);
		expect(cell.className).toContain("shrink-0");
		expect(cell.className).not.toContain("truncate");
	}
});

test("the address is host:port, never the URL with its password", () => {
	const { view } = mount([instance({})]);
	expect(view.getByText("127.0.0.1:56322")).toBeTruthy();
	expect(view.container.textContent).not.toContain("postgres:postgres@");
});

test("a holder shows its name, and one off the board shows its id", () => {
	const { view } = mount([instance({ leases: [lease({ name: "THE-6327 fix" }), lease({ id: "l-2", holder: "sess-096ba7d7-f2c0", name: "off the board · sess-096ba7d7-f2c0" })] })]);
	expect(view.getByText("THE-6327 fix")).toBeTruthy();
	expect(view.getByText("off the board · sess-096ba7d7-f2c0")).toBeTruthy();
});

test("a ready or paused database's row shows no error; a failed one's does", () => {
	const quiet = mount([instance({ state: "stopped", leases: [lease({ paused: true })] })]);
	expect(quiet.view.container.querySelector(".text-red")).toBeNull();
	cleanup();
	const failed = mount([instance({ state: "failed", error: "supabase start exited with status 1.", leases: [] })]);
	expect(failed.view.getByText("supabase start exited with status 1.")).toBeTruthy();
});

test("a paused lease offers Keep, which asks Pantry to keep its database; a kept one says so", () => {
	const { view, calls } = mount([instance({ state: "stopped", leases: [lease({ paused: true })] })]);
	fireEvent.click(view.getByRole("button", { name: "Keep" }));
	expect(calls).toEqual([{ action: "keepLease", input: { lease: "l-1" } }]);
	cleanup();
	const kept = mount([instance({ state: "stopped", leases: [lease({ paused: true, kept: true })] })]);
	expect(kept.view.queryByRole("button", { name: "Keep" })).toBeNull();
	expect(kept.view.getByText("paused · kept")).toBeTruthy();
});

test("a held lease whose database went unused for over 30 minutes says for how long; one used lately says nothing", () => {
	const { view } = mount([instance({ leases: [lease({ name: "THE-6327 fix", lastUsedAt: "2026-10-26T14:10:00.000Z" }), lease({ id: "l-2", name: "THE-6400 fix", lastUsedAt: "2026-10-26T15:10:00.000Z" })] })]);
	expect(view.getByText("unused for 1h20")).toBeTruthy();
	expect(view.container.textContent?.match(/unused for/g)).toHaveLength(1);
});

test("a database Pantry took back from its idle holder names the holder and why", () => {
	const { view } = mount([instance({ mode: "isolated", state: "stopped", stoppedAt: "2026-10-26T15:00:00.000Z", reclaimed: { name: "THE-6327 fix", why: "its holder sat idle and its database went unused for 2 hours" }, leases: [] })]);
	expect(view.getByText("isolated · THE-6327 fix's")).toBeTruthy();
	expect(view.getByText("Taken back: its holder sat idle and its database went unused for 2 hours.")).toBeTruthy();
});
