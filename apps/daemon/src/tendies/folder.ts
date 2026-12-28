import type { Json, TendyId } from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import {
  directKeysUnderIfIndexed,
  type Doc,
  type PartKey,
} from "../state/index";

const FOLDER_PREFIX = "folder/";
const folderKeys = new Map<TendyId, PartKey>();

const folderKey = (tendy: TendyId): PartKey => {
  let key = folderKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["folder", tendy]);
    if (folderKeys.size > 4096) folderKeys.clear();
    folderKeys.set(tendy, key);
  }
  return key;
};

export const givenFolderIn = (doc: Doc, tendy: TendyId): string | null => {
  const indexed = directKeysUnderIfIndexed(doc, FOLDER_PREFIX);
  if (indexed !== null && indexed.length === 0) return null;
  const raw = doc.part(folderKey(tendy));
  return typeof raw === "string" ? raw : null;
};

export const folderPart = (
  tendy: TendyId,
  at: string | null,
): readonly [PartKey, Json | null] => [folderKey(tendy), at];
