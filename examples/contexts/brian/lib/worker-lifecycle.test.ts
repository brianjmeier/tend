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

import { EXAMPLE_WORKFLOW_SETTINGS } from "../example-settings";
import { WorkspacePreservedError, type ManagedWorkspaces } from "./managed-workspaces";
import { repositoriesOf } from "./managed-repositories";
import { admissionPolicyOf } from "./profile-workers";
import { createWorkerDelegation, type WorkerTend } from "./worker-delegation";
import { cloneInUseOf, createWorkerLifecycle } from "./worker-lifecycle";
import { createCleanupQueue, createWorkerRoster, type RosterEntry } from "./worker-roster";
import { createWorkflowProfile } from "./workflow-profile";

const catalog = repositoriesOf(["example-org/tend"]);

const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const entry = (slot: string, over: Partial<RosterEntry>): RosterEntry => ({
	slot, role: "background", origin: { kind: "user" }, supervisor: null, root: slot, goal: slot,
	workspace: { mode: "isolated", cwd: `/clones/${slot}/checkout`, repository: "tend", branch: "main" },
	...over,
});

const standing = async (entries: RosterEntry[], heldElsewhere: string[] = [], refuses: (slot: string, discard: boolean) => Error | null = () => null) => {
	const root = mkdtempSync(join(tmpdir(), "tend-lifecycle-"));
	garbage.push(root);
	const roster = createWorkerRoster({ root, catalog });
	await roster.mutate(() => ({ entries, result: undefined }));
	const onDisk = new Set(entries.map((each) => each.slot));
	const removed: string[] = [];
	const discarded: string[] = [];
	const workspaces = {
		remove: async (slot: string, options?: { discardLocalWork: true }) => {
			const discard = options?.discardLocalWork === true;
			const refusal = refuses(slot, discard);
			if (refusal !== null) throw refusal;
			removed.push(slot); onDisk.delete(slot);
			if (discard) discarded.push(slot);
		},
		list: async () => [...onDisk],
	} as unknown as ManagedWorkspaces;
	const lifecycle = createWorkerLifecycle({ roster, cleanup: createCleanupQueue({ root }), isolatedWorkspaces: () => workspaces, heldElsewhere: async () => new Set(heldElsewhere), catalog });
	return { roster, lifecycle, removed, discarded, tend: { sessions: { archive: async () => {} } } };
};

const gone = (id: string) => ({ id, displayName: id, alive: false });
const dirtyFor = (slot: string) => new WorkspacePreservedError({ slot, checkout: `/clones/${slot}/checkout`, status: "preserved", reason: "The checkout contains changed, untracked, or ignored files.", fragment: "changed or untracked files" });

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

/* Deleting an archived record from the Archive used to be refused whenever
   the hook could not delete the clone — held by the PRs babysitter, shared,
   not yet marked archived — and the sentence Brian read was "could not
   release … before the delete". The record is what he is deleting; the
   clone's fate never blocks it. */
describe("deleting the archived record", () => {
	test("takes the clone with it, local work included — a clone the ordinary reclaim would have kept is discarded, and the record settles", async () => {
		const { lifecycle, discarded, roster, tend } = await standing(
			[entry("kept", { sessionId: "sess-kept", archived: true })],
			[],
			(slot, discard) => (discard ? null : dirtyFor(slot)),
		);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-kept") }, { sessions: [] });
		expect(discarded).toEqual(["kept"]);
		const kept = (await roster.entries()).find((each) => each.slot === "kept")!;
		expect(kept.archived).toBe(true);
		expect(kept.cloneRetention).toBeUndefined();
	});

	test("leaves a clone another context's session still works in, recorded as held, and does not refuse", async () => {
		const { lifecycle, removed, roster, tend } = await standing(
			[entry("handed", { sessionId: "sess-handed", departed: true })],
			["/clones/handed/checkout"],
		);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-handed") }, { sessions: [] });
		expect(removed).toEqual([]);
		const handed = (await roster.entries()).find((each) => each.slot === "handed")!;
		expect(handed.archived).toBe(true);
		expect(handed.cloneRetention).toMatchObject({ fragment: "in use elsewhere" });
	});

	test("leaves a clone another live Worker of this roster shares, the same way", async () => {
		const { lifecycle, removed, roster, tend } = await standing([
			entry("old", { sessionId: "sess-old", archived: true }),
			entry("twin", { sessionId: "sess-twin", workspace: { mode: "isolated", cwd: "/clones/old/checkout", repository: "tend", branch: "main" } }),
		]);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-old") }, { sessions: [{ id: "sess-twin", displayName: "twin", alive: true }] });
		expect(removed).toEqual([]);
		expect((await roster.entries()).find((each) => each.slot === "old")!.cloneRetention).toMatchObject({ fragment: "in use elsewhere" });
	});

	test("a removal that fails records why and still lets the record go", async () => {
		const { lifecycle, roster, tend } = await standing(
			[entry("odd", { sessionId: "sess-odd", archived: true })],
			[],
			() => new Error("disk went away"),
		);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-odd") }, { sessions: [] });
		const odd = (await roster.entries()).find((each) => each.slot === "odd")!;
		expect(odd.archived).toBe(true);
		expect(odd.cloneRetention).toMatchObject({ reason: "Could not verify the checkout: disk went away", fragment: "could not verify" });
	});

	test("a record the archive hook never reached — departed, not marked archived — is discarded and settled like any other", async () => {
		const { lifecycle, discarded, roster, tend } = await standing([entry("left", { sessionId: "sess-left", departed: true })]);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-left") }, { sessions: [] });
		expect(discarded).toEqual(["left"]);
		expect((await roster.entries()).find((each) => each.slot === "left")!.archived).toBe(true);
	});
});

