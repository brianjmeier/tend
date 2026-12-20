import type { Writer } from "../state/index";

export type HeldWriter = { readonly writer: Writer; hold(): () => void };

export const heldWriter = (writer: Writer): HeldWriter => {
  let gate: Promise<void> = Promise.resolve();
  return {
    writer: {
      ...writer,
      commit: async (change) => {
        await gate;
        return writer.commit(change);
      },
    },
    hold: () => {
      const released = Promise.withResolvers<void>();
      gate = released.promise;
      return () => {
        gate = Promise.resolve();
        released.resolve();
      };
    },
  };
};
