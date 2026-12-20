import type { CommandKind } from "../../../protocol/src/index";
import type { KindOf } from "../commands";

const DEPTH = 3;

const CHILDREN = 32;

const stringsOf = (
  value: unknown,
  depth: number,
  seen: Set<object>,
): readonly string[] => {
  if (typeof value === "string") return [value];
  if (
    depth === 0 ||
    typeof value !== "object" ||
    value === null ||
    seen.has(value)
  )
    return [];
  seen.add(value);
  const children = Array.isArray(value) ? value : Object.values(value);
  return children
    .slice(0, CHILDREN)
    .flatMap((child) => stringsOf(child, depth - 1, seen));
};

const handedOver = (handed: readonly string[], path: string): boolean =>
  handed.some((folder) => path.startsWith(`${folder}/`));

export const skillKind =
  (handed: readonly string[]): KindOf =>
  (fields): CommandKind => {
    if (fields.source !== "skill") return "command";
    const read = [
      ...stringsOf(fields.location, DEPTH, new Set()),
      ...stringsOf(fields.sourceInfo, DEPTH, new Set()),
    ];
    return read.some((path) => handedOver(handed, path))
      ? "tendSkill"
      : "ownSkill";
  };
