import contract from "./page-contract.json";
import { INLINE_BYTES } from "./long-message";

export type PageFraming = { readonly sandbox: string; readonly policy: string };

export type PageContract = {
  readonly target: string;
  readonly words: PageFraming;
  readonly scripted: PageFraming;
  readonly file: PageFraming;
  readonly object: string;
  readonly told: readonly string[];
};

export const PAGE_CONTRACT: PageContract = contract;

export const PAGE_TOLD = PAGE_CONTRACT.told.join(" ");

const encoder = new TextEncoder();

export const pageToldRefusal = (words: string): string | null => {
  const bytes = encoder.encode(words).byteLength;
  return bytes > INLINE_BYTES
    ? `the words a page sends its Tendy are at most ${INLINE_BYTES.toLocaleString("en-US")} bytes, and these are ${bytes.toLocaleString("en-US")}: nothing was sent`
    : null;
};
