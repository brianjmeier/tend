/**
 * The clone a Worker leaves behind. A Worker whose session left the canvas
 * without our hook — departed — used to keep its clone forever: no verb could
 * reach it, and four of them held 3 GB on the devbox. The user's explicit
 * cleanup may now reclaim a departed Worker's clone as it reclaims an
 * archived one; a Worker still on the board is never touched.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { WorkspacePreservedError, type ManagedWorkspaces } from "./managed-workspaces";
import { createWorkerLifecycle } from "./worker-lifecycle";
import { createCleanupQueue, createWorkerRoster, type RosterEntry } from "./worker-roster";

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const entry = (slot: string, over: Partial<RosterEntry>): RosterEntry => ({
	slot, role: "background", origin: { kind: "user" }, supervisor: null, root: slot, goal: slot,
	workspace: { mode: "isolated", cwd: `/clones/${slot}/checkout`, repository: "tend", branch: "main" },
	...over,
});

const standing = async (entries: RosterEntry[], heldElsewhere: string[] = [], refuses: (slot: string) => Error | null = () => null) => {
	const root = mkdtempSync(join(tmpdir(), "tend-lifecycle-"));
	garbage.push(root);
	const roster = createWorkerRoster({ root });
	await roster.mutate(() => ({ entries, result: undefined }));
	const onDisk = new Set(entries.map((each) => each.slot));
	const removed: string[] = [];
	const workspaces = {
		remove: async (slot: string) => {
			const refusal = refuses(slot);
			if (refusal !== null) throw refusal;
			removed.push(slot); onDisk.delete(slot);
		},
		list: async () => [...onDisk],
	} as unknown as ManagedWorkspaces;
	const lifecycle = createWorkerLifecycle({ roster, cleanup: createCleanupQueue({ root }), isolatedWorkspaces: () => workspaces, heldElsewhere: async () => new Set(heldElsewhere) });
	return { roster, lifecycle, removed, tend: { sessions: { archive: async () => {} } } };
};

describe("cleaning up clones", () => {
	test("a clone the controller keeps is recorded with its sentence and its fragment (R7); a removal that fails for any other reason reads as could not verify", async () => {
		const dirty = new WorkspacePreservedError({ slot: "kept", checkout: "/clones/kept/checkout", status: "preserved", reason: "The checkout contains changed, untracked, or ignored files.", fragment: "changed or untracked files" });
		const { lifecycle, roster, tend } = await standing(
			[entry("kept", { sessionId: "sess-kept", archived: true }), entry("odd", { sessionId: "sess-odd", archived: true })],
			[],
			(slot) => ({ kept: dirty, odd: new Error("disk went away") })[slot] ?? null,
		);
		await lifecycle.cleanupClones(tend, [], ["kept", "odd"]);
		const entries = await roster.entries();
		expect(entries.find((each) => each.slot === "kept")!.cloneRetention).toMatchObject({ reason: "The checkout contains changed, untracked, or ignored files.", fragment: "changed or untracked files" });
		expect(entries.find((each) => each.slot === "odd")!.cloneRetention).toMatchObject({ reason: "Could not verify the checkout: disk went away", fragment: "could not verify" });
	});

	test("a departed Worker's clone is reclaimed when the user names it; one still on the board is retained", async () => {
		const { lifecycle, removed, roster, tend } = await standing([
			entry("gone", { sessionId: "sess-gone", departed: true }),
			entry("here", { sessionId: "sess-here" }),
			entry("old", { sessionId: "sess-old", archived: true }),
		]);
		const outcome = await lifecycle.cleanupClones(tend, [{ id: "sess-here", displayName: "here", alive: true }], ["gone", "here", "old"]);
		expect(outcome.removed).toEqual(["gone", "old"]);
		expect(outcome.retained).toEqual([{ workerId: "here", reason: "Only removed Workers with an isolated managed clone can be cleaned up." }]);
		expect(removed).toEqual(["gone", "old"]);
		const gone = (await roster.entries()).find((each) => each.slot === "gone")!;
		expect(gone.archived).toBe(true);
	});

	test("a departed Worker whose checkout another context holds — the PRs babysitter after a handoff — is retained, named or not", async () => {
		const { lifecycle, removed, tend } = await standing(
			[entry("handed", { sessionId: "sess-handed", departed: true }), entry("gone", { sessionId: "sess-gone", departed: true })],
			["/clones/handed/checkout"],
		);
		const outcome = await lifecycle.cleanupClones(tend, [], ["handed", "gone"]);
		expect(outcome.removed).toEqual(["gone"]);
		expect(outcome.retained).toEqual([{ workerId: "handed", reason: "A session in another context still works in this clone." }]);
		expect(removed).toEqual(["gone"]);
		await expect(lifecycle.deleteClone(tend, [], "handed")).rejects.toThrow("another context");
	});

	test("the unnamed sweep still takes only archived clones: a departed session may live in another context", async () => {
		const { lifecycle, removed, tend } = await standing([
			entry("gone", { sessionId: "sess-gone", departed: true }),
			entry("old", { sessionId: "sess-old", archived: true }),
		]);
		const outcome = await lifecycle.cleanupClones(tend, []);
		expect(outcome.removed).toEqual(["old"]);
		expect(removed).toEqual(["old"]);
	});
});
