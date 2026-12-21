import type {
  TendyId,
  WordOpened,
} from "../../../../packages/protocol/src/index";
import type { Ask } from "../descriptions/acts";

const KEPT_AT_MOST = 200;

const UNREAD: WordOpened = {
  kind: "failed",
  why: "The card could not be loaded.",
};

type Opening = {
  kept: WordOpened | null;
  pending: Promise<WordOpened> | null;
};

export type OpenedWord = {
  readonly kept: () => WordOpened | null;
  readonly open: () => Promise<WordOpened>;
  readonly reread: () => Promise<WordOpened>;
  readonly warm: () => void;
};

const openedBy = new WeakMap<Ask, Map<string, Opening>>();

const openingsOf = (ask: Ask): Map<string, Opening> => {
  const known = openedBy.get(ask);
  if (known) return known;
  const made = new Map<string, Opening>();
  openedBy.set(ask, made);
  return made;
};

export const openedWord = (
  ask: Ask,
  garden: TendyId,
  said: string,
): OpenedWord => {
  const openings = openingsOf(ask);
  const key = JSON.stringify([garden, said]);
  const opening = (): Opening => {
    const known = openings.get(key);
    if (known) return known;
    if (openings.size >= KEPT_AT_MOST)
      openings.delete(openings.keys().next().value!);
    const made: Opening = { kept: null, pending: null };
    openings.set(key, made);
    return made;
  };
  const reread = (): Promise<WordOpened> => {
    const one = opening();
    const pending: Promise<WordOpened> = ask({ kind: "openWord", garden, said })
      .catch(() => UNREAD)
      .then((read) => {
        if (one.pending !== pending) return read;
        if (read.kind !== "failed") one.kept = read;
        one.pending = null;
        return read;
      });
    one.pending = pending;
    return pending;
  };
  const open = (): Promise<WordOpened> => opening().pending ?? reread();
  return {
    kept: () => openings.get(key)?.kept ?? null,
    open,
    reread,
    warm: () => {
      const one = openings.get(key);
      if (!one?.kept && !one?.pending) void open();
    },
  };
};
