import {
  decodedOr,
  list,
  TendyId,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { PartKey, Writer } from "../state/index";

const UNPROVIDED = partKey(["roster", "unprovided"]);

export type Unprovided = {
  has(tendy: TendyId): boolean;
  all(): readonly TendyId[];
  add(tendy: TendyId): void;
  holdsWords(tendy: TendyId): boolean;
  keepWords(tendy: TendyId): void;
  wordsGo(tendy: TendyId): void;
  delete(tendy: TendyId): void;
};

export const openUnprovided = (
  writer: Pick<Writer, "doc" | "commit">,
  background: (what: string, work: () => Promise<void>) => void,
): Unprovided => {
  const holdsWords = new Map<TendyId, boolean>(
    decodedOr(list(TendyId), writer.doc().part(UNPROVIDED), []).map((one) => [
      one,
      true,
    ]),
  );
  const keep = (): void =>
    background("keeping whose words wait for a provider", async () => {
      await writer.commit(
        () =>
          new Map<PartKey, Json | null>([
            [
              UNPROVIDED,
              [...holdsWords].flatMap(([one, words]) => (words ? [one] : [])),
            ],
          ]),
      );
    });
  return {
    has: (tendy) => holdsWords.has(tendy),
    all: () => [...holdsWords.keys()],
    add: (tendy) => {
      if (!holdsWords.has(tendy)) holdsWords.set(tendy, false);
    },
    holdsWords: (tendy) => holdsWords.get(tendy) === true,
    keepWords: (tendy) => {
      if (holdsWords.get(tendy) === true) return;
      holdsWords.set(tendy, true);
      keep();
    },
    wordsGo: (tendy) => {
      if (holdsWords.get(tendy) !== true) return;
      holdsWords.set(tendy, false);
      keep();
    },
    delete: (tendy) => {
      const kept = holdsWords.get(tendy);
      holdsWords.delete(tendy);
      if (kept === true) keep();
    },
  };
};
