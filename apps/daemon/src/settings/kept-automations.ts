import { isRecord, type Json } from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { PartKey, Writer } from "../state/index";
import { HOME_PART } from "./index";
import { AUTOMATIONS } from "./tend";

export const KEPT_AUTOMATIONS = partKey(["upgrades", "kept-automations"]);

// An update must not start scheduled work in a Home that relied on the old
// default. Save that value once so resetting it later uses the new default.
export const keepAutomations = async (writer: Writer): Promise<void> => {
  if (writer.doc().part(KEPT_AUTOMATIONS) !== null) return;
  await writer.commit((doc) => {
    const choices = doc.part(HOME_PART) ?? {};
    if (!isRecord(choices)) throw new Error("Home's settings are not a record");
    const changes = new Map<PartKey, Json>([[KEPT_AUTOMATIONS, true]]);
    if (!Object.hasOwn(choices, AUTOMATIONS))
      changes.set(HOME_PART, { ...choices, [AUTOMATIONS]: "off" });
    return changes;
  });
};
