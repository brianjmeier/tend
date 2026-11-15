
import { expect, test } from "bun:test";

import { workerCapabilityProfile } from "./worker-capabilities";
import type { RosterEntry } from "./worker-roster";
const SAME_NAMED_STATIONS = { backlog: "backlog", fixers: "fixers", reviewers: "reviewers", retrospective: "retrospective", upkeep: "upkeep" }

const entry = (stationId: string): RosterEntry & { sessionId: string } => ({
	slot: "slot-1", role: "frontline", origin: { kind: "station", stationId, goal: "Review" }, supervisor: null, root: "slot-1", goal: "Review", sessionId: "s-1",
});

const actionsOf = (owner: string): string[] => workerCapabilityProfile(entry(owner), owner, "workers", SAME_NAMED_STATIONS)[0]!.operations;

test("Workers and their background children delegate Claude Code without a command action grant", () => {
	for (const worker of [entry("workers"), background("workers")]) {
		const actions = workerCapabilityProfile(worker, "workers", "workers", SAME_NAMED_STATIONS)[0]!.operations;
		expect(actions).not.toContain("actions.workers.claudeCode");
		for (const action of ["delegate", "models", "inspect", "logs", "wait", "cancel", "retry"]) {
			expect(actions).toContain(`actions.workers.${action}`);
		}
	}
});

test("a lane of any station, and a Worker, may ask Workers for a database and give it back", () => {
	for (const owner of ["workers", "fixers", "backlog"]) {
		expect(actionsOf(owner)).toContain("actions.workers.database");
		expect(actionsOf(owner)).toContain("actions.workers.releaseDatabase");
	}
});

test("every Worker can create follow-up work through Backlog collaboration without broader Backlog presses", () => {
	for (const owner of ["workers", "fixers", "backlog"]) {
		const actions = actionsOf(owner);
		expect(actions).toContain("actions.backlog.collaborate");
	}
	const pr = actionsOf("fixers");
	expect(pr).not.toContain("actions.backlog.create");
	expect(pr).not.toContain("actions.backlog.start");
});

test("a lane of any station, and a Worker, may leave a note on a ticket through Backlog, its own Backlog's", () => {
	for (const owner of ["workers", "fixers", "backlog"]) expect(actionsOf(owner)).toContain("actions.backlog.ticketNote");
	const named = workerCapabilityProfile(entry("workers"), "workers", "workers", { backlog: "my-backlog", fixers: "my-prs", reviewers: "reviewers", retrospective: "my-retrospective", upkeep: "my-upkeep" })[0]!.operations;
	expect(named).toContain("actions.my-backlog.ticketNote");
});

const background = (owner: string): RosterEntry & { sessionId: string } => ({
	...entry(owner), role: "background", origin: { kind: "session", sessionId: "s-parent" }, supervisor: "s-parent",
});

test.each(["workers", "upkeep"])("an Upkeep-origin Worker owned by %s gets keeper and builder actions, never person-only actions", (owner) => {
	const grants = workerCapabilityProfile(entry("upkeep"), owner, "workers", SAME_NAMED_STATIONS);
	const actions = grants.find((grant) => grant.resources.includes("@action"))!.operations;
	expect(actions.filter((action) => action.startsWith("actions.upkeep.")).sort()).toEqual([
		"actions.upkeep.ask", "actions.upkeep.askReporter", "actions.upkeep.hold", "actions.upkeep.landed",
		"actions.upkeep.merge", "actions.upkeep.notTend", "actions.upkeep.writeSpec",
	]);
	for (const action of ["dismiss", "installed", "fix"]) expect(actions).not.toContain(`actions.upkeep.${action}`);
});

test("Upkeep task actions use its configured station id", () => {
	const actions = workerCapabilityProfile(entry("my-upkeep"), "workers", "workers", {
		backlog: "my-backlog", fixers: "my-prs", reviewers: "reviewers", retrospective: "my-retrospective", upkeep: "my-upkeep",
	})[0]!.operations;
	expect(actions.filter((action) => action.startsWith("actions.my-upkeep.")).sort()).toEqual([
		"actions.my-upkeep.ask", "actions.my-upkeep.askReporter", "actions.my-upkeep.hold", "actions.my-upkeep.landed",
		"actions.my-upkeep.merge", "actions.my-upkeep.notTend", "actions.my-upkeep.writeSpec",
	]);
	expect(actions.some((action) => action.startsWith("actions.upkeep."))).toBe(false);
});

test("Upkeep task actions stay with Upkeep-origin Workers", () => {
	for (const worker of [entry("workers"), entry("fixers"), background("upkeep")]) {
		const actions = workerCapabilityProfile(worker, "workers", "workers", SAME_NAMED_STATIONS)[0]!.operations;
		expect(actions.some((action) => action.startsWith("actions.upkeep."))).toBe(false);
	}
});

test("a PRs worker delegates sub-Workers into PRs' own roster and still hands a peer task to Workers", () => {
	const actions = actionsOf("fixers");
	expect(actions).toContain("actions.fixers.delegate");
	expect(actions).toContain("actions.fixers.wait");
	expect(actions).toContain("actions.workers.delegate");
	expect(actions).toContain("actions.workers.ask");
});

test("a lane of another station still hands a task to Workers", () => {
	expect(actionsOf("backlog")).toContain("actions.workers.delegate");
	expect(actionsOf("backlog")).not.toContain("actions.backlog.delegate");
});

test("task workers can read their station's policy explanation without gaining another station's action", () => {
	const pr = actionsOf("fixers");
	expect(pr).toContain("actions.fixers.explain");
	expect(pr).not.toContain("actions.backlog.explain");
	const backlog = actionsOf("backlog");
	expect(backlog).toContain("actions.backlog.explain");
	expect(backlog).not.toContain("actions.fixers.explain");
	const child = workerCapabilityProfile(background("fixers"), "fixers", "workers", SAME_NAMED_STATIONS)[0]!.operations;
	expect(child).not.toContain("actions.fixers.explain");
});

