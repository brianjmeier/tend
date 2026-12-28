import type { DraftHeld } from "../../../packages/protocol/src/index";

/** A computer's keeping of one draft. Tests may set `draft` as another screen would; that too is a new writing of it. */
export type KeptDraft = {
  draft: string;
  readonly held: () => DraftHeld;
  readonly replace: (version: string, draft: string) => DraftHeld;
};

export const keptDraft = (draft: string): KeptDraft => {
  let writings = 1;
  let written = draft;
  return {
    get draft() {
      return written;
    },
    set draft(words) {
      written = words;
      writings += 1;
    },
    held: () => ({ version: `v${writings}`, draft: written }),
    replace(version, words) {
      if (version === `v${writings}`) this.draft = words;
      return this.held();
    },
  };
};
