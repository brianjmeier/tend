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