test("a PRs sub-Worker may delegate and wait on its own children but files no PR report", () => {
	const actions = workerCapabilityProfile(background("fixers"), "fixers", "workers", SAME_NAMED_STATIONS)[0]!.operations;
	expect(actions).toContain("actions.fixers.delegate");
	expect(actions).not.toContain("actions.fixers.report");
	expect(actions).not.toContain("actions.fixers.progress");
	expect(actions).not.toContain("actions.fixers.fix");
});

test("PRs and Workers Workers may draw with the board helpers their station publishes; a lane of another station may not", () => {
	for (const owner of ["fixers", "workers"]) {
		for (const helper of ["boardPlace", "boardFlowchart", "boardTable", "boardMermaid"]) expect(actionsOf(owner)).toContain(`actions.${owner}.${helper}`);
	}
	expect(actionsOf("backlog")).not.toContain("actions.backlog.boardFlowchart");
});

test("a session-origin Worker PRs briefs files its PR report and draws its PR board", () => {
	const ids = { backlog: "backlog", fixers: "fixers", reviewers: "reviewers", retrospective: "retrospective", upkeep: "upkeep" };
	const actions = workerCapabilityProfile(background("fixers"), "fixers", "workers", ids, "fixers")[0]!.operations;
	expect(actions).toContain("actions.fixers.report");
	expect(actions).toContain("actions.fixers.progress");
	expect(actions).toContain("actions.fixers.boardFlowchart");
});

test("every Worker, of any station, may read and write pull requests through the PRs station's session verbs", () => {
	for (const owner of ["workers", "fixers", "backlog", "upkeep"]) {
		const actions = actionsOf(owner);
		for (const verb of ["find", "view", "diff", "checkLogs", "edit", "reply", "comment", "requestReview"]) expect(actions).toContain(`actions.fixers.${verb}`);
		expect(actions).not.toContain("actions.fixers.close");
		expect(actions).not.toContain("actions.fixers.review");
	}
	const named = workerCapabilityProfile(entry("workers"), "workers", "workers", { backlog: "my-backlog", fixers: "my-prs", reviewers: "reviewers", retrospective: "my-retrospective", upkeep: "my-upkeep" })[0]!.operations;
	expect(named).toContain("actions.my-prs.find");
});

test("every Worker may read leases, ask for a PR's lease, let it go, delegate its writes and decline one, but never sets the holder's gate", () => {
	for (const owner of ["workers", "fixers", "backlog", "upkeep"]) {
		const actions = actionsOf(owner);
		for (const verb of ["leases", "askLease", "releaseLease", "delegateLease", "declineLease"]) expect(actions).toContain(`actions.fixers.${verb}`);
		expect(actions).not.toContain("actions.fixers.setGate");
		expect(actions).not.toContain("actions.fixers.decideLease");
	}
});

test("every Worker holds the read of the decisions in force, and never the proposal", () => {
	const entry = { sessionId: "worker-1", origin: { kind: "user" } } as Parameters<typeof workerCapabilityProfile>[0];
	const operations = workerCapabilityProfile(entry, "workers", "workers", SAME_NAMED_STATIONS).flatMap((grant) => grant.operations);
	expect(operations).toContain("actions.safety.decisions");
	expect(operations).not.toContain("actions.safety.proposeDecision");
});

test("no Worker is offered Workers' own compaction: it compacts itself with Tend's sessions.compact", () => {
	expect(actionsOf("workers")).not.toContain("actions.workers.compactMe");
	expect(actionsOf("fixers")).not.toContain("actions.workers.compactMe");
});

test("a Worker may start Ogidoc on its own board and reply to the turns Workers hands it", () => {
	for (const action of ["ogidocStart", "ogidocStop", "ogidocReply", "ogidocHand", "ogidocUndo", "ogidocFinish", "ogidocChoose", "ogidocSettle"]) expect(actionsOf("workers")).toContain(`actions.workers.${action}`);
});

test("a coordinator in Fixers, Reviewers or any other station may archive the Workers it started through Workers", () => {
	for (const owner of ["fixers", "reviewers", "backlog", "upkeep"]) {
		expect(actionsOf(owner)).toContain("actions.workers.archive");
		expect(workerCapabilityProfile(background(owner), owner, "workers", SAME_NAMED_STATIONS)[0]!.operations).toContain("actions.workers.archive");
	}
});

test("no session is granted an archive its own station does not publish", () => {
	for (const owner of ["workers", "fixers", "reviewers", "backlog", "upkeep"]) {
		for (const worker of [entry(owner), background(owner)]) {
			const archives = workerCapabilityProfile(worker, owner, "workers", SAME_NAMED_STATIONS)[0]!.operations.filter((action) => action.endsWith(".archive"));
			expect(archives).toEqual(["actions.workers.archive"]);
		}
	}
});

test("Workers, Fixers and Reviewers Workers all hold the scheduled-send verbs on Workers", () => {
	for (const owner of ["workers", "fixers", "reviewers"]) {
		for (const verb of ["scheduleSend", "listScheduledSends", "editScheduledSend", "cancelScheduledSend", "markScheduledSent"]) expect(actionsOf(owner)).toContain(`actions.workers.${verb}`);
	}
});

test("a Fixers Worker that may start a preview round, which sets a merge rule, may also change the PR's merge rules so it can remove its own", () => {
	const actions = actionsOf("fixers");
	expect(actions).toContain("actions.fixers.startPreview");
	expect(actions).toContain("actions.fixers.mergeRules");
});
