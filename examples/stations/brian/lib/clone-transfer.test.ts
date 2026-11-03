
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { clonesOwnedBy, handingOver, registerArrival, settleHandovers, standInOwnClone, stoodInOwnClone, takingOver, type HandedClone, type OwnClone } from "./clone-transfer";
import { registerBabysitter } from "./babysit";
import { workerCapabilityProfile } from "./worker-capabilities";
import { repositoriesOf } from "./managed-repositories";
import { createWorkerRoster, type RosterEntry } from "./worker-roster";
const SAME_NAMED_STATIONS = { backlog: "backlog", fixers: "fixers", reviewers: "reviewers", retrospective: "retrospective", upkeep: "upkeep" }

const catalog = repositoriesOf(["example-org/tend"]);
const garbage: string[] = [];
afterEach(() => {
	for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true });
});

const entry = (slot: string, over: Partial<RosterEntry>): RosterEntry => ({
	slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: slot,
	workspace: { mode: "isolated", cwd: `/clones/${slot}`, repository: "example-org/tend", branch: "main" },
	...over,
});

const rosterOf = async (entries: RosterEntry[]) => {
	const root = mkdtempSync(join(tmpdir(), "tend-transfer-"));
	garbage.push(root);
	const roster = createWorkerRoster({ root, catalog, upkeep: { now: () => 0, warn: () => {} } });
	await roster.mutate(() => ({ entries, result: undefined }));
	return roster;
};

const CLONE: HandedClone = { namespace: "workers", slot: "w1", cwd: "/clones/w1", repository: "example-org/tend", branch: "main" };

describe("the transfer seam", () => {
	test("a record owns the clone it provisioned under its roster's namespace, and the one it took over where that one lives; any other workspace owns none", () => {
		expect(clonesOwnedBy(entry("w1", {}), "workers")).toEqual([CLONE]);
		expect(clonesOwnedBy(entry("p1", { workspace: { mode: "shared", cwd: "/clones/w1" } }), "prs-workers")).toEqual([]);
		expect(clonesOwnedBy(entry("c1", { workspace: { mode: "conversation" } }), "workers")).toEqual([]);
		expect(clonesOwnedBy(takingOver(entry("p1", { workspace: { mode: "shared", cwd: "/clones/w1" } }), CLONE), "prs-workers")).toEqual([CLONE]);
	});

	test("taking a clone over names where it lives; handing it over leaves the giver working in it without owning it", () => {
		expect(takingOver(entry("fresh", { workspace: { mode: "conversation" } }), CLONE).workspace).toEqual({
			mode: "inherited", cwd: "/clones/w1", repository: "example-org/tend", branch: "main", clone: { namespace: "workers", slot: "w1" },
		});
		expect(handingOver(entry("w1", {})).workspace).toEqual({ mode: "shared", cwd: "/clones/w1" });
	});
});

describe("a Worker's own clone", () => {
	const OWN: OwnClone = { cwd: "/clones/own", repository: "example-org/tend", branch: "feat/x" };

	test("standing a record in its own clone leaves the rest of the entry alone and sets an isolated workspace", () => {
		const before = entry("w1", { sessionId: "sess-1", goal: "Ship it" });
		expect(stoodInOwnClone(before, OWN)).toEqual({ ...before, workspace: { mode: "isolated", cwd: "/clones/own", repository: "example-org/tend", branch: "feat/x" } });
	});

	test("standing in a clone replaces the live entry's workspace, and a session standing nowhere answers null", async () => {
		const roster = await rosterOf([entry("w1", { sessionId: "sess-1" }), entry("w2", { sessionId: "sess-2" })]);
		const stood = await standInOwnClone(roster, "sess-1", OWN);
		expect(stood?.workspace).toEqual({ mode: "isolated", cwd: "/clones/own", repository: "example-org/tend", branch: "feat/x" });
		expect((await roster.entries())[1]!.workspace).toEqual({ mode: "isolated", cwd: "/clones/w2", repository: "example-org/tend", branch: "main" });
		expect(await standInOwnClone(roster, "sess-9", OWN)).toBeNull();
	});
});

