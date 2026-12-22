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
  SENSE_NAMES,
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

const READDED: readonly string[] = [
  SENSE_NAMES.screen,
  SENSE_NAMES.accessibility,
];

export const allowSteps = (missing: readonly string[]): string => {
  const readded = missing.filter((one) => READDED.includes(one));
  const allow = "Allow Tend in System Settings under Privacy & Security.";
  return readded.length === 0
    ? allow
    : `${allow} If Tend is already on under ${readded.join(" or ")}, remove it there and add it again.`;
};

export const notAllowedWords = (missing: readonly string[]): string =>
  `macOS did not allow ${missing.join(", ")}, so it stays off. ${allowSteps(missing)} Then turn it on again here.`;

export type Allowing = (sense: Sense) => Promise<string | null>;

export const allowingOf =
  (call: Call): Allowing =>
  async (sense) => {
    const unallowed = async (
      senses: readonly Sense[],
    ): Promise<{ readonly why: string; readonly asks: boolean } | null> => {
      const asked = outcomeOf(await call("overlay.allow", { senses }));
      if (asked.kind !== "answer") return { why: asked.why, asks: false };
      const missing = notAllowedOf(asked.answer, NEEDED_BY[sense]);
      return missing.length === 0
        ? null
        : {
            why: `macOS did not allow ${missing.join(", ")}. Allow Tend in System Settings under Privacy & Security.`,
            asks: true,
          };
    };
    const already = await unallowed([]);
    if (already === null || !already.asks) return already?.why ?? null;
    return (await unallowed([sense]))?.why ?? null;
  };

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
