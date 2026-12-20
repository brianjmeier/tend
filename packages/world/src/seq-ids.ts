import type { Ids } from "./index";

export const seqIds = (): Ids => {
  let next = 0;
  return {
    mint: () => {
      next += 1;
      return `id-${next}`;
    },
  };
};
