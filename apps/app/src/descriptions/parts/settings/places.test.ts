import { describe, expect, test } from "bun:test";

import type { Call } from "../../../../../../packages/client/src/index";
import { TendyId } from "../../../../../../packages/protocol/src/index";
import { placeCallsOn } from "./places";

const UNCALLED: Call = (async () => {
  throw new Error("nothing is asked of a machine this window is not on");
}) as Call;

describe("whether a reviewer can start, read from a window on no machine", () => {
  test("says so in the window's own machine words", async () => {
    expect(
      await placeCallsOn(UNCALLED, null).served(TendyId.spelled("t-moss")),
    ).toEqual({
      kind: "refused",
      why: "This window is not on a machine, so whether a reviewer can start cannot be read here.",
    });
  });
});
