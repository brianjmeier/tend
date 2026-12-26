import type { Json } from "./decode";
import { SettingId } from "./ids";

export const GATE_SAFETY = SettingId.spelled("gate.safety");

// What the person types to have a garden's gate let every call through.
export const GATE_WORDS = "let every call through";

const plainly = (words: string): string =>
  words.trim().replace(/\s+/g, " ").toLowerCase();

export const typesGateWords = (words: string): boolean =>
  words.split("\n").some((line) => plainly(line) === GATE_WORDS);

// A value not known to keep the gate reviewing counts as letting calls through, so it is asked about and never passed.
export const letsThrough = (id: string, value: Json, above: Json): boolean =>
  id === GATE_SAFETY && (value ?? above) !== "reviewing";

/** Whether a decision's words let through more than the one call they spell. */
export const readsAsPattern = (words: string): boolean =>
  words.includes("*") || words.includes("{cwd}") || words.startsWith("~/");
