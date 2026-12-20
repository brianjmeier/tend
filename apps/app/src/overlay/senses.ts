import {
  refusal,
  type Call,
  type Refused,
} from "../../../../packages/client/src/index";
import {
  NEEDED_BY,
  notAllowedOf,
  OVERLAY_LISTEN_SETTING,
  OVERLAY_WATCH_SETTING,
  type Sense,
} from "../../../../packages/protocol/src/overlay";
import type { Json, SettingId } from "../../../../packages/protocol/src/index";
import { outcomeOf } from "../outcome";

const SENSE_OF: Readonly<Record<string, Sense>> = {
  [OVERLAY_LISTEN_SETTING]: "hearing",
  [OVERLAY_WATCH_SETTING]: "seeing",
};

export const senseTurnedOn = (
  id: SettingId,
  value: Json | null,
): Sense | null => (value === true ? (SENSE_OF[id] ?? null) : null);

export const notAllowedWords = (missing: readonly string[]): string =>
  `macOS did not allow ${missing.join(", ")}, so it stays off. Allow Tend in System Settings under Privacy & Security, then turn it on again.`;

export const sensesFirst =
  <T>(call: Call, write: (id: SettingId, value: Json | null) => Promise<T>) =>
  async (id: SettingId, value: Json | null): Promise<T | Refused> => {
    const sense = senseTurnedOn(id, value);
    if (sense === null) return write(id, value);
    const asked = outcomeOf(await call("overlay.allow", { senses: [sense] }));
    if (asked.kind !== "answer") return refusal("invalid", asked.why);
    const missing = notAllowedOf(asked.answer, NEEDED_BY[sense]);
    return missing.length === 0
      ? write(id, value)
      : refusal("invalid", notAllowedWords(missing));
  };
