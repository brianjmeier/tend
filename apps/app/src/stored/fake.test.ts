import { describe } from "bun:test";

import { storedContract } from "./contract";
import { fakeStored } from "./fake";

describe("the stand-in for the person's stored facts", () => {
  storedContract("one stand-in shared by two windows", async () => {
    const shared = fakeStored();
    return {
      one: shared,
      other: shared,
      cut: async () => shared.cut(),
      mend: async () => shared.mend(),
    };
  });
});
