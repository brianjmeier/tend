import {
  decodedOr,
  nullable,
  text,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey } from "../state/index";

const folderKey = (tendy: TendyId): PartKey => partKey(["folder", tendy]);

export const givenFolderIn = (doc: Doc, tendy: TendyId): string | null =>
  decodedOr(nullable(text), doc.part(folderKey(tendy)), null);

export const folderPart = (
  tendy: TendyId,
  at: string | null,
): readonly [PartKey, Json | null] => [folderKey(tendy), at];