describe("a handover between two rosters", () => {
	const workerOf = () => entry("w1", { sessionId: "sess-1" });
	const babysitterOf = () => entry("w1", { sessionId: "sess-1", origin: { kind: "station", stationId: "fixers", goal: "Babysit PR #7" }, goal: "Babysit PR #7", workspace: { mode: "shared", cwd: "/clones/w1" } });

	test("the receiver takes over the clone its session works in, the giver then drops its record without archiving it, and a second pass on either side changes nothing", async () => {
		const workers = await rosterOf([workerOf(), entry("w2", { sessionId: "sess-2" })]);
		const prs = await rosterOf([babysitterOf()]);
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }], new Set(["sess-1"]));
		expect((await workers.entries()).map((each) => each.slot)).toEqual(["w1", "w2"]);
		await settleHandovers(prs, "prs-workers", [{ entries: await workers.entries(), namespace: "workers" }], new Set(["sess-1"]));
		expect((await prs.entries())[0]!.workspace).toEqual({ mode: "inherited", cwd: "/clones/w1", repository: "example-org/tend", branch: "main", clone: { namespace: "workers", slot: "w1" } });
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }], new Set());
		expect((await workers.entries()).map((each) => each.slot)).toEqual(["w2"]);
		const settledPrs = await prs.entries();
		const settledWorkers = await workers.entries();
		await settleHandovers(prs, "prs-workers", [{ entries: settledWorkers, namespace: "workers" }], new Set(["sess-1"]));
		await settleHandovers(workers, "workers", [{ entries: settledPrs, namespace: "prs-workers" }], new Set());
		expect(await prs.entries()).toEqual(settledPrs);
		expect(await workers.entries()).toEqual(settledWorkers);
	});

	test("a live record working in the clone wins it over an archived one; an archived record takes nothing over", async () => {
		const workers = await rosterOf([entry("w1", { sessionId: "sess-1", archived: true })]);
		const prs = await rosterOf([babysitterOf(), entry("w9", { sessionId: "sess-9", archived: true, workspace: { mode: "shared", cwd: "/clones/w9" } })]);
		await settleHandovers(prs, "prs-workers", [{ entries: [...await workers.entries(), entry("w9", { sessionId: "sess-9" })], namespace: "workers" }], new Set(["sess-1"]));
		const [taken, archived] = await prs.entries();
		expect(taken!.workspace).toMatchObject({ mode: "inherited", clone: { namespace: "workers", slot: "w1" } });
		expect(archived!.workspace).toEqual({ mode: "shared", cwd: "/clones/w9" });
	});

	test("a record working in a checkout no other record owns, or one another session owns, stays as it is", async () => {
		const prs = await rosterOf([babysitterOf()]);
		await settleHandovers(prs, "prs-workers", [{ entries: [entry("w1", { sessionId: "sess-other" })], namespace: "workers" }], new Set(["sess-1"]));
		expect((await prs.entries())[0]!.workspace).toEqual({ mode: "shared", cwd: "/clones/w1" });
	});
});

