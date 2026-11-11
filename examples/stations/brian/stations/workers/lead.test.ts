import { describe, expect, test } from "bun:test";

import { handOn } from "./lib/lead";
import { LEAD_ACTIONS, LEAD_NAME, ORGANIZING, batchShownOf, overviewOf, PRESSES, STARTS, workerSubject, workersLead, WORKER_FACTS } from "./lead";
import { STATION_LEAD_ON_PROJECTS } from "./lib/projects/peer-guidance";
import { R16_DRIVES_WORK } from "../../testing/r16-fence";
import { NO_MONITORS } from "../../testing/monitors";
import { ungrantedActions } from "./lib/lead-grants";
import type { WorkerRow } from "./view-model-rows";

const WATCH = { root: "/no-watches", facts: { subject: "Worker", facts: WORKER_FACTS, held: async (ids: readonly string[]) => ids, read: async () => new Map() }, now: () => "2026-10-15T12:00:00.000Z", newId: () => "watch-1" };

const brian = (word: string, named: Parameters<typeof workerSubject>[0]) => handOn(workerSubject(named), [word]);

const row = (over: Partial<WorkerRow>): WorkerRow => ({
	slot: "slot-1", sessionId: "sess-1", name: "Fix the registry", life: "working", work: "working", word: "working",
	own: { work: "working", word: "working" }, hand: "running the tests", ask: null, chips: [], branch: "brian/the-123-registry",
	code: null, at: null, lastActiveAt: "2026-10-08T12:00:00.000Z", promptedAt: null, machine: "dev-brian",
	ticket: "THE-123", project: { id: "p-1", name: "Registry" }, children: [], ...over,
});

describe("the Lead Worker", () => {
	test("wears its own ref and holds the Workers presses, its reads, and the organizing actions", () => {
		const lead = workersLead("workers", WATCH, NO_MONITORS);
		expect(lead.refs()).toEqual([{ kind: "workers-lead", id: "lead" }]);
		expect(lead.grants("lead-1")[0]!.operations).toEqual(expect.arrayContaining([...LEAD_ACTIONS.map((action) => `actions.workers.${action}`), "actions.backlog.collaborate"]));
		expect([...PRESSES].sort()).toEqual(["answer", "archive", "cancel", "closeDone", "delete", "dismissRestedWork", "endWorkflow", "removeMonitor", "retry", "setMonitor", "stopTree", "to-prs"]);
		expect([...STARTS].sort()).toEqual(["delegate", "resolveRevision"]);
		expect([...ORGANIZING].sort()).toEqual(["fileWorker", "fileWorkers", "folders", "groupWorkers", "newFolder", "newFolders", "orderFolders", "removeFolder", "rename", "renameFolder", "sortFolder", "switchProgram"]);
		expect(LEAD_ACTIONS).toContain("delegate");
	});

	test("its skill says every item it puts before Brian on its board stands on its own, and shows the item not to write", () => {
		const skill = workersLead("workers", WATCH, NO_MONITORS).skill;
		expect(skill).toContain("Every item you put in front of Brian on your board is one of three things");
		expect(skill).toContain("a link to the board page of the Worker that holds the whole story");
		expect(skill).toContain("a short-lived deep-dive page of your own");
		expect(skill).toContain("Never write: \"Earlier: service-role rules move to #4337, OK?");
	});

	test("never reads a Worker's saved code: that read is the person's alone", () => {
		const lead = workersLead("workers", WATCH, NO_MONITORS);
		expect(lead.grants("lead-1")[0]!.operations).not.toContain("actions.workers.readSavedCode");
		expect(lead.skill).not.toContain("readSavedCode");
	});

	test("is granted every action its skill names, in every section", () => {
		expect(ungrantedActions(workersLead("workers", WATCH, NO_MONITORS))).toEqual([]);
	});

	test("its skill names every read, press and organizing action", () => {
		for (const action of LEAD_ACTIONS) expect(workersLead("workers", WATCH, NO_MONITORS).skill).toContain(`actions.workers.${action}`);
		expect(workersLead("workers", WATCH, NO_MONITORS).skill).toContain("actions.backlog.collaborate");
		expect(workersLead("workers", WATCH, NO_MONITORS).skill).toContain(STATION_LEAD_ON_PROJECTS);
		expect(workersLead("workers", WATCH, NO_MONITORS).skill).not.toMatch(R16_DRIVES_WORK);
	});

	test("its words to a Worker are ordinary mail, and the Worker's reply comes back to it", () => {
		const skill = workersLead("workers", WATCH, NO_MONITORS).skill;
		expect(skill).toContain("`sessions.send`");
		expect(skill).toContain("`talk-back`");
		expect(skill).not.toContain("messageWorker");
	});

	test("its skill archives a parent once, with the list form and the tree reach", () => {
		const skill = workersLead("workers", WATCH, NO_MONITORS).skill;
		expect(skill).toContain('{workers: [{by: "sessionId", id, reach: "worker" | "tree"}]}');
		expect(skill).toContain("frontline Workers included");
		expect(skill).not.toContain('{by: "sessionId", id}');
	});

	test("its skill archives a folder Brian named, its running Workers skipped", () => {
		const skill = workersLead("workers", WATCH, NO_MONITORS).skill;
		expect(skill).toContain('{by: "folder", id, reach: "worker"}');
		expect(skill).toContain("running ones are skipped and listed under `skipped`");
	});
});

