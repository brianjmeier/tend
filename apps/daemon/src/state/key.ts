import type { NameRefusal } from "../../../../packages/world/src/index";

declare const brand: unique symbol;

export type PartKey = string & { readonly [brand]: "PartKey" };

const SEGMENT = /^[a-z0-9]([a-z0-9._-]*[a-z0-9])?$/;

export const isSegment = (text: string): boolean =>
  SEGMENT.test(text) && !text.includes("..");

export const parsePartKey = (text: string): PartKey | NameRefusal =>
  text.split("/").every(isSegment)
    ? (text as PartKey)
    : { kind: "refused", name: "part key", text };

export const isPartKey = (found: PartKey | NameRefusal): found is PartKey =>
  typeof found === "string";
