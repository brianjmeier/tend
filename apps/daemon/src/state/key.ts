import type { NameRefusal } from "../../../../packages/world/src/index";

declare const brand: unique symbol;

export type PartKey = string & { readonly [brand]: "PartKey" };

const SEGMENT = /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/;
export const PART_KEY_LONGEST = 512;

export const parsePartKey = (text: string): PartKey | NameRefusal =>
  text.length <= PART_KEY_LONGEST &&
  text
    .split("/")
    .every((segment) => SEGMENT.test(segment) && !segment.includes(".."))
    ? (text as PartKey)
    : { kind: "refused", name: "part key", text };

export const isPartKey = (found: PartKey | NameRefusal): found is PartKey =>
  typeof found === "string";
