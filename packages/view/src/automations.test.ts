import { expect, test } from "bun:test";

import { TendyId } from "../../protocol/src/index";
import { automationsSaidIn } from "./automations";
import { fixture } from "./fake";

const at = (id: string) => TendyId.spelled(id);

test("Automations is said at Home, and in a garden only where it differs from the garden above; a garden that inherits says nothing", () => {
  const data = fixture();
  expect([
    automationsSaidIn(data, at("t-juniper")),
    automationsSaidIn(data, at("t-moss")),
    automationsSaidIn(data, at("t-fern")),
    automationsSaidIn(data, at("t-tidal-wren")),
  ]).toEqual(["off", "on", null, "off"]);
  const allOn = {
    ...data,
    automations: data.automations.map((one) => ({
      ...one,
      automations: "on" as const,
    })),
  };
  expect([
    automationsSaidIn(allOn, at("t-juniper")),
    automationsSaidIn(allOn, at("t-moss")),
  ]).toEqual(["on", null]);
});
