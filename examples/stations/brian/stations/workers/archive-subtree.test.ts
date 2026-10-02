/**
 * REL-14: archiving a Worker with sub-Workers. The daemon archives the
 * subtree deepest-first inside the parent's removal hook, and each hook
 * settles its roster entry before the daemon commits that session off the
 * board. Walked through every state the cascade passes, the page, the
 * sidebar's related sessions and the Worker list never stand a sub-Worker
 * on its own.
 */

import { expect, test } from "bun:test";

import { projectWorkers } from "../../lib/worker-projection";
import type { RosterEntry } from "../../lib/worker-roster";
import type { WorkerSession } from "../../lib/worker-tend";
import { presentWorkers } from "./presentation";
import { workersScreen } from "./view-model";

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

/** Every state the cascade passes through: custody stops (rested), the hook
 *  settles the roster, then the daemon commits the session off the board —
 *  each child in turn, the parent last. */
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
