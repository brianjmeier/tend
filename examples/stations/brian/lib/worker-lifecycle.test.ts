import { NO_FALLBACKS } from "./provider-retry"
import { memoryPendingPrograms } from "./pending-programs";
import { stationIoFixture } from "../testing/station-io";

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EXAMPLE_WORKFLOW_SETTINGS } from "../example-settings";
import { WorkspacePreservedError, type ManagedWorkspaces } from "./managed-workspaces";
import { repositoriesOf } from "./managed-repositories";
import { admissionPolicyOf } from "./profile-workers";
import { createWorkerDelegation, type WorkerTend } from "./worker-delegation";
import { HOUR } from "../../../../packages/protocol/src/test-clock";
import { deterministicSlot } from "./managed-workspaces";
import { createWorkerLifecycle, type LifecycleSession } from "./worker-lifecycle";
import { createCleanupQueue, createWorkerRoster, type RosterEntry } from "./worker-roster";
import { createWorkflowProfile } from "./workflow-profile";
const SAME_NAMED_STATIONS = { backlog: "backlog", fixers: "fixers", reviewers: "reviewers", retrospective: "retrospective", upkeep: "upkeep" }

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

const standing = async (entries: RosterEntry[], refuses: (slot: string, discard: boolean) => Error | null = () => null, releaseRefuses = false, elsewhere: readonly string[] = [], beside: { orphans?: readonly string[]; peers?: readonly RosterEntry[] | Error; idleClones?: "reclaim" | "leave"; mailboxes?: Map<string, boolean[]> } = {}) => {
	const fixture = stationIoFixture();
	const root = mkdtempSync(join(tmpdir(), "tend-lifecycle-"));
	garbage.push(root);
	const roster = createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } });
	await roster.mutate(() => ({ entries, result: undefined }));
	const onDisk = new Set([...entries.map((each) => each.slot), ...(beside.orphans ?? [])]);
	const removed: string[] = [];
	const discarded: string[] = [];
	const renamed: Array<{ id: string; subtitle?: string | null }> = [];
	const order: string[] = [];
	const holding: Array<{ reached(): void; gate: Promise<void> }> = [];
	const holdNextRemoval = () => {
		const reached = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		holding.push({ reached: reached.resolve, gate: gate.promise });
		return { reached: reached.promise, release: gate.resolve };
	};
	const preparing: Array<{ reached(): void; gate: Promise<void> }> = [];
	const holdNextPrepare = () => {
		const reached = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		preparing.push({ reached: reached.resolve, gate: gate.promise });
		return { reached: reached.promise, release: gate.resolve };
	};
	const prepareFailures: Error[] = [];
	const workspaces = {
		stopServices: async (slot: string) => { order.push(`stop ${slot}`); if (releaseRefuses) throw new Error("docker rm failed"); return [`stack-${slot}`]; },
		dropServiceData: async (projects: readonly string[]) => { order.push(`drop ${projects.join(" ")}`); },
		prepare: async ({ slot }: { slot: string }) => {
			order.push(`prepare ${slot}`);
			const held = preparing.shift();
			if (held !== undefined) {
				held.reached();
				await held.gate;
			}
			const failure = prepareFailures.shift();
			if (failure !== undefined) throw failure;
			onDisk.add(slot);
			return { checkout: `/clones/${slot}/checkout` };
		},
		remove: async (slot: string, options?: { discardLocalWork: true }) => {
			order.push(`remove ${slot}`);
			const held = holding.shift();
			if (held !== undefined) {
				held.reached();
				await held.gate;
			}
			const discard = options?.discardLocalWork === true;
			const refusal = refuses(slot, discard);
			if (refusal !== null) throw refusal;
			removed.push(slot); onDisk.delete(slot);
			if (discard) discarded.push(slot);
		},
		list: async () => [...onDisk],
	} as unknown as ManagedWorkspaces;
	const asked: string[] = [];
	const sessionsArchived: string[] = [];
	const lifecycle = createWorkerLifecycle({ now: () => new Date(fixture.clock.now()).toISOString(), roster, cleanup: createCleanupQueue({ root, warn: () => {} }), isolatedWorkspaces: () => workspaces, workspacesAt: (_tend, namespace) => { asked.push(namespace); return workspaces; }, catalog, peerEntries: async () => { if (beside.peers instanceof Error) throw beside.peers; return beside.peers ?? []; }, idleClones: beside.idleClones ?? "reclaim" });
	const managed = new Set<Promise<unknown>>();
	const teardowns: Array<() => void | Promise<void>> = [];
	const tend = {
		manage: <T>(start: () => { result: Promise<T>; teardown(): void | Promise<void> }): Promise<T> => {
			const { result, teardown } = start();
			teardowns.push(teardown);
			managed.add(result);
			void result.finally(() => managed.delete(result)).catch(() => {});
			return result;
		},
		sessions: {
			archive: async (id: string) => { sessionsArchived.push(id); },
			delete: async () => {},
			await: async ({ session }: { session: { id: string; until: "resting" | "gone" } }) => (elsewhere.includes(session.id) ? { kind: "timeout" as const } : { kind: "session" as const, state: "gone" as const }),
			identity: async (id: string) => ({ identityRevision: 0, displayName: id, subtitle: null, refs: [] }),
			rename: async (id: string, identity: { displayName: string; subtitle?: string | null }) => { renamed.push({ id, subtitle: identity.subtitle }); },
			...(beside.mailboxes === undefined ? {} : { messages: async ({ id, afterRevision = 0 }: { id: string; afterRevision?: number }) => {
				const page = (beside.mailboxes!.get(id) ?? []).map((spoken, index) => ({ revision: index + 1, spoken })).filter((message) => message.revision > afterRevision).slice(0, 2);
				return { messages: page, nextRevision: page.at(-1)?.revision ?? afterRevision };
			} }),
		},
	};
	const settled = async () => { while (managed.size > 0) await Promise.allSettled([...managed]); };
	const retire = () => Promise.all(teardowns.splice(0).map((teardown) => teardown()));
	const cleanedUp = async (onBoard: LifecycleSession[] = []) => {
		await lifecycle.reconcileCleanup(tend, onBoard, await roster.entries());
		await settled();
		await lifecycle.reconcileCleanup(tend, onBoard, await roster.entries());
		await settled();
		return lifecycle.cleanupFailures();
	};
	return { roster, lifecycle, removed, discarded, renamed, order, tend, asked, cleanedUp, settled, retire, holdNextRemoval, holdNextPrepare, prepareFailures, clock: fixture.clock, sessionsArchived, onDisk };
};

