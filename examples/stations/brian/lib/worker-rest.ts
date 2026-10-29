import { omit } from "./decode";
import type { RosterEntry } from "./roster-entry";
import { finalMessageOf, restedAtOf, type WorkerTranscript } from "./worker-diagnostics";
import { laneAtRest, laneWorking } from "./worker-projection";
import type { Seen } from "./worker-tend";

type RestReader = { sessions: { transcript(input: { id: string }): Promise<WorkerTranscript> } };
type RestRoster = { patch(slot: string, change: (entry: RosterEntry) => RosterEntry): Promise<void> };

const restOf = async (tend: RestReader, sessionId: string, now: () => string): Promise<NonNullable<RosterEntry["rested"]>> => {
	try {
		const snapshot = await tend.sessions.transcript({ id: sessionId });
		return { at: restedAtOf(snapshot) ?? now(), said: finalMessageOf(snapshot) };
	} catch {
		return { at: now(), said: null };
	}
};

export const noteRests = async (tend: RestReader, roster: RestRoster, sessions: Seen, entries: readonly RosterEntry[], now: () => string): Promise<void> => {
	for (const entry of entries) {
		const id = entry.sessionId;
		if (entry.archived === true || id === undefined) continue;
		const session = sessions.get(id);
		if (entry.rested === undefined && laneAtRest(session)) {
			const rested = await restOf(tend, id, now);
			await roster.patch(entry.slot, (current) => (current.sessionId === id ? { ...current, rested } : current));
		}
		if (entry.rested !== undefined && laneWorking(session)) await roster.patch(entry.slot, (current) => (current.sessionId === id ? omit(current, "rested") : current));
	}
};
