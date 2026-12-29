import { expect, test } from "bun:test";

import { TendyId } from "../../protocol/src/index";
import { listenerSwitchShownIn } from "./listener-switch";
import { fixture } from "./fake";

const at = (id: string) => TendyId.spelled(id);

test("the board shows the listener switch at Home and where it differs from the parent", () => {
  const data = fixture();
  expect([
    listenerSwitchShownIn(data, at("t-juniper")),
    listenerSwitchShownIn(data, at("t-moss")),
    listenerSwitchShownIn(data, at("t-fern")),
    listenerSwitchShownIn(data, at("t-tidal-wren")),
  ]).toEqual(["off", "on", null, "off"]);
  const allOn = {
    ...data,
    listenerSwitches: data.listenerSwitches.map((one) => ({
      ...one,
      value: "on" as const,
    })),
  };
  expect([
    listenerSwitchShownIn(allOn, at("t-juniper")),
    listenerSwitchShownIn(allOn, at("t-moss")),
  ]).toEqual(["on", null]);
});