const gone = (id: string) => ({ id, displayName: id, alive: false });
const here = (id: string, subtitle?: string) => ({ id, displayName: id, alive: false, ...(subtitle === undefined ? {} : { subtitle }) });
const ended = (id: string): LifecycleSession => ({ id, displayName: id, alive: false, conversation: { program: "claude-code", status: "exited", revision: 1, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } });
const endedIn = (id: string, epoch: number): LifecycleSession => ({ id, displayName: id, alive: false, conversation: { program: "claude-code", status: "exited", revision: 1, epoch, pendingRequests: 0, asks: { waiting: 0, open: 0 } } });
const working = (id: string): LifecycleSession => ({ id, displayName: id, alive: true, conversation: { program: "claude-code", status: "running", revision: 2, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } } });
const committedFor = (slot: string) => new WorkspacePreservedError({ slot, checkout: `/clones/${slot}/checkout`, status: "preserved", reason: "Local commits or stashes are not covered by the recorded origin refs.", fragment: "local commits outside origin" });
const dirtyFor = (slot: string) => new WorkspacePreservedError({ slot, checkout: `/clones/${slot}/checkout`, status: "preserved", reason: "The checkout contains changed or untracked files.", fragment: "changed or untracked files" });

describe("what a Worker started in its clone", () => {
	test("stops before the clone is touched, and its data goes with a clone the archive removes", async () => {
		const { lifecycle, order, roster, tend, cleanedUp } = await standing([entry("done", { sessionId: "sess-done" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-done") }, { sessions: [here("sess-done")] });
		await cleanedUp();
		expect(order).toEqual(["stop done", "remove done", "drop stack-done"]);
		expect((await roster.entries())[0]!.serviceData).toBeUndefined();
	});

	test("a clone the archive keeps keeps its data too, recorded on the record; restore clears the record and a delete drops what it recorded", async () => {
		const kept = await standing([entry("kept", { sessionId: "sess-kept" })], (slot, discard) => (discard ? null : dirtyFor(slot)));
		await kept.lifecycle.remove(kept.tend, { reason: "archive", session: here("sess-kept") }, { sessions: [here("sess-kept")] });
		await kept.cleanedUp();
		expect(kept.order).toEqual(["stop kept", "remove kept"]);
		expect((await kept.roster.entries())[0]).toMatchObject({ archived: true, serviceData: ["stack-kept"] });

		await kept.lifecycle.remove(kept.tend, { reason: "delete", session: gone("sess-kept") }, { sessions: [] });
		await kept.cleanedUp();
		expect(kept.order.slice(2)).toEqual(["stop kept", "drop stack-kept", "remove kept"]);
		expect((await kept.roster.entries())[0]!.serviceData).toBeUndefined();

		const restored = await standing([entry("back", { sessionId: "sess-old", archived: true, serviceData: ["stack-back"] })]);
		await restored.lifecycle.restore(restored.tend, { id: "sess-old", displayName: "back" });
		expect((await restored.roster.entries())[0]!.serviceData).toBeUndefined();
	});

	test("a teardown the background run fails on is named as soon as the run records it, without waiting for another pass", async () => {
		const archived = await standing([entry("done", { sessionId: "sess-done" })], () => null, true);
		await archived.lifecycle.remove(archived.tend, { reason: "archive", session: here("sess-done") }, { sessions: [here("sess-done")] });
		await archived.lifecycle.reconcileCleanup(archived.tend, [], await archived.roster.entries());
		await archived.settled();
		expect(archived.lifecycle.cleanupFailures()).toEqual([{ slot: "done", message: "docker rm failed" }]);
	});

	test("a teardown that fails leaves the clone where it is and names the failure, and the next pass tries again; a delete still goes", async () => {
		const archived = await standing([entry("done", { sessionId: "sess-done" })], () => null, true);
		await archived.lifecycle.remove(archived.tend, { reason: "archive", session: here("sess-done") }, { sessions: [here("sess-done")] });
		expect(await archived.cleanedUp()).toEqual([{ slot: "done", message: "docker rm failed" }]);
		expect(archived.removed).toEqual([]);
		expect(archived.order).toEqual(["stop done", "stop done"]);
		const deleted = await standing([entry("old", { sessionId: "sess-old", archived: true })], () => null, true);
		await deleted.lifecycle.remove(deleted.tend, { reason: "delete", session: gone("sess-old") }, { sessions: [] });
		await deleted.cleanedUp();
		expect(deleted.discarded).toEqual(["old"]);
	});

	test("the archive hook answers before the clone is touched, and the clone waits for its session to leave the board", async () => {
		const { lifecycle, order, roster, tend, cleanedUp } = await standing([entry("done", { sessionId: "sess-done" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-done") }, { sessions: [here("sess-done")] });
		expect(order).toEqual([]);
		expect((await roster.entries())[0]!.archived).toBe(true);
		await cleanedUp([here("sess-done")]);
		expect(order).toEqual([]);
		await cleanedUp();
		expect(order).toEqual(["stop done", "remove done", "drop stack-done"]);
	});

	test("a shared checkout is never torn down: other Workers stand in it", async () => {
		const { lifecycle, order, tend } = await standing([entry("joined", { sessionId: "sess-joined", workspace: { mode: "shared", cwd: "/shared/tend" } })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-joined") }, { sessions: [here("sess-joined")] });
		expect(order).toEqual([]);
	});
});

describe("a Worker whose session left the station without an archive", () => {
	test("has its clone reclaimed once the daemon has its session nowhere, kept if it holds local work", async () => {
		const clean = await standing([entry("lost", { sessionId: "sess-lost", departed: true })]);
		await clean.cleanedUp();
		expect(clean.removed).toEqual(["lost"]);
		expect((await clean.roster.entries())[0]!.archived).toBe(true);

		const dirty = await standing([entry("lost", { sessionId: "sess-lost", departed: true })], (slot, discard) => (discard ? null : dirtyFor(slot)));
		await dirty.cleanedUp();
		expect(dirty.removed).toEqual([]);
		expect((await dirty.roster.entries())[0]).toMatchObject({ archived: true, cloneRetention: expect.anything() });
	});

	test("keeps its clone untouched when its session moved to another station", async () => {
		const { order, roster, cleanedUp } = await standing([entry("moved", { sessionId: "sess-moved", departed: true })], () => null, false, ["sess-moved"]);
		await cleanedUp();
		expect(order).toEqual([]);
		expect((await roster.entries())[0]!.archived).toBeUndefined();
	});
});

describe("a Worker whose session ended on the board and was never archived", () => {
	test("keeps its clone through the first day; after it, a clean clone goes and the session stays where it is", async () => {
		const { removed, roster, clock, sessionsArchived, cleanedUp } = await standing([entry("idle", { sessionId: "sess-idle" })]);
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(23 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual([]);
		await clock.advance(2 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual(["idle"]);
		expect(sessionsArchived).toEqual([]);
		const [freed] = await roster.entries();
		expect(freed!.cloneRetention).toBeUndefined();
		expect(freed!.archived).toBeUndefined();
		expect(freed!.cloneReleasedAt).toBe(new Date(clock.now()).toISOString());
		await clock.advance(HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual(["idle"]);
		expect((await roster.entries())[0]!.archived).toBeUndefined();
	});

	test("an archive asked for after its clone was freed archives it, touching no clone", async () => {
		const { removed, roster, clock, cleanedUp, lifecycle, tend } = await standing([entry("idle", { sessionId: "sess-idle" })]);
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		await lifecycle.remove(tend, { reason: "archive", session: ended("sess-idle") }, { sessions: [] });
		await cleanedUp([]);
		expect(removed).toEqual(["idle"]);
		expect((await roster.entries())[0]!.archived).toBe(true);
	});

	test("a conversation that restarts and ends again starts the day over from its new end", async () => {
		const { removed, roster, clock, cleanedUp } = await standing([entry("idle", { sessionId: "sess-idle" })]);
		await cleanedUp([ended("sess-idle")]);
		const firstEnd = (await roster.entries())[0]!.endedAt;
		await clock.advance(20 * HOUR);
		await cleanedUp([endedIn("sess-idle", 2)]);
		const [again] = await roster.entries();
		expect(again!.endedAt).not.toBe(firstEnd);
		expect(again!.endedAt).toBe(new Date(clock.now()).toISOString());
		await clock.advance(5 * HOUR);
		await cleanedUp([endedIn("sess-idle", 2)]);
		expect(removed).toEqual([]);
	});

	test("a conversation restarted since it ended clears the end on the next pass and is not idle", async () => {
		const { removed, roster, clock, cleanedUp, lifecycle, tend } = await standing([entry("idle", { sessionId: "sess-idle" })]);
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await lifecycle.reconcileCleanup(tend, [endedIn("sess-idle", 2)], await roster.entries());
		expect((await roster.entries())[0]!.endedAt).toBeUndefined();
		expect(removed).toEqual([]);
	});

	test("a clone with local commits stays after the day, saying so", async () => {
		const { removed, roster, clock, cleanedUp } = await standing([entry("idle", { sessionId: "sess-idle" })], (slot) => committedFor(slot));
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual([]);
		expect((await roster.entries())[0]!.cloneRetention).toMatchObject({ fragment: "local commits outside origin" });
		expect((await roster.entries())[0]!.archived).toBeUndefined();
	});

	test("a session that comes back to work after its clone was freed is a Worker again: its record is live and its clone is prepared again", async () => {
		const { removed, order, roster, clock, cleanedUp, settled } = await standing([entry("idle", { sessionId: "sess-idle" })]);
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual(["idle"]);
		expect((await roster.entries())[0]!.archived).toBeUndefined();
		await cleanedUp([working("sess-idle")]);
		await settled();
		expect(order).toContain("prepare idle");
		const [back] = await roster.entries();
		expect(back!.archived).toBeUndefined();
		expect(back!.endedAt).toBeUndefined();
		expect(back!.sessionId).toBe("sess-idle");
	});

	test("a session still resting on the board after its clone was freed is restored onto a fresh clone at the path it launched in, before it revives", async () => {
		const { removed, order, roster, clock, cleanedUp, lifecycle, tend, onDisk } = await standing([entry("idle", { sessionId: "sess-idle" })]);
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual(["idle"]);
		expect(onDisk.has("idle")).toBe(false);
		const launchedIn = (await roster.entries())[0]!.workspace;

		await lifecycle.restore(tend, { id: "sess-idle", displayName: "sess-idle" });
		await lifecycle.preparing(tend, "sess-idle");

		expect(order.filter((step) => step.startsWith("prepare"))).toEqual(["prepare idle"]);
		expect(onDisk.has("idle")).toBe(true);
		const [back] = await roster.entries();
		expect(back!.archived).toBeUndefined();
		expect(back!.endedAt).toBeUndefined();
		expect(back!.sessionId).toBe("sess-idle");
		expect(back!.workspace).toEqual(launchedIn);
		expect(launchedIn).toMatchObject({ cwd: "/clones/idle/checkout" });
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual(["idle"]);
	});

	test("a session that comes back to work while its kept clone stayed is a Worker again, and the kept note goes", async () => {
		const { roster, clock, cleanedUp, settled } = await standing([entry("idle", { sessionId: "sess-idle" })], (slot) => dirtyFor(slot));
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect((await roster.entries())[0]!.archived).toBeUndefined();
		expect((await roster.entries())[0]!.cloneRetention).toMatchObject({ fragment: "changed or untracked files" });
		await cleanedUp([working("sess-idle")]);
		await settled();
		const [back] = await roster.entries();
		expect(back!.archived).toBeUndefined();
		expect(back!.cloneRetention).toBeUndefined();
	});

	test("a Worker archived while it was off the board, without ever ending, is a Worker again once its session is back at work, whatever the station does with idle clones", async () => {
		for (const idleClones of ["reclaim", "leave"] as const) {
			const { roster, cleanedUp, settled } = await standing([entry("away", { sessionId: "sess-away", departed: true })], (slot) => dirtyFor(slot), false, [], { idleClones });
			await cleanedUp([]);
			expect((await roster.entries())[0]).toMatchObject({ archived: true, cloneRetention: expect.anything() });
			expect((await roster.entries())[0]!.endedAt).toBeUndefined();
			await cleanedUp([working("sess-away")]);
			await settled();
			const [back] = await roster.entries();
			expect(back!.archived).toBeUndefined();
			expect(back!.cloneRetention).toBeUndefined();
			expect(back!.sessionId).toBe("sess-away");
		}
	});

	test("an archived Worker whose session is not on the board, or is still ended, stays archived", async () => {
		const { roster, cleanedUp } = await standing([entry("idle", { sessionId: "sess-idle", archived: true, endedAt: "2026-10-26T17:09:13.220Z" })]);
		await cleanedUp([ended("sess-idle")]);
		await cleanedUp([]);
		expect((await roster.entries())[0]!.archived).toBe(true);
	});

	test("a session that comes back to work starts the day over", async () => {
		const { removed, clock, cleanedUp } = await standing([entry("idle", { sessionId: "sess-idle" })]);
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(20 * HOUR);
		await cleanedUp([working("sess-idle")]);
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(5 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual([]);
	});

	test("a clone whose session still has mail queued is kept on that pass, and goes once the mail is spoken", async () => {
		const mailboxes = new Map([["sess-idle", [true, true, true, false]]]);
		const { removed, clock, cleanedUp } = await standing([entry("idle", { sessionId: "sess-idle" })], () => null, false, [], { mailboxes });
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual([]);
		mailboxes.set("sess-idle", [true, true, true, true]);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual(["idle"]);
	});

	test("against a tend that cannot read a mailbox, an idle clone goes after the day as before", async () => {
		const { removed, clock, cleanedUp, tend } = await standing([entry("idle", { sessionId: "sess-idle" })]);
		expect("messages" in tend.sessions).toBe(false);
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual(["idle"]);
	});

	test("a station that leaves idle clones to its own sweep keeps them", async () => {
		const { removed, clock, cleanedUp } = await standing([entry("idle", { sessionId: "sess-idle" })], () => null, false, [], { idleClones: "leave" });
		await cleanedUp([ended("sess-idle")]);
		await clock.advance(25 * HOUR);
		await cleanedUp([ended("sess-idle")]);
		expect(removed).toEqual([]);
	});
});

describe("a clone no record names", () => {
	const orphan = "00000000-0000-4000-8000-000000000001";
	const worked = "00000000-0000-4000-8000-000000000002";
	const peers = "00000000-0000-4000-8000-000000000003";
	const lead = deterministicSlot("workers:lead");

	test("is removed when clean; one with work of its own stays and says why; a station's own clone and a peer's are never touched", async () => {
		const { removed, order, lifecycle, cleanedUp } = await standing(
			[entry("named", { sessionId: "sess-named" })],
			(slot) => (slot === worked ? dirtyFor(slot) : null),
			false,
			[],
			{ orphans: [orphan, worked, peers, lead], peers: [entry("peer", { sessionId: "sess-peer", workspace: { mode: "inherited", cwd: `/clones/${peers}/checkout`, repository: "tend", branch: "main", clone: { namespace: "workers-workers", slot: peers } } })] },
		);
		await cleanedUp([working("sess-named")]);
		expect(removed).toEqual([orphan]);
		expect(order).not.toContain(`remove ${peers}`);
		expect(order).not.toContain(`remove ${lead}`);
		expect(order).not.toContain("remove named");
		expect(lifecycle.cleanupFailures()).toEqual([{ slot: worked, message: "Clone kept · changed or untracked files" }]);
	});

	test("is left alone while a peer's records cannot be read: one of them may stand in it", async () => {
		const { order, cleanedUp } = await standing([], () => null, false, [], { orphans: [orphan], peers: new Error("roster unreadable") });
		await cleanedUp();
		expect(order).toEqual([]);
	});
});

describe("the background teardown meeting the hooks", () => {
	test("a Worker restored while its clone is being torn down waits for it, comes back on a fresh clone and stays restored", async () => {
		const { lifecycle, order, roster, tend, settled, holdNextRemoval } = await standing([entry("a", { sessionId: "sess-a" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-a") }, { sessions: [here("sess-a")] });
		const { reached, release } = holdNextRemoval();
		await lifecycle.reconcileCleanup(tend, [], await roster.entries());
		await reached;
		const restoring = lifecycle.restore(tend, { id: "sess-a", displayName: "sess-a" });
		release();
		await restoring;
		await settled();
		expect(order).toEqual(["stop a", "remove a", "drop stack-a", "prepare a"]);
		const restored = (await roster.entries())[0]!;
		expect(restored.archived).toBeUndefined();
		await lifecycle.reconcileCleanup(tend, [here("sess-a")], await roster.entries());
		expect(lifecycle.cleanupFailures()).toEqual([]);
		await settled();
		expect(order.at(-1)).toBe("prepare a");
	});

	test("a delete that lands while the archive's teardown runs still takes the clone the archive kept", async () => {
		const { lifecycle, discarded, roster, tend, settled, cleanedUp, holdNextRemoval } = await standing(
			[entry("k", { sessionId: "sess-k" })],
			(slot, discard) => (discard ? null : dirtyFor(slot)),
		);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-k") }, { sessions: [here("sess-k")] });
		const { reached, release } = holdNextRemoval();
		await lifecycle.reconcileCleanup(tend, [], await roster.entries());
		await reached;
		const deleting = lifecycle.remove(tend, { reason: "delete", session: gone("sess-k") }, { sessions: [] });
		release();
		await deleting;
		await settled();
		await cleanedUp();
		expect(discarded).toEqual(["k"]);
	});

	test("deletes that arrive together wait only for their own clone in hand, and every clone goes", async () => {
		const { lifecycle, discarded, roster, tend, settled, cleanedUp, holdNextRemoval } = await standing(
			[entry("a", { sessionId: "sess-a" }), entry("b", { sessionId: "sess-b" })],
			(slot, discard) => (discard ? null : dirtyFor(slot)),
		);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-a") }, { sessions: [] });
		const { reached, release } = holdNextRemoval();
		await lifecycle.reconcileCleanup(tend, [], await roster.entries());
		await reached;
		let aDeleted = false;
		const deletingA = lifecycle.remove(tend, { reason: "delete", session: gone("sess-a") }, { sessions: [] }).then(() => { aDeleted = true; });
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-b") }, { sessions: [] });
		expect(aDeleted).toBe(false);
		release();
		await deletingA;
		await settled();
		await cleanedUp();
		expect([...discarded].sort()).toEqual(["a", "b"]);
	});

	test("a Worker that leaves the board while the run is busy is torn down in that same run", async () => {
		const { lifecycle, removed, roster, tend, settled, holdNextRemoval } = await standing([entry("a", { sessionId: "sess-a" }), entry("b", { sessionId: "sess-b" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-a") }, { sessions: [here("sess-a"), here("sess-b")] });
		const { reached, release } = holdNextRemoval();
		await lifecycle.reconcileCleanup(tend, [here("sess-b")], await roster.entries());
		await reached;
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-b") }, { sessions: [here("sess-b")] });
		await lifecycle.reconcileCleanup(tend, [], await roster.entries());
		release();
		await settled();
		expect(removed).toEqual(["a", "b"]);
	});

	test("a station that stops waits for the clone in hand and touches no other", async () => {
		const { lifecycle, removed, roster, tend, retire, settled, holdNextRemoval } = await standing([entry("a", { sessionId: "sess-a" }), entry("b", { sessionId: "sess-b" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-a") }, { sessions: [] });
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-b") }, { sessions: [] });
		const { reached, release } = holdNextRemoval();
		await lifecycle.reconcileCleanup(tend, [], await roster.entries());
		await reached;
		let stopped = false;
		const stopping = retire().then(() => { stopped = true; });
		for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
		expect(stopped).toBe(false);
		release();
		await stopping;
		await settled();
		expect(removed).toEqual(["a"]);
	});
});

describe("archiving a Worker", () => {
	test("frees a clone that holds nothing of its own, and leaves the record's subtitle alone", async () => {
		const { lifecycle, removed, renamed, roster, tend, cleanedUp } = await standing([entry("done", { sessionId: "sess-done" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-done") }, { sessions: [here("sess-done")] });
		await cleanedUp();
		expect(removed).toEqual(["done"]);
		expect(renamed).toEqual([]);
		expect((await roster.entries())[0]).toMatchObject({ archived: true });
		expect((await roster.entries())[0]!.cloneRetention).toBeUndefined();
	});

	test("keeps a clone with work of its own on the archived record, which says why", async () => {
		const { lifecycle, removed, renamed, roster, tend, cleanedUp } = await standing([entry("kept", { sessionId: "sess-kept" })], (slot) => dirtyFor(slot));
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-kept") }, { sessions: [here("sess-kept")] });
		await cleanedUp();
		expect(removed).toEqual([]);
		expect(renamed).toEqual([]);
		expect((await roster.entries())[0]!.cloneRetention).toMatchObject({ reason: "The checkout contains changed or untracked files.", fragment: "changed or untracked files" });
	});

	test("a removal that fails for any other reason reads as could not verify", async () => {
		const { lifecycle, roster, tend, cleanedUp } = await standing([entry("odd", { sessionId: "sess-odd" })], () => new Error("disk went away"));
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-odd") }, { sessions: [here("sess-odd")] });
		await cleanedUp();
		expect((await roster.entries())[0]!.cloneRetention).toMatchObject({ reason: "Could not verify the checkout: disk went away", fragment: "could not verify" });
	});

	test("a Worker that moved to another station keeps its clone the same way", async () => {
		const { lifecycle, renamed, roster, tend, cleanedUp } = await standing([entry("handed", { sessionId: "sess-handed", departed: true })], (slot) => dirtyFor(slot));
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-handed") }, { sessions: [] });
		await cleanedUp();
		expect(renamed).toEqual([]);
		expect((await roster.entries())[0]!.cloneRetention).toMatchObject({ fragment: "changed or untracked files" });
	});

	test("restored, the Worker is back with its clone and its goal is its subtitle again", async () => {
		const { lifecycle, renamed, roster, tend } = await standing([entry("kept", { sessionId: "sess-kept", goal: "Fix the wheel" })]);
		await lifecycle.reconcileCleanup(tend, [here("sess-kept", "Clone kept · 1.4 GB · changed or untracked files"), here("sess-other", "Reading the changelog")], await roster.entries());
		expect(renamed).toEqual([{ id: "sess-kept", subtitle: "Fix the wheel" }]);
	});
});

describe("a restore whose clone is slow to come back", () => {
	test("answers at once with the record restored; the clone comes after, and the follow-up waits for it", async () => {
		const { lifecycle, order, roster, tend, holdNextPrepare } = await standing([entry("slow", { sessionId: "sess-slow", archived: true })]);
		const { reached, release } = holdNextPrepare();
		await lifecycle.restore(tend, { id: "sess-slow", displayName: "sess-slow" });
		await reached;
		expect((await roster.entries())[0]!.archived).toBeUndefined();
		const steps: string[] = [];
		const waiting = lifecycle.preparing(tend, "sess-slow")!.then(() => { steps.push("ready"); });
		steps.push("restored");
		release();
		await waiting;
		expect(steps).toEqual(["restored", "ready"]);
		expect(order).toEqual(["prepare slow"]);
		expect(lifecycle.preparing(tend, "sess-slow")).toBeUndefined();
	});

	test("a clone that fails to come back says why to the follow-up waiting for it, and the next follow-up tries again", async () => {
		const { lifecycle, order, roster, tend, prepareFailures, holdNextPrepare } = await standing([entry("flaky", { sessionId: "sess-flaky", archived: true })]);
		prepareFailures.push(new Error("git clone timed out"));
		const { reached, release } = holdNextPrepare();
		await lifecycle.restore(tend, { id: "sess-flaky", displayName: "sess-flaky" });
		await reached;
		const waiting = lifecycle.preparing(tend, "sess-flaky")!;
		release();
		await expect(waiting).rejects.toThrow("git clone timed out");
		await lifecycle.preparing(tend, "sess-flaky");
		expect(order).toEqual(["prepare flaky", "prepare flaky"]);
		expect((await roster.entries())[0]).toMatchObject({ sessionId: "sess-flaky" });
		expect((await roster.entries())[0]!.archived).toBeUndefined();
		expect(lifecycle.preparing(tend, "sess-flaky")).toBeUndefined();
	});
});

describe("deleting the archived record", () => {
	test("takes the clone with it, local work included — a clone the ordinary reclaim would have kept is discarded, and the record settles", async () => {
		const { lifecycle, discarded, roster, tend, cleanedUp } = await standing(
			[entry("kept", { sessionId: "sess-kept", archived: true })],
			(slot, discard) => (discard ? null : dirtyFor(slot)),
		);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-kept") }, { sessions: [] });
		await cleanedUp();
		expect(discarded).toEqual(["kept"]);
		const kept = (await roster.entries()).find((each) => each.slot === "kept")!;
		expect(kept.archived).toBe(true);
		expect(kept.cloneRetention).toBeUndefined();
	});

	test("a removal that fails records why and still lets the record go", async () => {
		const { lifecycle, roster, tend, cleanedUp } = await standing(
			[entry("odd", { sessionId: "sess-odd", archived: true })],
			() => new Error("disk went away"),
		);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-odd") }, { sessions: [] });
		await cleanedUp();
		const odd = (await roster.entries()).find((each) => each.slot === "odd")!;
		expect(odd.archived).toBe(true);
		expect(odd.cloneRetention).toMatchObject({ reason: "Could not verify the checkout: disk went away", fragment: "could not verify" });
	});

	test("a record the archive hook never reached — departed, not marked archived — is discarded and settled like any other", async () => {
		const { lifecycle, discarded, roster, tend, cleanedUp } = await standing([entry("left", { sessionId: "sess-left", departed: true })]);
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-left") }, { sessions: [] });
		await cleanedUp();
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
		const { lifecycle, order, asked, roster, tend, cleanedUp } = await standing([inherited("p1", { sessionId: "sess-p" })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-p") }, { sessions: [here("sess-p")] });
		await cleanedUp();
		expect(order).toEqual(["stop w1", "remove w1", "drop stack-w1"]);
		expect(new Set(asked)).toEqual(new Set(["workers-ns"]));
		expect((await roster.entries())[0]!.archived).toBe(true);
	});

	test("goes with its owner's deleted record, local work included", async () => {
		const { lifecycle, discarded, tend, cleanedUp } = await standing([inherited("p1", { sessionId: "sess-p", archived: true })], (slot, discard) => (discard ? null : dirtyFor(slot)));
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-p") }, { sessions: [] });
		await cleanedUp();
		expect(discarded).toEqual(["w1"]);
	});

	test("is provisioned again where it lives when its owner is restored", async () => {
		const { lifecycle, asked, roster, tend } = await standing([inherited("p1", { sessionId: "sess-p", archived: true })]);
		await lifecycle.restore(tend, { id: "sess-p", displayName: "sess-p" });
		await lifecycle.preparing(tend, "sess-p");
		expect(new Set(asked)).toEqual(new Set(["workers-ns"]));
		expect((await roster.entries())[0]!.archived).toBeUndefined();
	});

	test("the record that handed its clone over owns none: its archive and its delete leave the clone be", async () => {
		const { lifecycle, order, removed, tend, cleanedUp } = await standing([entry("w1", { sessionId: "sess-w", workspace: { mode: "shared", cwd: "/clones/w1/checkout" } })]);
		await lifecycle.remove(tend, { reason: "archive", session: here("sess-w") }, { sessions: [] });
		await lifecycle.remove(tend, { reason: "delete", session: gone("sess-w") }, { sessions: [] });
		await cleanedUp();
		expect(order).toEqual([]);
		expect(removed).toEqual([]);
	});
});

describe("a New worker draft", () => {
	test("archived keeps a clone that holds work, as any Worker's archive does", async () => {
		const { lifecycle, discarded, roster, tend, cleanedUp } = await standing(
			[entry("d", { sessionId: "sess-d", provisional: true })],
			(slot, discard) => (discard ? null : dirtyFor(slot)),
		);
		await lifecycle.remove(tend, { reason: "archive", session: { id: "sess-d", displayName: "worker:d · New worker", alive: false } }, { sessions: [] });
		await cleanedUp();
		expect(discarded).toEqual([]);
		expect((await roster.entries()).find((each) => each.slot === "d")!.cloneRetention?.fragment).toBe("changed or untracked files");
	});

	test("deleted takes its clone, local work and all", async () => {
		const { lifecycle, discarded, tend, cleanedUp } = await standing([entry("d", { sessionId: "sess-d", provisional: true })]);
		await lifecycle.remove(tend, { reason: "delete", session: { id: "sess-d", displayName: "worker:d · New worker", alive: true } }, { sessions: [] });
		await cleanedUp();
		expect(discarded).toEqual(["d"]);
	});
});

describe("the naming controller", () => {
	test("leaves a conversation of only notes and thinking unnamed", async () => {
		const fixture = stationIoFixture();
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
			messages: async () => ({ messages: [], nextRevision: 0 }),
			rename: async (id: string, identity: unknown) => { renamed.push({ id, identity }) },
			transcript: async () => ({ items: [
				{ item: { role: "note", parts: [{ kind: "note", text: "compacted the middle", note: "compaction" }] } },
				{ item: { role: "agent", parts: [{ kind: "thinking", text: "private" }] } },
			] }),
		}, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => ({}) })
		const tend = { sessions, manage: (start: () => { result: Promise<unknown> }) => start().result } as unknown as WorkerTend
		const delegation = createWorkerDelegation({ actionStationIds: SAME_NAMED_STATIONS, fallbacks: NO_FALLBACKS, finishedPrs: "archive", checksRestedWork: false, releaseLeases: async () => {}, runnerFor: () => ({ run: async () => ({ exitCode: 1, stdout: "", stderr: "" }) }), pending: memoryPendingPrograms(), peerRosters: async () => [], monitors: async () => [], dropMonitors: async () => {}, warn: () => {}, idleClones: "leave", peerEntries: async () => [], createSlot: fixture.io.newId,
			roster: roster as never,
			cleanup: { intents: async () => [], mutate: async (change: (current: any[]) => { entries: any[]; result: unknown }) => change([]).result } as never,
			workspacesFor: () => new Proxy({ list: async () => [], pruneSpares: async () => {} }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
			workspacesAt: () => new Proxy({ list: async () => [] }, { get: (target, key) => key in target ? target[key as keyof typeof target] : async () => undefined }) as never,
			settleHandovers: async () => {},
			namerFor: () => ({ name: async () => { named.push("called"); return { title: "Never used", settled: true, trouble: null } } }),
			now: () => new Date(fixture.clock.now()).toISOString(),
			policy: admissionPolicyOf(createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, fixture.io)),
		})
		await delegation.reconcile(tend, { sessions: [{ id: "sess-1", displayName: "Old", alive: true, conversation: { status: "idle", revision: 2, epoch: 1, pendingRequests: 0 } } as never] })
		expect(named).toEqual([])
		expect(renamed).toEqual([])
	});
});
