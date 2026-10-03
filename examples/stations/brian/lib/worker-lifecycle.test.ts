import { stationIoFixture } from "../testing/station-io";
/**
 * The clone a Worker leaves behind. An archive frees it unless it holds work
 * nothing else does; then it stays with the archived record — the record's
 * subtitle says why, on the Archive page where Restore and Delete are — and
 * goes when the record is deleted. There is no clone without a session.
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
import { createWorkerLifecycle } from "./worker-lifecycle";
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

const standing = async (entries: RosterEntry[], refuses: (slot: string, discard: boolean) => Error | null = () => null, releaseRefuses = false) => {
	const root = mkdtempSync(join(tmpdir(), "tend-lifecycle-"));
	garbage.push(root);
	const roster = createWorkerRoster({ root, catalog });
	await roster.mutate(() => ({ entries, result: undefined }));
	const onDisk = new Set(entries.map((each) => each.slot));
	const removed: string[] = [];
	const discarded: string[] = [];
	const renamed: Array<{ id: string; subtitle?: string | null }> = [];
	const order: string[] = [];
	const workspaces = {
		stopServices: async (slot: string) => { order.push(`stop ${slot}`); if (releaseRefuses) throw new Error("docker rm failed"); return [`stack-${slot}`]; },
		dropServiceData: async (projects: readonly string[]) => { order.push(`drop ${projects.join(" ")}`); },
		prepare: async ({ slot }: { slot: string }) => ({ checkout: `/clones/${slot}/checkout` }),
		remove: async (slot: string, options?: { discardLocalWork: true }) => {
			order.push(`remove ${slot}`);
			const discard = options?.discardLocalWork === true;
			const refusal = refuses(slot, discard);
			if (refusal !== null) throw refusal;
			removed.push(slot); onDisk.delete(slot);
			if (discard) discarded.push(slot);
		},
		list: async () => [...onDisk],
		size: async () => 1_503_238_553,
	} as unknown as ManagedWorkspaces;
	const asked: string[] = [];
	const lifecycle = createWorkerLifecycle({ now: () => "2026-10-02T12:00:00.000Z", roster, cleanup: createCleanupQueue({ root }), isolatedWorkspaces: () => workspaces, workspacesAt: (_tend, namespace) => { asked.push(namespace); return workspaces; }, catalog });
	const tend = {
		sessions: {
			archive: async () => {},
			rename: async (id: string, identity: { displayName: string; subtitle?: string | null }) => { renamed.push({ id, subtitle: identity.subtitle }); },
		},
	};
	return { roster, lifecycle, removed, discarded, renamed, order, tend, asked };
};

const gone = (id: string) => ({ id, displayName: id, alive: false });
const here = (id: string, subtitle?: string) => ({ id, displayName: id, alive: false, ...(subtitle === undefined ? {} : { subtitle }) });
const dirtyFor = (slot: string) => new WorkspacePreservedError({ slot, checkout: `/clones/${slot}/checkout`, status: "preserved", reason: "The checkout contains changed or untracked files.", fragment: "changed or untracked files" });

describe("what a Worker started in its clone", () => {
	test("stops before the clone is touched, and its data goes with a clone the archive removes", async () => {
		const { lifecycle, order, roster, tend } = await standing([entry("done", { sessionId: "sess-done" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-done") }, { sessions: [here("sess-done")] });
		expect(order).toEqual(["stop done", "remove done", "drop stack-done"]);
		expect((await roster.entries())[0]!.serviceData).toBeUndefined();
	});

	test("a clone the archive keeps keeps its data too, recorded on the record; restore clears the record and a delete drops what it recorded", async () => {
		const kept = await standing([entry("kept", { sessionId: "sess-kept" })], (slot, discard) => (discard ? null : dirtyFor(slot)));
		await kept.lifecycle.remove(kept.tend, { reason: "archive", session: here("sess-kept") }, { sessions: [here("sess-kept")] });
		expect(kept.order).toEqual(["stop kept", "remove kept"]);
		expect((await kept.roster.entries())[0]).toMatchObject({ archived: true, serviceData: ["stack-kept"] });

		await kept.lifecycle.remove(kept.tend, { reason: "delete", session: gone("sess-kept") }, { sessions: [] });
		expect(kept.order.slice(2)).toEqual(["stop kept", "drop stack-kept", "remove kept"]);
		expect((await kept.roster.entries())[0]!.serviceData).toBeUndefined();

		const restored = await standing([entry("back", { sessionId: "sess-old", archived: true, serviceData: ["stack-back"] })]);
		await restored.lifecycle.restore(restored.tend, { id: "sess-old", displayName: "back" });
		expect((await restored.roster.entries())[0]!.serviceData).toBeUndefined();
	});

	test("a teardown that fails refuses the archive, so the Worker stays and the archive can be retried; a delete still goes", async () => {
		const archived = await standing([entry("done", { sessionId: "sess-done" })], () => null, true);
		await expect(archived.lifecycle.remove(archived.tend, { reason: "archive", session: here("sess-done") }, { sessions: [here("sess-done")] })).rejects.toThrow("docker rm failed");
		expect(archived.removed).toEqual([]);
		const deleted = await standing([entry("old", { sessionId: "sess-old", archived: true })], () => null, true);
		await deleted.lifecycle.remove(deleted.tend, { reason: "delete", session: gone("sess-old") }, { sessions: [] });
		expect(deleted.discarded).toEqual(["old"]);
	});

	test("a shared checkout is never torn down: other Workers stand in it", async () => {
		const { lifecycle, order, tend } = await standing([entry("joined", { sessionId: "sess-joined", workspace: { mode: "shared", cwd: "/shared/tend" } })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-joined") }, { sessions: [here("sess-joined")] });
		expect(order).toEqual([]);
	});
});

describe("archiving a Worker", () => {
	test("frees a clone that holds nothing of its own, and leaves the record's subtitle alone", async () => {
		const { lifecycle, removed, renamed, roster, tend } = await standing([entry("done", { sessionId: "sess-done" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-done") }, { sessions: [here("sess-done")] });
		expect(removed).toEqual(["done"]);
		expect(renamed).toEqual([]);
		expect((await roster.entries())[0]).toMatchObject({ archived: true });
		expect((await roster.entries())[0]!.cloneRetention).toBeUndefined();
	});

	test("keeps a clone with work of its own on the archived record, and the record's subtitle says why", async () => {
		const { lifecycle, removed, renamed, roster, tend } = await standing([entry("kept", { sessionId: "sess-kept" })], (slot) => dirtyFor(slot));
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-kept") }, { sessions: [here("sess-kept")] });
		expect(removed).toEqual([]);
		expect(renamed).toEqual([{ id: "sess-kept", subtitle: "Clone kept · 1.4 GB · changed or untracked files" }]);
		expect((await roster.entries())[0]!.cloneRetention).toMatchObject({ reason: "The checkout contains changed or untracked files.", fragment: "changed or untracked files" });
	});

	test("a removal that fails for any other reason reads as could not verify", async () => {
		const { lifecycle, renamed, roster, tend } = await standing([entry("odd", { sessionId: "sess-odd" })], () => new Error("disk went away"));
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-odd") }, { sessions: [here("sess-odd")] });
		expect((await roster.entries())[0]!.cloneRetention).toMatchObject({ reason: "Could not verify the checkout: disk went away", fragment: "could not verify" });
		expect(renamed).toEqual([{ id: "sess-odd", subtitle: "Clone kept · 1.4 GB · could not verify" }]);
	});

	test("a Worker that moved to another station keeps its clone the same way, but only its owner may rename it", async () => {
		const { lifecycle, renamed, roster, tend } = await standing([entry("handed", { sessionId: "sess-handed", departed: true })], (slot) => dirtyFor(slot));
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-handed") }, { sessions: [] });
		expect(renamed).toEqual([]);
		expect((await roster.entries())[0]!.cloneRetention).toMatchObject({ fragment: "changed or untracked files" });
	});

	test("restored, the Worker is back with its clone and its goal is its subtitle again", async () => {
		const { lifecycle, renamed, roster, tend } = await standing([entry("kept", { sessionId: "sess-kept", goal: "Fix the wheel" })]);
		await lifecycle.reconcileCleanup(tend, [here("sess-kept", "Clone kept · 1.4 GB · changed or untracked files"), here("sess-other", "Reading the changelog")], await roster.entries());
		expect(renamed).toEqual([{ id: "sess-kept", subtitle: "Fix the wheel" }]);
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
			(slot, discard) => (discard ? null : dirtyFor(slot)),
		);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-kept") }, { sessions: [] });
		expect(discarded).toEqual(["kept"]);
		const kept = (await roster.entries()).find((each) => each.slot === "kept")!;
		expect(kept.archived).toBe(true);
		expect(kept.cloneRetention).toBeUndefined();
	});

	test("a removal that fails records why and still lets the record go", async () => {
		const { lifecycle, roster, tend } = await standing(
			[entry("odd", { sessionId: "sess-odd", archived: true })],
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

describe("a clone one record took over from another (ADR 2026-10-01, one owner per clone)", () => {
	const inherited = (slot: string, over: Partial<RosterEntry>) => entry(slot, {
		workspace: { mode: "inherited", cwd: "/clones/w1/checkout", repository: "tend", branch: "main", clone: { namespace: "workers-ns", slot: "w1" } },
		...over,
	});

	test("is reclaimed where it lives when its owner is archived, what was started in it stopped first", async () => {
		const { lifecycle, order, asked, roster, tend } = await standing([inherited("p1", { sessionId: "sess-p" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-p") }, { sessions: [here("sess-p")] });
		expect(order).toEqual(["stop w1", "remove w1", "drop stack-w1"]);
		expect(new Set(asked)).toEqual(new Set(["workers-ns"]));
		expect((await roster.entries())[0]!.archived).toBe(true);
	});

	test("goes with its owner's deleted record, local work included", async () => {
		const { lifecycle, discarded, tend } = await standing([inherited("p1", { sessionId: "sess-p", archived: true })], (slot, discard) => (discard ? null : dirtyFor(slot)));
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-p") }, { sessions: [] });
		expect(discarded).toEqual(["w1"]);
	});

	test("is provisioned again where it lives when its owner is restored", async () => {
		const { lifecycle, asked, roster, tend } = await standing([inherited("p1", { sessionId: "sess-p", archived: true })]);
		await lifecycle.restore(tend, { id: "sess-p", displayName: "sess-p" });
		expect(new Set(asked)).toEqual(new Set(["workers-ns"]));
		expect((await roster.entries())[0]!.archived).toBeUndefined();
	});

	test("the record that handed its clone over owns none: its archive and its delete leave the clone be", async () => {
		const { lifecycle, order, removed, tend } = await standing([entry("w1", { sessionId: "sess-w", workspace: { mode: "shared", cwd: "/clones/w1/checkout" } })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-w") }, { sessions: [] });
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-w") }, { sessions: [] });
		expect(order).toEqual([]);
		expect(removed).toEqual([]);
	});
});

describe("a New worker draft", () => {
	test("archived keeps a clone that holds work, as any Worker's archive does", async () => {
		const { lifecycle, discarded, roster, tend } = await standing(
			[entry("d", { sessionId: "sess-d", provisional: true })],
			(slot, discard) => (discard ? null : dirtyFor(slot)),
		);
		await lifecycle.remove(tend, { reason: "archive", session: { id: "sess-d", displayName: "worker:d · New worker", alive: false } }, { sessions: [] });
		expect(discarded).toEqual([]);
		expect((await roster.entries()).find((each) => each.slot === "d")!.cloneRetention?.fragment).toBe("changed or untracked files");
	});

	test("deleted takes its clone, local work and all", async () => {
		const { lifecycle, discarded, tend } = await standing([entry("d", { sessionId: "sess-d", provisional: true })]);
		await lifecycle.remove(tend, { reason: "delete", session: { id: "sess-d", displayName: "worker:d · New worker", alive: true } }, { sessions: [] });
		expect(discarded).toEqual(["d"]);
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
			workspacesAt: () => new Proxy({ list: async () => [] }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
			settleHandovers: async () => {},
			namerFor: () => ({ name: async () => { named.push("called"); return "Never used" } }),
			now: () => "2026-09-18T00:00:00.000Z",
			policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)),
		})
		await delegation.reconcile(tend, { sessions: [{ id: "sess-1", displayName: "Old", alive: true, conversation: { status: "idle", revision: 2, epoch: 1, pendingRequests: 0 } } as never] })
		expect(named).toEqual([])
		expect(renamed).toEqual([])
	});
});