describe("Brian names a Worker", () => {
	const named = { sessionId: "sess-1", slot: "slot-1", workerId: "w-1", callsign: "amber-otter", displayName: "Fix the registry", ticket: "THE-123", launchTicket: null, pr: 3850 };

	test("by its callsign, with or without @, and it is labelled by it", () => {
		expect(brian("tell @amber-otter to rebase", named).kind).toBe("user");
		expect(brian("Amber-Otter can go", named).kind).toBe("user");
		expect(() => brian("tell the registry one to rebase", named)).toThrow("Brian has not named @amber-otter");
	});

	test("by the ticket it works on, whole or by its number, or by its PR", () => {
		expect(brian("the one on ticket 123, archive it", named).kind).toBe("user");
		expect(brian("THE-123 is done", named).kind).toBe("user");
		expect(brian("push 3850", named).kind).toBe("user");
		expect(() => brian("the one on 1234", named)).toThrow("Brian has not named");
	});

	test("a loose session is named by its callsign or id", () => {
		expect(workerSubject({ sessionId: "sess-9", slot: null, callsign: "quiet-heron", displayName: "Scratch" }).names).toEqual(["quiet-heron", "sess-9"]);
	});
});

describe("the overview", () => {
	test("is every Worker as the page shows it, a batch Worker with its queue of tickets in order, its children inside it, and never the lead itself", () => {
		const child = row({ slot: "slot-2", sessionId: "sess-2", name: "Write the tests", work: "needs", ask: { kind: "select", requestId: "ask-1", message: "Run the migration?" } as never, children: [] });
		const rows = [row({ children: [child] }), row({ slot: "session:lead-1", sessionId: "lead-1", name: LEAD_NAME, ticket: null, project: null })];
		const overview = overviewOf(rows, (id) => ({ "sess-1": "amber-otter", "sess-2": "quiet-heron" } as Record<string, string>)[id], (id) => id === "lead-1", () => [], (slot) => batchShownOf(slot === "slot-1" ? { batch: { project: "p-upkeep", queue: [{ ticket: "THE-1", requestId: "start-the-1", brief: "Build THE-1", told: true }, { ticket: "THE-2", requestId: "start-the-2", brief: "Build THE-2", told: false }] } } : undefined));
		expect(overview).toEqual([{
			callsign: "amber-otter", sessionId: "sess-1", slot: "slot-1", name: "Fix the registry", attention: "running", work: "working", word: "working",
			hand: "running the tests", ask: null, boardQuestions: [], done: null, branch: "brian/the-123-registry", ticket: "THE-123", project: "Registry", machine: "dev-brian", lastActiveAt: "2026-10-08T12:00:00.000Z",
			batch: { project: "p-upkeep", queue: [{ ticket: "THE-1", given: true }, { ticket: "THE-2", given: false }] },
			children: [{
				callsign: "quiet-heron", sessionId: "sess-2", slot: "slot-2", name: "Write the tests", attention: "needs", work: "needs", word: "working",
				hand: "running the tests", ask: { kind: "select", requestId: "ask-1", message: "Run the migration?" } as never, boardQuestions: [], done: null, branch: "brian/the-123-registry", ticket: "THE-123", project: "Registry", machine: "dev-brian", lastActiveAt: "2026-10-08T12:00:00.000Z",
				batch: null,
				children: [],
			}],
		}]);
	});
});
