import type { FileEdit } from "../../protocol/src/index";
import { fieldsOf, type Fields } from "./fields";

export type Pair = { readonly removed: string; readonly added: string };

const sideLines = (side: string, mark: "-" | "+"): readonly string[] =>
  side === ""
    ? []
    : side
        .replace(/\n$/, "")
        .split("\n")
        .map((line) => `${mark}${line}`);

export const pairsDiff = (pairs: readonly Pair[]): string =>
  pairs
    .flatMap((pair) => [
      ...sideLines(pair.removed, "-"),
      ...sideLines(pair.added, "+"),
    ])
    .join("\n");

type Side =
  | { readonly kind: "absent" }
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "wrong" };

const sideOf = (fields: Fields, name: string): Side => {
  if (!Object.hasOwn(fields, name)) return { kind: "absent" };
  const value = fields[name];
  return typeof value === "string"
    ? { kind: "text", text: value }
    : { kind: "wrong" };
};

const textOf = (side: Side): string => (side.kind === "text" ? side.text : "");

export const pairOf = (
  fields: Fields,
  removed: string,
  added: string,
): Pair | null => {
  const old = sideOf(fields, removed);
  const now = sideOf(fields, added);
  if (
    old.kind === "wrong" ||
    now.kind === "wrong" ||
    (old.kind === "absent" && now.kind === "absent")
  )
    return null;
  return { removed: textOf(old), added: textOf(now) };
};

export const pairsIn = (
  list: unknown,
  removed: string,
  added: string,
): readonly Pair[] | null => {
  if (!Array.isArray(list) || list.length === 0) return null;
  const pairs = list.map((one) => pairOf(fieldsOf(one), removed, added));
  return pairs.every((pair) => pair !== null)
    ? (pairs as readonly Pair[])
    : null;
};

export const unnumbered = (path: string, pairs: readonly Pair[]): FileEdit => ({
  kind: "unnumbered",
  path,
  diff: pairsDiff(pairs),
});