describe("a session moved in from the peer station", () => {
	const fixerOf = () => entry("p1", { sessionId: "sess-fix", role: "background", origin: { kind: "station", stationId: "fixers", goal: "Fix PR #7" }, goal: "Fix PR #7", workspace: { mode: "isolated", cwd: "/clones/p1", repository: "example-org/tend", branch: "fix-7" } });

	test("is reborn here as a frontline record under its slot, takes its clone over on the next settle, and the peer then drops its own record", async () => {
		const prs = await rosterOf([fixerOf()]);
		const workers = await rosterOf([entry("w2", { sessionId: "sess-2" })]);
		const arrived = await registerArrival(workers, [{ entries: await prs.entries(), namespace: "prs-workers" }], "sess-fix");
		expect(arrived).toMatchObject({
			slot: "p1", sessionId: "sess-fix", role: "frontline", supervisor: null, root: "p1", goal: "Fix PR #7",
			origin: { kind: "station", stationId: "fixers", goal: "Fix PR #7" }, workspace: { mode: "shared", cwd: "/clones/p1" },
		});
		expect((await workers.entries()).map((each) => each.slot)).toEqual(["w2", "p1"]);
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }], new Set(["sess-fix"]));
		expect((await workers.entries())[1]!.workspace).toEqual({ mode: "inherited", cwd: "/clones/p1", repository: "example-org/tend", branch: "fix-7", clone: { namespace: "prs-workers", slot: "p1" } });
		await settleHandovers(prs, "prs-workers", [{ entries: await workers.entries(), namespace: "workers" }], new Set());
		expect(await prs.entries()).toEqual([]);
	});

	test("arriving twice, or with no peer record holding a checkout, registers nothing", async () => {
		const prs = await rosterOf([fixerOf(), entry("p2", { sessionId: "sess-chat", workspace: { mode: "conversation" } })]);
		const workers = await rosterOf([]);
		const peers = [{ entries: await prs.entries(), namespace: "prs-workers" }];
		expect(await registerArrival(workers, peers, "sess-fix")).not.toBeNull();
		expect(await registerArrival(workers, peers, "sess-fix")).toBeNull();
		expect(await registerArrival(workers, peers, "sess-chat")).toBeNull();
		expect(await registerArrival(workers, peers, "sess-unknown")).toBeNull();
		expect((await workers.entries()).map((each) => each.slot)).toEqual(["p1"]);
	});
});

describe("a session that goes back to the station it left", () => {
	const HELD = new Set(["sess-1"]);
	const NONE = new Set<string>();
	const fixerOf = () => entry("w1", { sessionId: "sess-1", origin: { kind: "station", stationId: "fixers", goal: "Fix PR #7" }, goal: "Fix PR #7", workspace: { mode: "isolated", cwd: "/clones/w1", repository: "example-org/tend", branch: "main" } });
	const reportable = (record: RosterEntry) => workerCapabilityProfile({ ...record, sessionId: "sess-1" }, "fixers", "workers", SAME_NAMED_STATIONS).flatMap((grant) => grant.operations).includes("actions.fixers.report");

	test("PRs to Workers and back: the station holding the session keeps its record, and the station it left then drops its own", async () => {
		const prs = await rosterOf([fixerOf()]);
		const workers = await rosterOf([]);
		await registerArrival(workers, [{ entries: await prs.entries(), namespace: "prs-workers" }], "sess-1");
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }], HELD);
		await settleHandovers(prs, "prs-workers", [{ entries: await workers.entries(), namespace: "workers" }], NONE);
		expect(await prs.entries()).toEqual([]);

		await registerBabysitter(prs, { sessionId: "sess-1", slot: "w1", checkout: "/clones/w1", clones: [{ ...CLONE, namespace: "prs-workers" }], pr: 7, source: "workers" }, "fixers");
		await settleHandovers(prs, "prs-workers", [{ entries: await workers.entries(), namespace: "workers" }], HELD);
		const [kept] = await prs.entries();
		expect(kept?.sessionId).toBe("sess-1");
		expect(reportable(kept!)).toBe(true);
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }], NONE);
		expect(await workers.entries()).toEqual([]);
		expect((await prs.entries()).map((each) => each.sessionId)).toEqual(["sess-1"]);
	});

	test("Workers to PRs and back: the same holds with the stations swapped", async () => {
		const workers = await rosterOf([entry("w1", { sessionId: "sess-1" })]);
		const prs = await rosterOf([]);
		await registerBabysitter(prs, { sessionId: "sess-1", slot: "w1", checkout: "/clones/w1", clones: [CLONE], pr: 7, source: "workers" }, "fixers");
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }], NONE);
		expect(await workers.entries()).toEqual([]);

		await registerArrival(workers, [{ entries: await prs.entries(), namespace: "prs-workers" }], "sess-1");
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }], HELD);
		expect((await workers.entries()).map((each) => each.sessionId)).toEqual(["sess-1"]);
		await settleHandovers(prs, "prs-workers", [{ entries: await workers.entries(), namespace: "workers" }], NONE);
		expect(await prs.entries()).toEqual([]);
		expect((await workers.entries()).map((each) => each.sessionId)).toEqual(["sess-1"]);
	});
});
