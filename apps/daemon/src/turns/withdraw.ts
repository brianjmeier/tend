import type { Delivery } from "./index";

export const CONTINUE_WORDS = "Continue the interrupted work.";

export const CARRY_ON_AFTER_MOVE =
  "Tend paused your turn after your last tool call because the person changed your program, model or effort. Carry on where you left off.";

// The held format predates a separate marker. A replay of a question
// also uses a wake, but has a letter. Never classify by message text alone.
export function restoredContinuation<
  T extends Pick<Delivery, "by" | "kind" | "letter" | "words">,
>(queue: readonly T[]): T | null {
  return (
    queue.find(
      (item) =>
        item.by.kind === "tend" &&
        item.kind === "wake" &&
        item.letter === null &&
        (item.words === CONTINUE_WORDS || item.words === CARRY_ON_AFTER_MOVE),
    ) ?? null
  );
}

export function withdrawQueued<T>(
  queue: T[],
  person: boolean,
  continuing: T | null,
  isPerson: (item: T) => boolean,
): { taken: T[]; queue: T[] } {
  if (!person) return { taken: [], queue };
  return {
    taken: queue.filter(isPerson),
    queue: queue.filter(
      (delivery) => !isPerson(delivery) && delivery !== continuing,
    ),
  };
}
