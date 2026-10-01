/**
 * A clone has exactly one owner record (ADR 2026-10-01, one owner per clone).
 * A handover moves ownership: the record that takes a clone over names where
 * it lives, and the record that handed it over owns none. Between two
 * rosters, one pass on each side settles a handover — the receiver takes the
 * clone its session works in, and the giver drops its record once the clone
 * is owned elsewhere — and running it again changes nothing.
 */

import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { clonesOwnedBy, handingOver, settleHandovers, takingOver, type HandedClone } from "./clone-transfer";
import { repositoriesOf } from "./managed-repositories";
import { createWorkerRoster, type RosterEntry } from "./worker-roster";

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
	const roster = createWorkerRoster({ root, catalog });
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

describe("a handover between two rosters", () => {
	const workerOf = () => entry("w1", { sessionId: "sess-1" });
	const babysitterOf = () => entry("w1", { sessionId: "sess-1", origin: { kind: "station", stationId: "prs", goal: "Babysit PR #7" }, goal: "Babysit PR #7", workspace: { mode: "shared", cwd: "/clones/w1" } });

	test("the receiver takes over the clone its session works in, the giver then drops its record without archiving it, and a second pass on either side changes nothing", async () => {
		const workers = await rosterOf([workerOf(), entry("w2", { sessionId: "sess-2" })]);
		const prs = await rosterOf([babysitterOf()]);
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }]);
		expect((await workers.entries()).map((each) => each.slot)).toEqual(["w1", "w2"]);
		await settleHandovers(prs, "prs-workers", [{ entries: await workers.entries(), namespace: "workers" }]);
		expect((await prs.entries())[0]!.workspace).toEqual({ mode: "inherited", cwd: "/clones/w1", repository: "example-org/tend", branch: "main", clone: { namespace: "workers", slot: "w1" } });
		await settleHandovers(workers, "workers", [{ entries: await prs.entries(), namespace: "prs-workers" }]);
		expect((await workers.entries()).map((each) => each.slot)).toEqual(["w2"]);
		const settledPrs = await prs.entries();
		const settledWorkers = await workers.entries();
		await settleHandovers(prs, "prs-workers", [{ entries: settledWorkers, namespace: "workers" }]);
		await settleHandovers(workers, "workers", [{ entries: settledPrs, namespace: "prs-workers" }]);
		expect(await prs.entries()).toEqual(settledPrs);
		expect(await workers.entries()).toEqual(settledWorkers);
	});

	test("a live record working in the clone wins it over an archived one; an archived record takes nothing over", async () => {
		const workers = await rosterOf([entry("w1", { sessionId: "sess-1", archived: true })]);
		const prs = await rosterOf([babysitterOf(), entry("w9", { sessionId: "sess-9", archived: true, workspace: { mode: "shared", cwd: "/clones/w9" } })]);
		await settleHandovers(prs, "prs-workers", [{ entries: [...await workers.entries(), entry("w9", { sessionId: "sess-9" })], namespace: "workers" }]);
		const [taken, archived] = await prs.entries();
		expect(taken!.workspace).toMatchObject({ mode: "inherited", clone: { namespace: "workers", slot: "w1" } });
		expect(archived!.workspace).toEqual({ mode: "shared", cwd: "/clones/w9" });
	});

	test("a record working in a checkout no other record owns, or one another session owns, stays as it is", async () => {
		const prs = await rosterOf([babysitterOf()]);
		await settleHandovers(prs, "prs-workers", [{ entries: [entry("w1", { sessionId: "sess-other" })], namespace: "workers" }]);
		expect((await prs.entries())[0]!.workspace).toEqual({ mode: "shared", cwd: "/clones/w1" });
	});
});
