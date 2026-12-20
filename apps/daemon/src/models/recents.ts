import {
  decodeWith,
  list,
  RECENT_AT_MOST,
  recentModel,
  type Json,
  type RecentModel,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey, Writer } from "../state/index";

export type Recents = {
  list(): readonly RecentModel[];
  note(model: RecentModel): Promise<void>;
};

const RECENTS = partKey(["models", "recents"]);

const same = (one: RecentModel, other: RecentModel): boolean =>
  one.program === other.program && one.model === other.model;

const keptIn = (doc: Doc): readonly RecentModel[] => {
  const value = doc.part(RECENTS);
  if (value === null) return [];
  const decoded = decodeWith(list(recentModel), value);
  if (decoded.kind === "refused")
    throw new Error(`the models part ${RECENTS} does not read: ${decoded.why}`);
  return decoded.value;
};

export const recents = (writer: Writer): Recents => ({
  list: () => keptIn(writer.doc()),
  note: async (model) => {
    const first = keptIn(writer.doc())[0];
    if (first !== undefined && same(first, model)) return;
    await writer.commit((doc) => {
      const kept = [
        { program: model.program, model: model.model },
        ...keptIn(doc).filter((one) => !same(one, model)),
      ].slice(0, RECENT_AT_MOST);
      return new Map<PartKey, Json | null>([[RECENTS, kept]]);
    });
  },
});
