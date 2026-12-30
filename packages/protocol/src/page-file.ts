import { struct, text, whole } from "./decode";
import { PageId, TendyId } from "./ids";

export const PAGE_FILE_BYTES = 8 * 1024 * 1024;

export const PAGE_PIECE_BYTES = 128 * 1024;

export type PageFileAsked = {
  readonly tendy: TendyId;
  readonly page: PageId;
  readonly hash: string;
  readonly at: number;
};

export const pageFileAsked = struct<PageFileAsked>({
  tendy: TendyId,
  page: PageId,
  hash: text,
  at: whole,
});

export type PageFilePiece = { readonly data: string; readonly total: number };

export const pageFilePiece = struct<PageFilePiece>({
  data: text,
  total: whole,
});

export type PieceRead<S> =
  | {
      readonly kind: "piece";
      readonly bytes: Uint8Array;
      readonly total: number;
    }
  | { readonly kind: "stopped"; readonly stopped: S };

export type WholeRead<S> =
  | { readonly kind: "whole"; readonly bytes: Uint8Array }
  | { readonly kind: "stopped"; readonly stopped: S }
  | { readonly kind: "torn" };

export const readWhole = async <S>(
  sized: (total: number) => boolean,
  ask: (at: number) => Promise<PieceRead<S>>,
  together: number,
): Promise<WholeRead<S>> => {
  const first = await ask(0);
  if (first.kind === "stopped") return first;
  const { total } = first;
  const step = first.bytes.length;
  if (!sized(total) || step > total || (step === 0 && total > 0))
    return { kind: "torn" };
  const whole = new Uint8Array(total);
  whole.set(first.bytes);
  let next = step;
  let ended: Exclude<WholeRead<S>, { readonly kind: "whole" }> | null = null;
  const reading = async (): Promise<void> => {
    while (ended === null && next < total) {
      const at = next;
      next += step;
      const piece = await ask(at);
      if (piece.kind === "stopped") ended ??= piece;
      else if (
        piece.total !== total ||
        piece.bytes.length !== Math.min(step, total - at)
      )
        ended ??= { kind: "torn" };
      else whole.set(piece.bytes, at);
    }
  };
  await Promise.all(Array.from({ length: together }, reading));
  return ended ?? { kind: "whole", bytes: whole };
};

export const pageFileWhole = async <S>(
  total: number,
  ask: (at: number) => Promise<PieceRead<S>>,
  together: number,
): Promise<WholeRead<S>> =>
  total > PAGE_FILE_BYTES
    ? { kind: "torn" }
    : readWhole((sent) => sent === total, ask, together);

export const pageFileGone = (page: string): string =>
  `page ${page} shows another file now: read the page again`;

const NAMED_AT_MOST = 5;

export const OUTSIDE_SHOWN_CHARS = 120;

const shortened = (address: string): string =>
  address.length <= OUTSIDE_SHOWN_CHARS
    ? address
    : `${address.slice(0, OUTSIDE_SHOWN_CHARS - 1)}…`;

export const outsideWords = (addresses: readonly string[]): string => {
  const named = addresses.slice(0, NAMED_AT_MOST).map(shortened).join(", ");
  const more =
    addresses.length > NAMED_AT_MOST
      ? ` and ${addresses.length - NAMED_AT_MOST} more`
      : "";
  return `this design asks for ${addresses.length} ${addresses.length === 1 ? "address" : "addresses"} outside its file, which never load here: ${named}${more}. Write each into the file as a data: address, or leave it out, and draw the page again`;
};
