import { expect, test } from "bun:test";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";

import type { WorkerSummary } from "./controller";
import { CloneDeletion } from "./clone-deletion";
import { RetainedClones } from "./retained-clones";

const deferred = () => {
	let resolve!: (value: object) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<object>((yes, no) => { resolve = yes; reject = no; });
	return { promise, resolve, reject };
};

const retained = (slot: string): WorkerSummary => ({
	slot, workerId: slot, sessionId: null, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, depth: 0,
	goal: `Clone ${slot}`, state: "archived", createdAt: "2026-09-25T10:00:00Z",
	workspace: { mode: "isolated", cwd: `/clones/${slot}`, repository: "tend", branch: "main" },
	cloneRetention: { at: "2026-09-25T10:00:00Z", reason: "Clone retained: local edits." },
});

test("bulk confirmation closes before deletion settles; progress survives leaving Workers and retry skips successes", async () => {
	const deletion = new CloneDeletion();
	const workers = [retained("one"), retained("two"), retained("three")];
	const first = deferred();
	const third = deferred();
	const calls: Array<{ action: string; input: object }> = [];
	const dispatch = (action: string, input: object): Promise<object> => {
		calls.push({ action, input });
		if (action === "clones") return Promise.resolve({ clones: workers.map(worker => ({ workerId: worker.slot, status: "preserved", reason: "Local edits", fragment: "local edits" })) });
		if (action !== "deleteClone") throw new Error(action);
		const slot = (input as { workerId: string }).workerId;
		if (slot === "one" && calls.filter(call => call.action === "deleteClone" && (call.input as { workerId: string }).workerId === slot).length === 1) return first.promise;
		if (slot === "three") return third.promise;
		return Promise.resolve({ deleted: slot });
	};
	const props = { workers, login: "brian", now: Date.now(), dispatch, onRefusals: () => {}, deletion };
	const screen = render(<><button type="button" onClick={() => { /* another Tend control remains usable */ }}>Navigate</button><RetainedClones {...props} /></>);
	await screen.findByRole("button", { name: "Delete all with edits" });
	fireEvent.click(screen.getByRole("button", { name: "Delete all with edits" }));
	expect(calls.filter(call => call.action === "deleteClone")).toHaveLength(0);
	const confirm = screen.getByRole("alertdialog", { name: "Delete all clones with local edits?" });
	fireEvent.click(within(confirm).getByRole("button", { name: "Delete all permanently" }));
	expect(screen.queryByRole("alertdialog")).toBeNull();
	fireEvent.click(screen.getByRole("button", { name: "Navigate" }));
	expect(calls.filter(call => call.action === "deleteClone")).toEqual([{ action: "deleteClone", input: { workerId: "one", confirmDelete: true } }]);
	expect(screen.getByText(/Deleting clones: 0 of 3 complete/)).toBeDefined();
	screen.unmount();
	await act(async () => { first.reject(new Error("machine unavailable")); await Promise.resolve(); });
	await waitFor(() => expect(calls.filter(call => call.action === "deleteClone")).toHaveLength(3));
	const returned = render(<RetainedClones {...props} />);
	expect(returned.getByText(/Deleting clones: 1 of 3 complete/)).toBeDefined();
	await act(async () => { third.resolve({ deleted: "three" }); await deletion.settled(); });
	expect(returned.getByText(/2 of 3 clones deleted/)).toBeDefined();
	expect(returned.getByText(/Clone one: machine unavailable/)).toBeDefined();
	fireEvent.click(returned.getByRole("button", { name: "Retry failed clones" }));
	await act(async () => { await deletion.settled(); });
	expect(calls.filter(call => call.action === "deleteClone").map(call => (call.input as { workerId: string }).workerId)).toEqual(["one", "two", "three", "one"]);
	expect(returned.getByText(/3 of 3 clones deleted/)).toBeDefined();
	returned.unmount();
});
