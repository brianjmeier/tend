const LEAD_ID = "lead";

export const leadRefOf = (kind: string) => ({ kind, id: LEAD_ID });

export const isLeadRef = (ref: { readonly id: string }): boolean => ref.id === LEAD_ID;
