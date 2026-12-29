import type { Json } from "./decode";
import { SettingId } from "./ids";

export const GATE_SAFETY = SettingId.spelled("gate.safety");

export const GATE_WORDS = "let every call through";

const plainly = (words: string): string =>
  words.trim().replace(/\s+/g, " ").toLowerCase();

export const typesGateWords = (words: string): boolean =>
  words.split("\n").some((line) => plainly(line) === GATE_WORDS);

export const letsThrough = (id: string, value: Json, above: Json): boolean =>
  id === GATE_SAFETY && (value ?? above) !== "reviewing";

export const readsAsPattern = (words: string): boolean =>
  words.includes("*") || words.includes("{cwd}") || words.startsWith("~/");
