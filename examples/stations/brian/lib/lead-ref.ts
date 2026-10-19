const LEAD_ID = "lead";

export const PROJECT_LEAD_KIND = "project-lead";

export const STATION_LEADS_KIND = "station-leads";

export const leadRefOf = (kind: string) => ({ kind, id: LEAD_ID });

export const isLeadRef = (ref: { readonly kind: string; readonly id: string }): boolean => ref.id === LEAD_ID || ref.kind === PROJECT_LEAD_KIND;
