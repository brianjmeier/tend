/**
 * Decision 8 (backlog/pantry/design.md): a PRs reviewer leases its database
 * through the same Workers tool a Worker does — the database verbs are
 * published across station owners like delegate, and Workers' own lanes hold
 * them with the rest of Workers' actions.
 */

import { expect, test } from "bun:test";

import { workerCapabilityProfile } from "./worker-capabilities";
import type { RosterEntry } from "./worker-roster";

const entry = (stationId: string): RosterEntry & { sessionId: string } => ({
	slot: "slot-1", role: "frontline", origin: { kind: "station", stationId, goal: "Review" }, supervisor: null, root: "slot-1", goal: "Review", sessionId: "s-1",
});

const actionsOf = (owner: string): string[] => workerCapabilityProfile(entry(owner), owner, "workers")[0]!.operations;

test("a lane of any station, and a Worker, may ask Workers for a database and give it back", () => {
	for (const owner of ["workers", "prs", "backlog"]) {
		expect(actionsOf(owner)).toContain("actions.workers.database");
		expect(actionsOf(owner)).toContain("actions.workers.releaseDatabase");
	}
});
