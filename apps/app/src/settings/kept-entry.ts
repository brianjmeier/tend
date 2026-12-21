import { useMemo, useState } from "react";

import {
  isRecord,
  type Json,
  type SettingId,
} from "../../../../packages/protocol/src/index";
import { readText, writeKept } from "../composer/stash";
import type { Place } from "../shell/tabs";
import type { RowAt } from "./row-at";

export type KeptAt = (part: string) => Place;

export type Kept<T> = {
  readonly value: T;
  readonly set: (next: T) => void;
  readonly drop: (fresh: T) => void;
};

const keptIn = (place: Place): unknown => {
  const raw = readText(place);
  if (raw === null) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const useKept = <T>(
  place: Place,
  fresh: T,
  keptOf: (kept: unknown) => T | null,
): Kept<T> => {
  const [value, setValue] = useState<T>(() => keptOf(keptIn(place)) ?? fresh);
  return {
    value,
    set: (next) => {
      setValue(next);
      writeKept(place, next);
    },
    drop: (next) => {
      setValue(next);
      writeKept(place, null);
    },
  };
};

export const dropKept = (place: Place): void => writeKept(place, null);

export const useKeptAt = (at: RowAt, setting: SettingId): KeptAt => {
  const where =
    at.here.kind === "machine" ? `machine.${at.name}` : `garden.${at.here.at}`;
  const { stashes } = at.calls;
  return useMemo(
    () => (part: string) =>
      stashes(`tend.settings.${where}.${setting}.${part}`),
    [stashes, where, setting],
  );
};

export const keptItem = (kept: unknown): Json | null =>
  isRecord(kept) ? (kept as Json) : null;

export type OpenedEntry<At> =
  | { readonly kind: "closed" }
  | { readonly kind: "adding" }
  | { readonly kind: "editing"; readonly at: At };

export const keptOpened =
  <At>(isAt: (at: unknown) => at is At) =>
  (kept: unknown): OpenedEntry<At> | null => {
    if (!isRecord(kept)) return null;
    if (kept["kind"] === "closed" || kept["kind"] === "adding")
      return { kind: kept["kind"] };
    return kept["kind"] === "editing" && isAt(kept["at"])
      ? { kind: "editing", at: kept["at"] }
      : null;
  };
