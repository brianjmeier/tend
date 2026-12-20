import {
  decodedOr,
  readingAt,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { TIP, type ReadingAt } from "../../../../packages/world/src/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey } from "../state/index";

export const readsKey = (tendy: TendyId): PartKey => partKey(["reads", tendy]);

export const readsIn = (doc: Doc, tendy: TendyId): ReadingAt =>
  decodedOr(readingAt, doc.part(readsKey(tendy)), TIP);

export const readsPart = (
  tendy: TendyId,
  reads: ReadingAt,
): readonly [PartKey, Json | null] => [
  readsKey(tendy),
  reads.kind === "tip" ? null : reads,
];
