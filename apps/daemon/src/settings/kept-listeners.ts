import {
  isRecord,
  LISTENERS,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import { directKeysUnder, type PartKey, type Writer } from "../state/index";
import { HOME_PART, OLD_LISTENERS } from "./index";

// Keep the original marker so an updated Home that inherited On stays on.
export const KEPT_LISTENERS = partKey(["upgrades", "kept-automations"]);

// Run on every machine before applying the older change of Home's default.
export const renameListenerSwitch = async (writer: Writer): Promise<void> => {
  await writer.commit((doc) => {
    const changes = new Map<PartKey, Json>();
    const gardens = directKeysUnder(
      doc,
      `${partKey(["settings", "gardens"])}/`,
    );
    for (const key of [HOME_PART, ...gardens]) {
      const choices = doc.part(key);
      if (!isRecord(choices)) continue;
      const { [OLD_LISTENERS]: old, ...rest } = choices;
      if (old !== undefined) changes.set(key, { [LISTENERS]: old, ...rest });
    }
    return changes;
  });
};

// An update must not start scheduled work in a Home that relied on the old
// default. Save that value once so resetting it later uses the new default.
export const keepListenerDefault = async (writer: Writer): Promise<void> => {
  if (writer.doc().part(KEPT_LISTENERS) !== null) return;
  await writer.commit((doc) => {
    const choices = doc.part(HOME_PART) ?? {};
    if (!isRecord(choices)) throw new Error("Home's settings are not a record");
    const changes = new Map<PartKey, Json>([[KEPT_LISTENERS, true]]);
    if (!Object.hasOwn(choices, LISTENERS))
      changes.set(HOME_PART, { ...choices, [LISTENERS]: "off" });
    return changes;
  });
};
