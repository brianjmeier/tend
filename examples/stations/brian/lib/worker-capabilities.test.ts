
import { expect, test } from "bun:test";

import { workerCapabilityProfile } from "./worker-capabilities";
import type { RosterEntry } from "./worker-roster";

const entry = (stationId: string): RosterEntry & { sessionId: string } => ({
	slot: "slot-1", role: "frontline", origin: { kind: "station", stationId, goal: "Review" }, supervisor: null, root: "slot-1", goal: "Review", sessionId: "s-1",
});

const actionsOf = (owner: string): string[] => workerCapabilityProfile(entry(owner), owner, "workers")[0]!.operations;

test("Workers and their background children delegate Claude Code without a command action grant", () => {
	for (const worker of [entry("workers"), background("workers")]) {
		const actions = workerCapabilityProfile(worker, "workers", "workers")[0]!.operations;
		expect(actions).not.toContain("actions.workers.claudeCode");
		for (const action of ["delegate", "models", "inspect", "logs", "wait", "cancel", "retry"]) {
			expect(actions).toContain(`actions.workers.${action}`);
		}
	}
});

test("a lane of any station, and a Worker, may ask Workers for a database and give it back", () => {
	for (const owner of ["workers", "prs", "backlog"]) {
		expect(actionsOf(owner)).toContain("actions.workers.database");
		expect(actionsOf(owner)).toContain("actions.workers.releaseDatabase");
	}
});

test("every Worker can create follow-up work through Backlog collaboration without broader Backlog presses", () => {
	for (const owner of ["workers", "prs", "backlog"]) {
		const actions = actionsOf(owner);
		expect(actions).toContain("actions.backlog.collaborate");
	}
	const pr = actionsOf("prs");
	expect(pr).not.toContain("actions.backlog.create");
	expect(pr).not.toContain("actions.backlog.start");
});

test("a lane of any station, and a Worker, may leave a note on a ticket through Backlog, its own Backlog's", () => {
	for (const owner of ["workers", "prs", "backlog"]) expect(actionsOf(owner)).toContain("actions.backlog.ticketNote");
	const named = workerCapabilityProfile(entry("workers"), "workers", "workers", { backlog: "my-backlog", prs: "my-prs", retrospective: "my-retrospective" })[0]!.operations;
	expect(named).toContain("actions.my-backlog.ticketNote");
});

const background = (owner: string): RosterEntry & { sessionId: string } => ({
	...entry(owner), role: "background", origin: { kind: "session", sessionId: "s-parent" }, supervisor: "s-parent",
});

test("a PRs worker delegates sub-Workers into PRs' own roster and still hands a peer task to Workers", () => {
	const actions = actionsOf("prs");
	expect(actions).toContain("actions.prs.delegate");
	expect(actions).toContain("actions.prs.wait");
	expect(actions).toContain("actions.workers.delegate");
	expect(actions).toContain("actions.workers.ask");
});

test("a lane of another station still hands a task to Workers", () => {
	expect(actionsOf("backlog")).toContain("actions.workers.delegate");
	expect(actionsOf("backlog")).not.toContain("actions.backlog.delegate");
});

test("task workers can read their station's policy explanation without gaining another station's action", () => {
	const pr = actionsOf("prs");
	expect(pr).toContain("actions.prs.explain");
	expect(pr).not.toContain("actions.backlog.explain");
	const backlog = actionsOf("backlog");
	expect(backlog).toContain("actions.backlog.explain");
	expect(backlog).not.toContain("actions.prs.explain");
	const child = workerCapabilityProfile(background("prs"), "prs", "workers")[0]!.operations;
	expect(child).not.toContain("actions.prs.explain");
});

test("a PRs sub-Worker may delegate and wait on its own children but files no PR report", () => {
	const actions = workerCapabilityProfile(background("prs"), "prs", "workers")[0]!.operations;
	expect(actions).toContain("actions.prs.delegate");
	expect(actions).not.toContain("actions.prs.report");
	expect(actions).not.toContain("actions.prs.fix");
});
