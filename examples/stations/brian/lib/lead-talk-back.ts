import type { Tend } from "tend";

import { leadRefOf, LEADS_KIND } from "./lead-ref";
import type { RosterEntry } from "./roster-entry";
import { createTalkBack, type TalkBackFailure } from "./talk-back";
import { createRosterFile, type RosterUpkeep } from "./worker-roster";
import type { WorkerSession, WorkerTend } from "./worker-tend";

export type StandingLead = { slot: string; station: string; name: string; session: WorkerSession };

type TalkBackTend = WorkerTend & { sessions: Pick<Tend["sessions"], "peers"> };

const standingEntryOf = (lead: StandingLead): RosterEntry => ({
	slot: lead.slot, role: "frontline", origin: { kind: "station", stationId: lead.station, goal: lead.name }, supervisor: null, root: lead.slot, goal: lead.name, sessionId: lead.session.id, workspace: { mode: "foreign" },
});

export const createLeadTalkBack = ({ root, name, upkeep }: { root: string; name: string; upkeep: RosterUpkeep }) => {
	const roster = createRosterFile({ root, name, catalog: {}, upkeep });
	const talkBack = createTalkBack({ roster, noun: "Lead" });
	return {
		pass: async (tend: TalkBackTend, leads: readonly StandingLead[], sessions: readonly WorkerSession[]): Promise<TalkBackFailure[]> => {
			if (leads.length === 0) return [];
			const entries = await roster.entries();
			const moved = leads.filter((lead) => entries.find((entry) => entry.slot === lead.slot)?.sessionId !== lead.session.id);
			if (moved.length > 0) await roster.mutate((current) => ({ entries: [...current.filter((entry) => !moved.some((lead) => lead.slot === entry.slot)), ...moved.map(standingEntryOf)], result: undefined }));
			const reach = new Set((await tend.sessions.peers(leadRefOf(LEADS_KIND))).sessions.filter((peer) => !peer.archived).map((peer) => peer.id));
			return talkBack.pass(tend, new Map(sessions.map((session) => [session.id, session])), await roster.entries(), reach);
		},
	};
};
