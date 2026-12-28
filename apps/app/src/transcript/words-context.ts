import { createContext, useContext } from "react";

import type { Notice } from "../kit/refusal";
import type { Position } from "./markdown-links";
import type { TendyRefs } from "./tendy-refs";

export type FileHost =
  { readonly kind: "here" } | { readonly kind: "ssh"; readonly name: string };

export type MachineFile = {
  readonly machine: string;
  readonly host: FileHost;
  readonly path: string;
  readonly position: Position;
};

export type FileOpened =
  | { readonly kind: "opened" }
  | { readonly kind: "desktop" }
  | { readonly kind: "refused"; readonly why: string };

export type Outside = {
  readonly open: (href: string) => void;
  readonly copy: (text: string) => Promise<void>;
  readonly file: (target: MachineFile) => Promise<FileOpened>;
};

/** What opens links where Tend runs, and says why when it could not. */
export type OutsideSaying = Omit<Outside, "open"> & {
  readonly open: (href: string, refused: (why: string) => void) => void;
};

export const outsideWith = (
  outside: OutsideSaying,
  notice: (notice: Notice) => void,
): Outside => ({
  ...outside,
  open: (href) =>
    outside.open(href, (words) => notice({ words, tone: "error" })),
});

export type FileMachine = {
  readonly name: string;
  readonly host: () => Promise<FileHost | null>;
};

export type Words = Outside & {
  readonly notice: (notice: Notice) => void;
  readonly tendies: TendyRefs;
  readonly machine: FileMachine | null;
};

export const WordsContext = createContext<Words | null>(null);

export const useWords = (): Words => {
  const words = useContext(WordsContext);
  if (words === null)
    throw new Error("Links and the clipboard are handed in at the app's root.");
  return words;
};
