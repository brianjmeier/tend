import { markOf } from "../src/marked";
import type { WireParts } from "../src/wire";

export type WireBeforeCodecs = Omit<WireParts, "codecs">;

export const beforeCodecsMarkOf = (parts: WireBeforeCodecs): string =>
  markOf(parts);
