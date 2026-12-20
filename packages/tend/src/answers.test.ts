import { expect, test } from "bun:test";

import { whole } from "../../protocol/src/index";
import { done, doneAll, outcomeOf, queued, refused, valueOf } from "./answers";

test("done settles, queued parks on its condition, refused fails: a park is never a failure", () => {
  expect(outcomeOf(done("working", true))).toEqual({ kind: "settled" });
  expect(outcomeOf(queued("the person to answer", "gate"))).toEqual({
    kind: "parked",
    condition: { waitsFor: "the person to answer", on: { kind: "gate" } },
  });
  expect(outcomeOf(refused("denied", "not yours"))).toEqual({
    kind: "failed",
    refusal: { kind: { kind: "denied" }, why: "not yours" },
  });
});

test("a refusal that carries more than its kind is written whole", () => {
  expect(
    refused({ kind: "unknown", closest: ["hours.now"] }, "no such call"),
  ).toEqual({
    kind: "refused",
    refusal: {
      kind: { kind: "unknown", closest: ["hours.now"] },
      why: "no such call",
    },
  });
});

test("a done answer must say what happened", () => {
  expect(doneAll({ drawn: "plan", region: "canvas" })).toEqual({
    kind: "done",
    done: { drawn: "plan", region: "canvas" } as never,
  });
  expect(() => doneAll({})).toThrow("must say what happened");
});

test("a typed wrapper answers the value, or the answer whole so a queued call parks its caller", () => {
  expect(valueOf(done("count", 3), "count", whole)).toEqual({
    kind: "value",
    value: 3,
  });
  const held = valueOf(queued("the gate", "gate"), "count", whole);
  expect(held).toEqual(queued("the gate", "gate") as typeof held);
  expect(held.kind !== "value" && outcomeOf(held).kind).toBe("parked");
  expect(valueOf(done("count", "three"), "count", whole).kind).toBe("refused");
  expect(valueOf(done("total", 3), "count", whole).kind).toBe("refused");
});
