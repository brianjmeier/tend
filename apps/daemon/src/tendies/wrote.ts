import {
  at,
  decodeWith,
  dict,
  text,
  type Answering,
  type At,
  type Call,
  type Json,
  type ProcedureName,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Report } from "../scope/task";
import type { Doc, PartKey, Writer } from "../state/index";

const WROTE = partKey(["wrote-from-here"]);

const keptIn = (doc: Doc): Readonly<Record<string, At>> => {
  const value = doc.part(WROTE);
  if (value === null) return {};
  const decoded = decodeWith(dict(text, at), value);
  if (decoded.kind === "refused")
    throw new Error(`the part ${WROTE} does not read: ${decoded.why}`);
  return decoded.value;
};

/** When the person last wrote to each Tendy from this machine. A linked machine can speak in the person's hand, so what one says they wrote is not in it. */
export type Wrote = {
  /** Throws while the record does not read, which closes what asks. */
  at(tendy: TendyId): string;
  /** Never fails, since the person's words go out whatever becomes of the record. One that does not read is started anew. */
  note(tendy: TendyId, at: At): Promise<void>;
};

export const wroteFromHere = (
  writer: Writer,
  isListed: (tendy: TendyId) => boolean,
  report: Report,
): Wrote => ({
  at: (tendy) => keptIn(writer.doc())[tendy] ?? "",
  note: async (tendy, now) => {
    const keptOrNone = (doc: Doc): Readonly<Record<string, At>> => {
      try {
        return keptIn(doc);
      } catch (error) {
        report(
          "when the person last wrote was unreadable, and starts anew",
          error,
        );
        return {};
      }
    };
    try {
      await writer.commit((doc) => {
        const kept = Object.entries(keptOrNone(doc)).filter(([one]) =>
          isListed(one as TendyId),
        );
        return new Map<PartKey, Json | null>([
          [WROTE, { ...Object.fromEntries(kept), [tendy]: now }],
        ]);
      });
    } catch (error) {
      report(`when the person last wrote to ${tendy} was not kept`, error);
    }
  },
});

/** Whom the person writes to with this request, or null when it holds no words of theirs. Picking an option of a card is no writing. */
export const writtenTo = (
  name: ProcedureName,
  input: unknown,
  { asks, root }: { asks(): readonly Call[]; root(): TendyId | null },
): TendyId | null => {
  if (name === "tendies.say") return (input as { tendy: TendyId }).tendy;
  if (name === "overlay.say") return root();
  if (name !== "asks.answer") return null;
  const { ask, replies, together } = input as Answering;
  // The map owner records each direct recipient after validating the whole
  // submission. Its anchor alone says nothing about who received words.
  if (together || !replies.some((one) => one.words !== "")) return null;
  const found = asks().find((one) => one.id === ask);
  return found?.map === undefined ? (found?.from ?? null) : null;
};
