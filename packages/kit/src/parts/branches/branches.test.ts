import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { Branches } from "./branches";

describe("Branches", () => {
  test("accepts options and versions modes with 2 to 8 Branches", () => {
    expect(said(Branches.sample.text)).toEqual([]);
    const versions = inStack(
      'Branches("Sync design", "versions", [Branch("v1 · Polling", "Polls every 5 s.", "previous", [Text("Initial version.")]), Branch("v2 · Push", "Pushes sealed batches.", ["current", "good"], [Text("Updated design.")])])',
    );
    expect(said(versions)).toEqual([]);
  });

  test("refuses fewer than 2 Branches or a tone-only state", () => {
    expect(
      said(
        inStack(
          'Branches("Alone", "options", [Branch("Only", "", "", [Text("Hi")])])',
        ),
      ).join("\n"),
    ).toContain("at least 2 Branch children");
    expect(
      said(
        inStack(
          'Branches("Bad", "options", [Branch("A", "", "good", [Text("A")]), Branch("B", "", "", [Text("B")])])',
        ),
      ).join("\n"),
    ).toContain("is a tone and says nothing alone");
  });
});