describe("whether a clone is in use", () => {
	const held = new Set(["/clones/handed/checkout"]);
	test("a clone is in use when another context holds it, when a live entry here shares it, or when its own session is on the board; a shared checkout never is", () => {
		const entries = [
			entry("handed", { sessionId: "sess-handed", departed: true }),
			entry("old", { sessionId: "sess-old", archived: true }),
			entry("twin", { sessionId: "sess-twin", workspace: { mode: "isolated", cwd: "/clones/old/checkout", repository: "tend", branch: "main" } }),
			entry("back", { sessionId: "sess-back", archived: true }),
			entry("alone", { sessionId: "sess-alone", archived: true }),
			entry("joined", { sessionId: "sess-joined", archived: true, workspace: { mode: "shared", cwd: "/shared/tend" } }),
		];
		const visible = new Set(["sess-back", "sess-twin"]);
		const inUse = entries.filter(cloneInUseOf(entries, held, visible)).map((each) => each.slot);
		expect(inUse).toEqual(["handed", "old", "twin", "back"]);
	});
});

describe("cleaning up with local work discarded", () => {
	test("the sweep takes every retained clone of an archived Worker, local work and all, and leaves one a session still works in — the roster read once", async () => {
		const retained = { at: "2026-09-16T00:00:00.000Z", reason: "The checkout contains changed, untracked, or ignored files.", fragment: "changed or untracked files" };
		const { lifecycle, discarded, roster, tend } = await standing([
			entry("old", { sessionId: "sess-old", archived: true, cloneRetention: retained }),
			entry("held", { sessionId: "sess-held", archived: true, cloneRetention: retained }),
			entry("gone", { sessionId: "sess-gone", archived: true }),
			entry("live", { sessionId: "sess-live" }),
		], ["/clones/held/checkout"]);
		const outcome = await lifecycle.cleanupClones(tend, [{ id: "sess-live", displayName: "live", alive: true }], undefined, { discardLocalWork: true });
		expect(outcome).toEqual({ removed: ["old"], retained: [{ workerId: "held", reason: "A session in another context still works in this clone." }] });
		expect(discarded).toEqual(["old"]);
		expect((await roster.entries()).find((each) => each.slot === "old")!.cloneRetention).toBeUndefined();
	});

	test("an archive of a Worker marked to discard takes its clone with the record, through the same hook", async () => {
		const { lifecycle, discarded, roster, tend } = await standing(
			[entry("a", { sessionId: "sess-a", discardClone: true })],
			[],
			(slot, discard) => (discard ? null : dirtyFor(slot)),
		);
		await lifecycle.remove(tend, { reason: "archive", session: { id: "sess-a", displayName: "a", alive: false } }, { sessions: [] });
		expect(discarded).toEqual(["a"]);
		const a = (await roster.entries()).find((each) => each.slot === "a")!;
		expect(a).toMatchObject({ archived: true });
		expect(a.cloneRetention).toBeUndefined();
		expect(a.discardClone).toBeUndefined();
	});
});

/* The naming controller reads only what a conversation said. A transcript of
   notes and thinking alone is never spoken, so the lane is left unnamed. */
describe("the naming controller", () => {
	test("leaves a conversation of only notes and thinking unnamed", async () => {
		let entries: any[] = [{
			slot: "slot-1", sessionId: "sess-1", role: "frontline", origin: { kind: "user" },
			supervisor: null, root: "slot-1", depth: 0, goal: "Keep the authored name", state: "running",
		}]
		const roster = {
			entries: async () => entries,
			mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => { const next = change(entries); entries = next.entries; return next.result },
			patch: async (slot: string, change: (entry: any) => any) => { entries = entries.map((entry) => entry.slot === slot ? change(entry) : entry) },
		}
		const named: string[] = []
		const renamed: unknown[] = []
		const sessions = new Proxy({
			rename: async (id: string, identity: unknown) => { renamed.push({ id, identity }) },
			transcript: async () => ({ items: [
				{ item: { role: "note", parts: [{ kind: "note", text: "compacted the middle", note: "compaction" }] } },
				{ item: { role: "agent", parts: [{ kind: "thinking", text: "private" }] } },
			] }),
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
		const tend = { sessions } as unknown as WorkerTend
		const delegation = createWorkerDelegation({
			roster: roster as never,
			cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
			workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
			namerFor: () => ({ name: async () => { named.push("called"); return "Never used" } }),
			now: () => "2026-09-18T00:00:00.000Z",
			policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS)),
		})
		await delegation.reconcile(tend, { sessions: [{ id: "sess-1", displayName: "Old", alive: true, conversation: { status: "idle", revision: 2, epoch: 1, pendingRequests: 0 } } as never] })
		expect(named).toEqual([])
		expect(renamed).toEqual([])
	});
});
