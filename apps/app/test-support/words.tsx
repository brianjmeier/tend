import type { ReactNode } from "react";

import { WordsContext, type Words } from "../src/transcript/markdown";
import { NO_TENDY_REFS } from "../src/transcript/tendy-refs";

const wordsOpening = (opened: string[]): Words => ({
  open: (href) => void opened.push(href),
  copy: async () => {},
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
});

export const wordsGiven = (opened: string[]) => {
  const words = wordsOpening(opened);
  return function WordsGiven({ children }: { readonly children: ReactNode }) {
    return (
      <WordsContext.Provider value={words}>{children}</WordsContext.Provider>
    );
  };
};
