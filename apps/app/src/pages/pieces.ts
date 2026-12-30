import type { Refused, Waits } from "../../../../packages/client/src/index";
import type {
  PageFilePiece,
  PieceRead,
  WholeRead,
} from "../../../../packages/protocol/src/index";
import { bytesOf } from "../base64";
import { outcomeOf, type Outcome } from "../outcome";

export type Unread = Exclude<Outcome<never>, { readonly kind: "answer" }>;

export const PIECES_TOGETHER = 8;

export const pieceRead = (
  called: PageFilePiece | Refused | Waits,
  unreadable: Unread,
): PieceRead<Unread> => {
  const outcome = outcomeOf(called);
  if (outcome.kind !== "answer") return { kind: "stopped", stopped: outcome };
  try {
    return {
      kind: "piece",
      bytes: bytesOf(outcome.answer.data),
      total: outcome.answer.total,
    };
  } catch {
    return { kind: "stopped", stopped: unreadable };
  }
};

export const wholeRead = (
  read: WholeRead<Unread>,
  unreadable: Unread,
): Outcome<Uint8Array> => {
  if (read.kind === "stopped") return read.stopped;
  if (read.kind === "torn") return unreadable;
  return { kind: "answer", answer: read.bytes };
};
