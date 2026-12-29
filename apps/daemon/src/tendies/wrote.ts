import {
  at,
  decodeWith,
  dict,
  list,
  SayId,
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
import { SAYS_KEPT } from "../turns/recover";

const WROTE = partKey(["wrote-from-here"]);
const messagesOf = (tendy: string) => partKey(["written-messages", tendy]);

const keptIn = (doc: Doc): Readonly<Record<string, At>> => {
  const value = doc.part(WROTE);
  if (value === null) return {};
  const decoded = decodeWith(dict(text, at), value);
  if (decoded.kind === "refused")
    throw new Error(`the part ${WROTE} does not read: ${decoded.why}`);
  return decoded.value;
};

export type Wrote = {
  at(tendy: TendyId): string;
  note(tendy: TendyId, at: At, id?: SayId | null): Promise<void>;
};

export const wroteFromHere = (
  writer: Writer,
  isListed: (tendy: TendyId) => boolean,
  report: Report,
): Wrote => ({
  at: (tendy) => keptIn(writer.doc())[tendy] ?? "",
  note: async (tendy, now, id = null) => {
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
        const changes = new Map<PartKey, Json | null>();
        if (id !== null) {
          const key = messagesOf(tendy);
          const recent = decodeWith(list(SayId), doc.part(key) ?? []);
          if (recent.kind === "refused")
            throw new Error(`the part ${key} does not read: ${recent.why}`);
          if (recent.value.includes(id)) return changes;
          changes.set(key, [...recent.value, id].slice(-SAYS_KEPT));
        }
        const kept = Object.entries(keptOrNone(doc)).filter(([one]) =>
          isListed(one as TendyId),
        );
        changes.set(WROTE, { ...Object.fromEntries(kept), [tendy]: now });
        return changes;
      });
    } catch (error) {
      report(`when the person last wrote to ${tendy} was not kept`, error);
    }
  },
});

export const writtenTo = (
  name: ProcedureName,
  input: unknown,
  { asks, root }: { asks(): readonly Call[]; root(): TendyId | null },
): TendyId | null => {
  if (name === "tendies.say") return (input as { tendy: TendyId }).tendy;
  if (name === "overlay.say") return root();
  if (name !== "asks.answer") return null;
  const { ask, replies, together } = input as Answering;
  if (together || !replies.some((one) => one.words !== "")) return null;
  const found = asks().find((one) => one.id === ask);
  return found?.map === undefined ? (found?.from ?? null) : null;
};
