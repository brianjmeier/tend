/** Where a ticket stands. A ticket is a garden, so nobody sets this: it follows from the garden and its change. */
export const COLUMNS = [
  "New",
  "Ongoing",
  "In review",
  "Done",
  "Cancelled",
] as const;

export type Column = (typeof COLUMNS)[number];

export type TicketFacts = {
  readonly garden: "draft" | "begun";
  readonly archived: boolean;
  readonly change: "none" | "in review" | "merged";
};

/** Done means merged, also when its garden was archived first. */
export const columnOf = ({ garden, archived, change }: TicketFacts): Column => {
  if (change === "merged") return "Done";
  if (archived) return "Cancelled";
  if (garden === "draft") return "New";
  return change === "in review" ? "In review" : "Ongoing";
};
