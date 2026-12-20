import { isRecord } from "../../../../packages/protocol/src/index";

export type Trail<T> = {
  readonly entries: readonly T[];
  readonly at: number;
};

export const EMPTY_TRAIL: Trail<never> = { entries: [], at: -1 };

export const TRAIL_CAP = 50;

export const pushed = <T>(trail: Trail<T>, entry: T): Trail<T> => {
  const entries = [...trail.entries.slice(0, trail.at + 1), entry].slice(
    -TRAIL_CAP,
  );
  return { entries, at: entries.length - 1 };
};

export const visited = <T>(
  trail: Trail<T>,
  entry: T,
  same: (a: T, b: T) => boolean,
): Trail<T> => {
  const standing = trail.entries[trail.at];
  if (standing === undefined || !same(standing, entry))
    return pushed(trail, entry);
  return trail;
};

export const without = <T>(
  trail: Trail<T>,
  gone: (entry: T) => boolean,
  same: (a: T, b: T) => boolean,
): Trail<T> => {
  const kept = trail.entries
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => !gone(entry));
  const joined = kept.filter(
    (one, at) => at === 0 || !same(kept[at - 1]!.entry, one.entry),
  );
  return {
    entries: joined.map(({ entry }) => entry),
    at: joined.filter(({ index }) => index <= trail.at).length - 1,
  };
};

export type Step<T> = { readonly trail: Trail<T>; readonly entry: T };

export const stepped = <T>(
  trail: Trail<T>,
  delta: -1 | 1,
  live: (entry: T) => boolean,
): Step<T> | null => {
  const ahead =
    delta < 0
      ? trail.entries
          .slice(0, Math.max(0, trail.at))
          .map((entry, index) => ({ entry, index }))
          .reverse()
      : trail.entries
          .slice(trail.at + 1)
          .map((entry, index) => ({ entry, index: trail.at + 1 + index }));
  const found = ahead.find(({ entry }) => live(entry));
  return found === undefined
    ? null
    : {
        trail: { entries: trail.entries, at: found.index },
        entry: found.entry,
      };
};

export const parseTrail = <T>(
  value: unknown,
  entryOf: (value: unknown) => T | null,
): Trail<T> | null => {
  if (!isRecord(value)) return null;
  const { entries, at } = value;
  if (!Array.isArray(entries)) return null;
  const read = entries.map(entryOf);
  if (!read.every((entry): entry is T => entry !== null)) return null;
  if (
    typeof at !== "number" ||
    !Number.isInteger(at) ||
    at < -1 ||
    at >= read.length
  )
    return null;
  const dropped = Math.max(0, read.length - TRAIL_CAP);
  return { entries: read.slice(dropped), at: Math.max(-1, at - dropped) };
};
