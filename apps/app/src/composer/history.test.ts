import { describe, expect, test } from "bun:test";

import { historyStep } from "./history";

describe("the composer's sent history", () => {
  test("browsing preserves the draft's selected passage without interpreting a typed greater-than sign", () => {
    const history = ["> 5 plants"];
    const reply = { quotes: ["Shelf plan:"], reply: "keep this" };
    const up = historyStep(history, null, reply, -1)!;
    expect(up.draft).toBe("> 5 plants");
    expect(historyStep(history, up.browse, up.draft, 1)?.draft).toEqual(reply);
  });

  test("↑ walks back from the draft, ↓ walks forward, and past the newest the draft returns", () => {
    const history = ["first", "second"];
    const up = historyStep(history, null, "typing", -1)!;
    expect(up).toEqual({
      draft: "second",
      browse: { history, index: 1, held: "typing" },
    });
    const upAgain = historyStep(history, up.browse, up.draft, -1)!;
    expect(upAgain.draft).toBe("first");
    expect(historyStep(history, upAgain.browse, upAgain.draft, -1)).toBeNull();
    const down = historyStep(history, upAgain.browse, upAgain.draft, 1)!;
    expect(down.draft).toBe("second");
    expect(historyStep(history, down.browse, down.draft, 1)).toEqual({
      draft: "typing",
      browse: null,
    });
  });

  test("↓ with nothing recalled, or ↑ with no history, leaves the caret its own", () => {
    expect(historyStep(["a"], null, "typing", 1)).toBeNull();
    expect(historyStep([], null, "typing", -1)).toBeNull();
  });

  test("editing a recalled entry makes it the draft", () => {
    const history = ["first", "second"];
    const up = historyStep(history, null, "typing", -1)!;
    expect(historyStep(history, up.browse, "second, edited", -1)).toEqual({
      draft: "second",
      browse: { history, index: 1, held: "second, edited" },
    });
  });

  test("a list trimmed under the walk by another device's send still walks back to the draft", () => {
    const up = historyStep(["first", "second"], null, "typing", -1)!;
    const upAgain = historyStep(["first", "second"], up.browse, up.draft, -1)!;
    const trimmed = ["second", "from the phone"];
    const down = historyStep(trimmed, upAgain.browse, upAgain.draft, 1)!;
    expect(down.draft).toBe("second");
    expect(historyStep(trimmed, down.browse, down.draft, 1)).toEqual({
      draft: "typing",
      browse: null,
    });
  });
});
