import {
  isRecord,
  LISTENERS,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { PartKey, Writer } from "../state/index";
import { choicesIn, HOME_PART } from "./index";

export const KEPT_LISTENERS = partKey(["upgrades", "kept-automations"]);

export const keepListenerDefault = async (writer: Writer): Promise<void> => {
  if (writer.doc().part(KEPT_LISTENERS) !== null) return;
  await writer.commit((doc) => {
    const raw = doc.part(HOME_PART) ?? {};
    if (!isRecord(raw)) throw new Error("Home's settings are not a record");
    const choices = choicesIn(raw);
    const changes = new Map<PartKey, Json>([[KEPT_LISTENERS, true]]);
    if (!Object.hasOwn(choices, LISTENERS))
      changes.set(HOME_PART, { ...choices, [LISTENERS]: "off" });
    return changes;
  });
};
