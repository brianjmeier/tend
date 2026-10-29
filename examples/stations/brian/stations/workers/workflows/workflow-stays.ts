import type { Tend } from "tend";

import { quietly } from "../lib/errors";
import { isRetired, type RosterEntry } from "../lib/roster-entry";
import type { WorkflowDrawing } from "./workflow-board";
import {
	entered,
	failedBy,
	isStartedBy,
	left,
	nodeStationId,
	occupantsOf,
	standingIn,
	withNode,
	workflowName,
	type Task,
	type TaskWorker,
	type WorkflowNode,
	type WorkflowRecord,
	type WorkflowRecords,
} from "./workflow-record";

export type Standing = { readonly record: WorkflowRecord; readonly node: WorkflowNode };

export type Roster = { entries(): Promise<readonly RosterEntry[]> };

const takeArrow = (home: string, ending: string): string =>
	`When this stage is done, call actions.${home}.next { node } (in Claude Code mcp__tend__actions_${home}_next) to take an arrow out of this node, or actions.${home}.leave { outcome } (mcp__tend__actions_${home}_leave) to come home${ending}. If you don't see them, search your tools for "tend": they may be deferred, not missing.`;

const briefOf = (home: string, record: WorkflowRecord, node: WorkflowNode, task: Task | null): string => {
	if (task === null) return [`You are in "${node.title}", a stage of ${workflowName(record)}.`, node.prompt, takeArrow(home, ".")].join("\n\n");
	return [`You are in "${node.title}", a stage of ${workflowName(record)}, for the task "${task.id}".`, node.prompt, `The task: ${task.goal}`, takeArrow(home, ": your outcome ends the task.")].join("\n\n");
};

export const workflowStays = <Region, Card>({ home, records, roster, now, drawing }: { readonly home: string; readonly records: WorkflowRecords; readonly roster: Roster; readonly now: () => string; readonly drawing: WorkflowDrawing }) => {
	type Handle = Tend<Region, Card>;
	const { draw } = drawing;

	const brief = (record: WorkflowRecord, node: WorkflowNode, task: Task | null): string => briefOf(home, record, node, task);

	const liveEntry = async (session: string): Promise<RosterEntry | undefined> =>
		(await roster.entries()).find((candidate) => candidate.sessionId === session && !isRetired(candidate));

	const standingAnywhere = async (session: string): Promise<Standing | null> => {
		for (const record of await records.all()) {
			const node = standingIn(record, session);
			if (node !== null) return { record, node };
		}
		return null;
	};

	const moveIn = async (tend: Handle, owner: string, node: WorkflowNode, session: string, change: (record: WorkflowRecord) => WorkflowRecord | null, brief: string): Promise<WorkflowRecord | null> => {
		await tend.sessions.move(session, nodeStationId(owner, node.id));
		const moved = await records.transact(owner, (held) => {
			const changed = change(held);
			if (changed === null) return { record: held, result: null };
			const record = withNode(changed, node.id, (current) => entered(current, session, now()));
			return { record, result: record };
		});
		if (moved !== null) await tend.sessions.send({ id: session, body: brief, delivery: "steer", when: "now", tags: ["brief"], requestId: `brief-${node.id}-${session}-${Date.parse(now())}` });
		return moved;
	};

	const enterIn = async (tend: Handle, record: WorkflowRecord, node: WorkflowNode, session: string, change: (record: WorkflowRecord) => WorkflowRecord): Promise<void> => {
		const moved = await moveIn(tend, record.owner, node, session, change, brief(record, node, null));
		if (moved !== null) await draw(tend, moved);
	};

	const depart = async (tend: Handle, owner: string, node: string | null, session: string, outcome: string, endTasks: (task: Task) => Task): Promise<WorkflowRecord> => {
		const record = await records.update(owner, (held) => ({ ...(node === null ? held : withNode(held, node, (current) => left(current, session, now(), outcome))), tasks: held.tasks.map(endTasks) }));
		return draw(tend, record);
	};

	const workerIs = async (session: string): Promise<(worker: TaskWorker) => boolean> => {
		const slots = new Set((await roster.entries()).filter((entry) => entry.sessionId === session).map((entry) => entry.slot));
		return (worker) => worker.session === session || slots.has(worker.slot);
	};

	const comeHome = async (tend: Handle, session: string): Promise<boolean> => {
		const standing = await standingAnywhere(session);
		if (standing === null) return false;
		await tend.sessions.move(session, home);
		await depart(tend, standing.record.owner, standing.node.id, session, "came home to be archived", failedBy(await workerIs(session), "came home to be archived"));
		return true;
	};

	const ended = async (tend: Handle, owner: string): Promise<string[]> => {
		const own = await records.read(owner);
		const stations = (own?.nodes ?? []).map((node) => nodeStationId(owner, node.id));
		for (const occupant of own?.nodes.flatMap(occupantsOf) ?? []) await quietly(comeHome(tend, occupant));
		for (const stationId of stations) await quietly(tend.stations.release({ stationId }));
		await records.remove(owner);
		return stations;
	};

	const removed = async (tend: Handle, session: string): Promise<void> => {
		await ended(tend, session);
		const isOf = await workerIs(session);
		const standing = await standingAnywhere(session);
		const standsIn = (record: WorkflowRecord): string | null => (standing !== null && standing.record.owner === record.owner ? standing.node.id : null);
		const touched = (await records.all()).filter((record) => standsIn(record) !== null || record.tasks.some(isStartedBy(isOf)));
		for (const record of touched) await depart(tend, record.owner, standsIn(record), session, "archived", failedBy(isOf, "archived"));
	};

	return { liveEntry, standingAnywhere, brief, moveIn, enterIn, depart, comeHome, ended, removed };
};

export type WorkflowStays<Region, Card> = ReturnType<typeof workflowStays<Region, Card>>;
