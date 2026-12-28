import { expect, test } from "bun:test";

import { columnOf, type TicketFacts } from "./tickets";

const BEGUN: TicketFacts = { garden: "begun", archived: false, change: "none" };

test("a ticket is New as a draft, Ongoing once begun, In review with its change handed in, and Ongoing again when that is sent back", () => {
  expect([
    columnOf({ ...BEGUN, garden: "draft" }),
    columnOf(BEGUN),
    columnOf({ ...BEGUN, change: "in review" }),
  ]).toEqual(["New", "Ongoing", "In review"]);
});

test("Done means merged, whether its garden still stands or not; an archived garden with no merge is Cancelled", () => {
  expect([
    columnOf({ ...BEGUN, change: "merged" }),
    columnOf({ ...BEGUN, archived: true, change: "merged" }),
    columnOf({ ...BEGUN, archived: true }),
    columnOf({ ...BEGUN, archived: true, change: "in review" }),
    columnOf({ garden: "draft", archived: true, change: "none" }),
  ]).toEqual(["Done", "Done", "Cancelled", "Cancelled", "Cancelled"]);
});
