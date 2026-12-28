import { gardenOfHeldLeases } from "../../../../packages/protocol/src/index";
import {
  directKeysUnder,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";
import { STORED } from "./parts";

export const gardenHeldIn = (key: string): string | null =>
  key.startsWith(STORED) ? gardenOfHeldLeases(key.slice(STORED.length)) : null;

const heldFor = (
  doc: Doc,
  gone: (garden: string) => boolean,
): readonly PartKey[] =>
  directKeysUnder(doc, STORED).filter((key) => {
    const garden = gardenHeldIn(key);
    return garden !== null && gone(garden);
  });

export const dropHeldLeases = async (
  writer: Writer,
  gone: (garden: string) => boolean,
): Promise<void> => {
  if (heldFor(writer.doc(), gone).length === 0) return;
  await writer.commit(
    (doc) => new Map(heldFor(doc, gone).map((key) => [key, null])),
  );
};
