import { expect, test } from "bun:test";

import { goneMethodNotes, unknownCallWords } from "./old-calls";

test("code that calls what tend no longer has is noted once by name; code that looks for it first, or only writes about it, is not", () => {
  const notes = (code: string) => goneMethodNotes("Shelf", code).length;
  expect([
    notes("tend.proposeDeletion(id, why)"),
    notes("await held.tend\n  .proposeDeletion (id); tend.proposeDeletion(id)"),
    notes("tend.proposeDeletion?.(id, why)"),
    notes('"call `garden.proposeDeletion` for it"'),
    notes("proposeDeletion(id)"),
    notes("tend.end(id, why)"),
  ]).toEqual([1, 1, 0, 0, 0, 0]);
});

test("a call to the tool that is gone is answered with who asks now", () => {
  expect(unknownCallWords("garden.proposeDeletion", "no such tool")).toBe(
    "no such tool: Tend now asks the person itself whether to delete or keep a Tendy that ended",
  );
});
