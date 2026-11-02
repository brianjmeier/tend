
import { expect, test } from "bun:test";

import { onPage, projectWorkers } from "./lib/worker-projection";
import type { RosterEntry } from "./lib/worker-roster";
import type { WorkerSession } from "./lib/worker-tend";
import { presentWorkers } from "./presentation";
import { workersScreen } from "./view-model";
import { NO_CODE, topRowsOf } from "./view-model-rows";

const PARENT = "session-parent";
const CHILDREN = ["one", "two", "three"] as const;

const parent: RosterEntry = {
	slot: "parent", sessionId: PARENT, role: "frontline", origin: { kind: "user" }, supervisor: null, root: "parent", goal: "Lead", workspace: { mode: "conversation" },
};
const child = (slot: string): RosterEntry => ({
	slot, sessionId: `session-${slot}`, role: "background", origin: { kind: "session", sessionId: PARENT }, supervisor: PARENT, root: "parent", goal: `Sub ${slot}`, workspace: { mode: "conversation" },
});
const sessionOf = (entry: RosterEntry, alive: boolean): WorkerSession => ({ id: entry.sessionId!, displayName: `worker:${entry.slot} · ${entry.goal}`, alive });

type Moment = { label: string; entries: RosterEntry[]; sessions: WorkerSession[] };

const cascade = (): Moment[] => {
	const entries = new Map<string, RosterEntry>([parent, ...CHILDREN.map(child)].map((entry) => [entry.slot, entry]));
	const sessions = new Map<string, WorkerSession>([...entries.values()].map((entry) => [entry.slot, sessionOf(entry, true)]));
	const moments: Moment[] = [];
	const mark = (label: string) => moments.push({ label, entries: [...entries.values()], sessions: [...sessions.values()] });
	const archive = (slot: string) => {
		sessions.set(slot, sessionOf(entries.get(slot)!, false));
		mark(`${slot} rested`);
		entries.set(slot, { ...entries.get(slot)!, archived: true });
		mark(`${slot} settled`);
		sessions.delete(slot);
		mark(`${slot} committed`);
	};
	mark("before");
	sessions.set("parent", sessionOf(parent, false));
	mark("parent rested");
	for (const slot of CHILDREN) archive(slot);
	entries.set("parent", { ...parent, archived: true });
	mark("parent settled");
	sessions.delete("parent");
	mark("parent committed");
	return moments;
};

test("through the whole cascade the page never draws a sub-Worker loose or as a top of its own", () => {
	for (const moment of cascade()) {
		const projection = projectWorkers(moment.entries, moment.sessions);
		const screen = workersScreen(projection, moment.sessions);
		expect({ moment: moment.label, loose: screen.loose }).toEqual({ moment: moment.label, loose: [] });
		expect({ moment: moment.label, tops: screen.tops.map((top) => top.slot) }).toEqual({
			moment: moment.label,
			tops: moment.sessions.some((session) => session.id === PARENT) ? ["parent"] : [],
		});
	}
});

test("through the whole cascade every sub-Worker still on the board is related to its parent, never to no one", () => {
	for (const moment of cascade()) {
		const projection = projectWorkers(moment.entries, moment.sessions);
		const related = presentWorkers({ draw: projection } as never).relatedSessions ?? [];
		const onBoard = moment.sessions.filter((session) => session.id !== PARENT).map((session) => session.id);
		const tethered = related.filter((entry) => entry.parent === PARENT).map((entry) => entry.sessionId);
		expect({ moment: moment.label, untethered: onBoard.filter((id) => !tethered.includes(id)) }).toEqual({ moment: moment.label, untethered: [] });
	}
});

test("a Worker the roster settled reads archived only once the board no longer holds its session", () => {
	const settled = { ...child("one"), archived: true };
	const onBoard = projectWorkers([parent, settled], [sessionOf(parent, true), sessionOf(settled, false)]).workers.find((worker) => worker.slot === "one");
	const gone = projectWorkers([parent, settled], [sessionOf(parent, true)]).workers.find((worker) => worker.slot === "one");
	expect([onBoard?.state, onBoard?.supervisor]).toEqual(["returned", PARENT]);
	expect([gone?.state, gone?.retirement]).toEqual(["archived", { kind: "archived" }]);
});

test("a Worker the idle sweep archived whose clone was kept is archived, not open work, and its dead session is drawn neither as a Worker nor loose", () => {
	const kept: RosterEntry = { ...child("one"), role: "frontline", supervisor: null, root: "one", archived: true, cloneRetention: { at: "2026-11-02T08:03:38.268Z", reason: "Local commits or stashes are not covered by the recorded origin refs.", fragment: "local commits outside origin" } };
	const sessions = [sessionOf(parent, true), sessionOf(kept, false)];
	const projection = projectWorkers([parent, kept], sessions);
	expect(projection.workers.find((worker) => worker.slot === "one")?.state).toBe("archived");
	const screen = workersScreen(onPage(projection), sessions);
	expect(screen.tops.map((top) => top.slot)).toEqual(["parent"]);
	expect(screen.loose).toEqual([]);
	const open = topRowsOf(screen, onPage(projection).workers, sessions, NO_CODE, Date.parse("2026-11-02T21:00:00.000Z"));
	expect(open.map((row) => row.slot)).toEqual(["parent"]);
});

test("a draw from before kept clones existed still reads, with no session taken off the loose list", () => {
	const { keptClones: _absent, ...older } = projectWorkers([parent], [sessionOf(parent, true)]);
	expect(workersScreen(older, [sessionOf(parent, true)]).tops.map((top) => top.slot)).toEqual(["parent"]);
});

test("a kept-clone Worker whose session woke again is open work", () => {
	const kept: RosterEntry = { ...child("one"), role: "frontline", supervisor: null, root: "one", archived: true, cloneRetention: { at: "2026-11-02T08:03:38.268Z", reason: "r" } };
	const worker = projectWorkers([kept], [sessionOf(kept, true)]).workers[0]!;
	expect(worker.state).not.toBe("archived");
});
