const LEAD_ID = "lead";

export const PROJECT_LEAD_KIND = "project-lead";

export const LEADS_KIND = "leads";

export const STATION_TROUBLE_TAG = "station-trouble";

export const RETIRED_STATION_LEADS_KIND = "station-leads";

export const leadRefOf = (kind: string) => ({ kind, id: LEAD_ID });

export const isLeadRef = (ref: { readonly kind: string; readonly id: string }): boolean => ref.id === LEAD_ID || ref.kind === PROJECT_LEAD_KIND;

export const isAmongLeads = (refs: readonly { readonly kind: string }[]): boolean =>
	refs.some((ref) => ref.kind === LEADS_KIND) && !refs.some((ref) => ref.kind === RETIRED_STATION_LEADS_KIND);

/** A lead or a station's long-lived session, by the refs it wears: a station lead, a project lead, or one among the leads. */
export const isLeadSession = (session: { readonly refs?: readonly { readonly kind: string; readonly id: string }[] }): boolean =>
	isAmongLeads(session.refs ?? []) || (session.refs ?? []).some(isLeadRef);
