import { expect, test } from "bun:test";

import { shippedProblemsIn } from "../../../../packages/kit/src/check";
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone";
import { EVERY_CALL, offeredBy } from "../../../../packages/view/src/offered";
import * as archive from "./archive";
import * as frame from "./frame";
import * as garden from "./garden";
import * as health from "./health";
import * as settings from "./settings";
import * as talks from "./talks";

const SHIPPED = [archive, frame, garden, health, settings, talks];

const texts = (shipped: Readonly<Record<string, unknown>>): readonly string[] =>
  Object.values(shipped).flatMap((one) => {
    if (typeof one === "string") return [one];
    if (typeof one === "function")
      return [
        offeredBy(EVERY_CALL),
        offeredBy((name) => PHONE_CALLS.has(name)),
      ].map((offered) => String(one(offered)));
    return [];
  });

test("every description Tend ships is one the kit draws whole", () => {
  const every = SHIPPED.flatMap(texts);
  expect([
    every.length,
    every.filter((text) => shippedProblemsIn(text).length > 0),
  ]).toEqual([11, []]);
});
