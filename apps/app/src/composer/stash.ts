import {
  isRecord,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Place } from "../shell/tabs";
import type { SavedDraft } from "./quotes";

export type Stashes = (key: string) => Place;

export const stashKey = (tendy: TendyId): string => `tend.chat.stash.${tendy}`;

export type SendsFrom = "window" | "overlay";

export const sendsKey = (tendy: TendyId, from: SendsFrom): string =>
  `tend.chat.sends.${from}.${tendy}`;

/** Which Tendies have a message on its way, so a page can go on with them all. */
export const sendsOpenKey = (from: SendsFrom): string =>
  `tend.chat.sends.${from}`;

export const draftsKey = (from: SendsFrom): string =>
  `tend.comments.drafts.${from}`;

const parsed = (raw: string): unknown => {
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
};

export const readText = (place: Place): string | null => {
  try {
    return place.read();
  } catch {
    return null;
  }
};

export const readKept = (place: Place): unknown => {
  const raw = readText(place);
  return raw === null ? [] : parsed(raw);
};

export const writeKept = (place: Place, kept: unknown): void => {
  try {
    place.write(JSON.stringify(kept));
  } catch {}
};

const isSavedDraft = (value: unknown): value is SavedDraft => {
  if (typeof value === "string") return true;
  return (
    isRecord(value) &&
    typeof value.reply === "string" &&
    Array.isArray(value.quotes) &&
    value.quotes.length > 0 &&
    value.quotes.every((quote) => typeof quote === "string")
  );
};

export const loadStash = (place: Place): readonly SavedDraft[] => {
  const kept = readKept(place);
  return Array.isArray(kept) ? kept.filter(isSavedDraft) : [];
};

export const saveStash = (place: Place, stash: readonly SavedDraft[]): void =>
  writeKept(place, stash);

export type Stashed = {
  readonly draft: SavedDraft;
  readonly stash: readonly SavedDraft[];
};

export const stashToggle = (
  draft: SavedDraft,
  stash: readonly SavedDraft[],
): Stashed => {
  const words = typeof draft === "string" ? draft.trim() : draft;
  if (words !== "") return { draft: "", stash: [...stash, words] };
  const latest = stash.at(-1);
  return latest === undefined
    ? { draft, stash }
    : { draft: latest, stash: stash.slice(0, -1) };
};

export const stashRestore = (
  draft: SavedDraft,
  stash: readonly SavedDraft[],
  index: number,
): Stashed => {
  const chosen = stash[index];
  if (chosen === undefined) return { draft, stash };
  const rest = stash.filter((_, at) => at !== index);
  const words = typeof draft === "string" ? draft.trim() : draft;
  return { draft: chosen, stash: words === "" ? rest : [...rest, words] };
};

export const stashDiscard = (
  stash: readonly SavedDraft[],
  index: number,
): readonly SavedDraft[] => stash.filter((_, at) => at !== index);
