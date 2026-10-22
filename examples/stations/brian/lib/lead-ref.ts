const LEAD_ID = "lead";

export const PROJECT_LEAD_KIND = "project-lead";

export const LEADS_KIND = "leads";

export const STATION_TROUBLE_TAG = "station-trouble";

export const RETIRED_STATION_LEADS_KIND = "station-leads";

export const leadRefOf = (kind: string) => ({ kind, id: LEAD_ID });

export const isLeadRef = (ref: { readonly kind: string; readonly id: string }): boolean => ref.id === LEAD_ID || ref.kind === PROJECT_LEAD_KIND;

export const isAmongLeads = (refs: readonly { readonly kind: string }[]): boolean =>
	refs.some((ref) => ref.kind === LEADS_KIND) && !refs.some((ref) => ref.kind === RETIRED_STATION_LEADS_KIND);
