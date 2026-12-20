import { expect, test } from "bun:test";

import { lineBetween, textsOf } from "../../protocol/src/index";
import { fixture } from "./fake";
import type { Data } from "./index";

const GARDEN = [
  'root = Stack("stack", [ship])',
  'ship = Press("Ship it", "play", @Do("Ship the kitchen to the staging machine now."))',
].join("\n");

const partsSent = (was: Data, now: Data): readonly string[] => {
  const line = JSON.parse(lineBetween(textsOf(was), textsOf(now), 2)) as {
    readonly parts: readonly { readonly part: string }[];
  };
  return line.parts.map((one) => one.part);
};

test("a garden's description travels in a list of its own, so a Tendy's state changing sends the Tendy and not its description, and a description written sends only the description", () => {
  const planted = fixture();
  const tendy = planted.tendies[0]!.id;
  const described: Data = {
    ...planted,
    descriptions: [{ tendy, text: GARDEN, kit: 1 }],
  };
  const working: Data = {
    ...described,
    tendies: described.tendies.map((one) =>
      one.id === tendy
        ? {
            ...one,
            state: { kind: "working", verb: "shipping", silentFor: null },
            line: "Shipping.",
          }
        : one,
    ),
  };
  const rewritten: Data = {
    ...working,
    descriptions: [{ tendy, text: `${GARDEN}\n`, kit: 1 }],
  };
  expect([
    partsSent(described, working),
    lineBetween(textsOf(described), textsOf(working), 2).includes(
      "Ship the kitchen",
    ),
    partsSent(working, rewritten),
  ]).toEqual([["tendies"], false, ["descriptions"]]);
});
