import { describe, expect, test } from "bun:test";

import { workerCapabilityProfile } from "../worker-capabilities";
import type { RosterEntry } from "../worker-roster";
import { saidOf } from "../lanes/lane";
import { SELF_REVIEW_PREVIEW, selfReviewBrief } from "./briefs";
import { EMPTY_MEMORY, NO_CLIMB, type PullRequest } from "./memory";
import { factsOf } from "./testing/board";
import { DEV, ME, NO_BOT_ROUNDS, type Pull } from "./testing/world";

const STATIONS = { backlog: "backlog", fixers: "fixers", reviewers: "reviewers", retrospective: "retrospective", upkeep: "upkeep" };

const selfReviewer: RosterEntry & { sessionId: string } = {
	slot: "slot-1", role: "frontline", origin: { kind: "station", stationId: "fixers", goal: "Review" }, supervisor: null, root: "slot-1", goal: "Review", sessionId: "s-1",
};

const grantedActions = (): string[] => workerCapabilityProfile(selfReviewer, "fixers", "workers", STATIONS, "fixers")
	.filter((grant) => grant.resources.includes("@action"))
	.flatMap((grant) => grant.operations);

const pull = (given: Pull): PullRequest => ({ gh: factsOf(given, { prs: [given] }), memory: { ...EMPTY_MEMORY, instruction: saidOf(null, { by: "user" }) }, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS });

const fixersActionsNamedIn = (text: string): string[] => [...new Set(text.match(/actions\.fixers\.[A-Za-z-]+/g) ?? [])];

describe("a Fixers Worker briefed to self-review", () => {
	test("may run the preview round its brief asks for", () => {
		const granted = grantedActions();
		for (const action of ["startPreview", "previewAsk", "finishPreview"]) expect(granted).toContain(`actions.fixers.${action}`);
	});

	test("is granted every Fixers action its brief names", () => {
		const brief = [selfReviewBrief(pull({ number: 7, author: ME }), DEV, null), SELF_REVIEW_PREVIEW].join("\n");
		const named = fixersActionsNamedIn(brief);
		expect(named).toContain("actions.fixers.startPreview");
		expect(named.filter((action) => !grantedActions().includes(action))).toEqual([]);
	});
});
