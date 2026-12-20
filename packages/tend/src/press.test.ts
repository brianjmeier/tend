import { describe, expect, test } from "bun:test";

import {
  pressesOf,
  RegionId,
  TendyId,
  type Json,
  type Maker,
  type Press,
  type View,
} from "../../protocol/src/index";
import { done, queued, refused } from "./answers";
import {
  drawnPresses,
  fieldsTaken,
  heldPress,
  pressEndedOf,
  type PressHeld,
  type Sent,
} from "./press";
import type { ToolInputSchema } from "./tool-schema";

const PLAN = RegionId.spelled("plan");

const DRAWER: Maker = { kind: "tendy", tendy: TendyId.spelled("t-dusk-otter") };

const MERGE: ToolInputSchema = {
  pr: "number",
  method: { type: "string", enum: ["squash", "rebase"] },
  note: { type: "string", optional: true },
};

const schemas: Readonly<Record<string, ToolInputSchema>> = {
  "pr.merge": MERGE,
};

const inputOf = (tool: string): ToolInputSchema | null => schemas[tool] ?? null;

const merge = (input: Json, open: readonly string[]): Press => ({
  label: "Merge",
  tool: "pr.merge",
  input,
  open,
  glyph: null,
});

const drawn = (press: Press): View => ({
  kind: "stack",
  items: [
    { kind: "prose", markdown: "Ready" },
    { kind: "press", ...press },
  ],
});

const sent = (input: Json): Sent => ({
  region: PLAN,
  at: 0,
  label: "Merge",
  tool: "pr.merge",
  input,
});

const held = (press: Press, input: Json): PressHeld =>
  heldPress(
    "dusk otter",
    drawnPresses({ presses: pressesOf(drawn(press)), drawnBy: DRAWER }),
    sent(input),
    inputOf,
  );

const why = (answer: PressHeld): string =>
  answer.kind === "refused" && answer.answer.kind === "refused"
    ? answer.answer.refusal.why
    : `held ${JSON.stringify(answer)}`;

describe("a press with inputs its drawer left open", () => {
  test("runs with the fixed part as drawn and the open part as typed, and hands back the whole input sent", () => {
    const answer = held(merge({ pr: 42 }, ["method", "note"]), {
      pr: 42,
      method: "squash",
      note: "ship it",
    });
    expect(answer).toEqual({
      kind: "held",
      press: merge({ pr: 42 }, ["method", "note"]),
      input: { pr: 42, method: "squash", note: "ship it" },
      drawnBy: DRAWER,
    });
  });

  test("may leave an optional open field empty", () => {
    expect(
      held(merge({ pr: 42 }, ["method", "note"]), { pr: 42, method: "rebase" })
        .kind,
    ).toBe("held");
  });

  test("is refused in words when the fixed part is not the one drawn", () => {
    expect(
      why(held(merge({ pr: 42 }, ["method"]), { pr: 7, method: "squash" })),
    ).toContain("the input is not the one drawn");
  });

  test("is refused in words when it fills a field the drawer did not leave open", () => {
    expect(
      why(
        held(merge({ pr: 42 }, ["note"]), {
          pr: 42,
          method: "squash",
          note: "x",
        }),
      ),
    ).toContain('sent "method", which was not left open');
  });

  test("is refused in the schema's words when what was typed does not fit the tool", () => {
    expect(
      why(held(merge({ pr: 42 }, ["method"]), { pr: 42, method: "merge" })),
    ).toContain('method must be one of "squash", "rebase"');
    expect(why(held(merge({ pr: 42 }, ["method"]), { pr: 42 }))).toContain(
      'The input is missing "method"',
    );
  });

  test("is refused when its tool is not loaded, since nothing says what the open fields take", () => {
    const ghost: Press = {
      label: "Merge",
      tool: "ghost.merge",
      input: { pr: 1 },
      open: ["method"],
      glyph: null,
    };
    const answer = heldPress(
      "dusk otter",
      drawnPresses({ presses: pressesOf(drawn(ghost)), drawnBy: DRAWER }),
      {
        region: PLAN,
        at: 0,
        label: "Merge",
        tool: "ghost.merge",
        input: { pr: 1, method: "squash" },
      },
      inputOf,
    );
    expect(why(answer)).toContain("no tool ghost.merge is loaded here");
  });

  test("is refused when its drawer left fields open over an input that is not a set of fields", () => {
    expect(why(held(merge(42, ["method"]), { method: "squash" }))).toContain(
      "leaves fields open over an input that is not a set of fields",
    );
  });

  test("a press with nothing left open still runs only with the input drawn, whole", () => {
    expect(
      held(merge({ pr: 42, method: "squash" }, []), {
        pr: 42,
        method: "squash",
      }).kind,
    ).toBe("held");
    expect(
      why(
        held(merge({ pr: 42, method: "squash" }, []), {
          pr: 42,
          method: "squash",
          note: "more",
        }),
      ),
    ).toContain("the input is not the one drawn");
  });
});

describe("what each field of a tool takes, as the board reads it", () => {
  test("a choice is picked, a number and a toggle are what they say, words are typed, and a list or a set of fields is written as JSON; each says whether it is needed and its own words", () => {
    const schema: ToolInputSchema = {
      ...MERGE,
      draft: { type: "boolean", description: "Leave it a draft." },
      labels: { type: "array", items: "string", optional: true },
      size: { type: "number", enum: [1, 2] },
    };
    expect(fieldsTaken(schema)).toEqual([
      { name: "pr", required: true, says: null, takes: { kind: "number" } },
      {
        name: "method",
        required: true,
        says: null,
        takes: { kind: "choice", of: ["squash", "rebase"] },
      },
      { name: "note", required: false, says: null, takes: { kind: "text" } },
      {
        name: "draft",
        required: true,
        says: "Leave it a draft.",
        takes: { kind: "toggle" },
      },
      { name: "labels", required: false, says: null, takes: { kind: "json" } },
      {
        name: "size",
        required: true,
        says: null,
        takes: { kind: "choice", of: [1, 2] },
      },
    ]);
  });
});

describe("how a press ended", () => {
  test("a press that waits is kept as waiting, with what it waits for, apart from one that ran or was refused", () => {
    expect([
      pressEndedOf(done("merged", 42)),
      pressEndedOf(refused("denied", "held")),
      pressEndedOf(queued("the devbox", "gate")),
    ]).toEqual([
      { kind: "ran" },
      { kind: "refused", words: "held" },
      { kind: "waits", waitsFor: "the devbox" },
    ]);
  });
});
