import { struct, text, whole } from "./decode";
import { PageId, TendyId } from "./ids";

export const PAGE_FILE_BYTES = 64 * 1024 * 1024;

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
