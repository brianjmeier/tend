import type { ActionCaller } from "tend";

import { callerRefsOf, callerStationOf } from "./caller";
import { FIXERS_LEAD } from "./pr-station/lease-targets";

export const REVIEWERS_LEAD_REF = "reviewers-lead";

const LEAD_REF_OF_STATION: ReadonlyMap<string, string> = new Map([["workers", "workers-lead"], ["fixers", FIXERS_LEAD.ref], ["reviewers", REVIEWERS_LEAD_REF]]);

export const wearsItsStationsLeadRef = (stationId: string, refs: readonly { readonly kind: string; readonly id: string }[]): boolean => {
	const kind = LEAD_REF_OF_STATION.get(stationId);
	return kind !== undefined && refs.some((ref) => ref.id === "lead" && ref.kind === kind);
};

export const isStationLeadCaller = (caller: ActionCaller): boolean => {
	const stationId = callerStationOf(caller);
	return stationId !== null && wearsItsStationsLeadRef(stationId, callerRefsOf(caller));
};
