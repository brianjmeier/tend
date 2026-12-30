import type { Refused, Waits } from "../../../../packages/client/src/index";
import type {
  PageFilePiece,
  PieceRead,
  WholeRead,
} from "../../../../packages/protocol/src/index";
import { bytesOf } from "../base64";
import { outcomeOf, type Outcome } from "../outcome";

type Unread = Exclude<Outcome<never>, { readonly kind: "answer" }>;

const PIECES_TOGETHER = 8;

export const readInPieces = async (
  whole: (
    ask: (at: number) => Promise<PieceRead<Unread>>,
    together: number,
  ) => Promise<WholeRead<Unread>>,
  ask: (at: number) => Promise<PageFilePiece | Refused | Waits>,
  why: string,
): Promise<Outcome<Uint8Array>> => {
  const unreadable: Unread = { kind: "refused", cause: "undecodable", why };
  const read = await whole(async (at) => {
    const outcome = outcomeOf(await ask(at));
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
  }, PIECES_TOGETHER);
  if (read.kind === "stopped") return read.stopped;
  if (read.kind === "torn") return unreadable;
  return { kind: "answer", answer: read.bytes };
};
