import type {
  TendyId,
  WordButton,
  WordOpened,
} from "../../../../packages/protocol/src/index";
import type { Ask, PressAnswer } from "../descriptions/acts";

const KEPT_AT_MOST = 200;

const UNREAD: WordOpened = {
  kind: "failed",
  why: "The card could not be loaded.",
};

type Snapshot = {
  readonly read: WordOpened | null;
  readonly checking: boolean;
  readonly error: string | null;
  readonly drafts: ReadonlyMap<string, string>;
};

const empty: Snapshot = {
  read: null,
  checking: false,
  error: null,
  drafts: new Map(),
};

type Opening = {
  snapshot: Snapshot;
  pending: Promise<WordOpened> | null;
  presses: number;
  listeners: Set<() => void>;
};

type Openings = {
  readonly cards: Map<string, Opening>;
  readonly pressing: Set<string>;
};

const openedBy = new WeakMap<Ask, Openings>();

const openingsOf = (ask: Ask): Openings => {
  const known = openedBy.get(ask);
  if (known) return known;
  const made: Openings = { cards: new Map(), pressing: new Set() };
  openedBy.set(ask, made);
  return made;
};

export const openedWord = (ask: Ask, garden: TendyId, said: string) => {
  const { cards: openings, pressing } = openingsOf(ask);
  const key = JSON.stringify([garden, said]);
  const opening = (): Opening => {
    const known = openings.get(key);
    if (known) return known;
    if (openings.size >= KEPT_AT_MOST) {
      for (const [old, one] of openings) {
        if (one.listeners.size || one.presses) continue;
        openings.delete(old);
        break;
      }
    }
    const made: Opening = {
      snapshot: empty,
      pending: null,
      presses: 0,
      listeners: new Set(),
    };
    openings.set(key, made);
    return made;
  };
  const update = (one: Opening, change: Partial<Snapshot>) => {
    one.snapshot = { ...one.snapshot, ...change };
    for (const tell of one.listeners) tell();
  };
  const reread = (): Promise<WordOpened> => {
    const one = opening();
    const pending: Promise<WordOpened> = ask({ kind: "openWord", garden, said })
      .catch(() => UNREAD)
      .then((read) => {
        if (one.pending !== pending) return read;
        one.pending = null;
        update(
          one,
          read.kind === "failed"
            ? { checking: false, error: read.why }
            : { checking: false, read },
        );
        return read;
      });
    one.pending = pending;
    update(one, { checking: true, error: null });
    return pending;
  };
  const open = (): Promise<WordOpened> => opening().pending ?? reread();
  const actionKey = (url: string, action: WordButton) =>
    JSON.stringify([garden, url, action.label]);
  const changed = (url: string) => {
    for (const one of openings.values()) {
      const { read } = one.snapshot;
      if (
        read?.kind === "card" &&
        read.detail.url === url &&
        one.listeners.size
      )
        update(one, {});
    }
  };
  const write = (url: string, action: WordButton, value: string) => {
    const one = opening();
    const drafts = new Map(one.snapshot.drafts);
    const key = actionKey(url, action);
    if (value) drafts.set(key, value);
    else drafts.delete(key);
    update(one, { drafts });
  };
  const press = async (
    url: string,
    action: WordButton,
    body: string | null,
  ): Promise<PressAnswer | null> => {
    const one = opening();
    const key = actionKey(url, action);
    if (pressing.has(key)) return null;
    one.presses++;
    pressing.add(key);
    changed(url);
    try {
      const answer = await ask({
        kind: "pressWord",
        garden,
        said,
        id: action.id,
        body,
      });
      if (answer.kind !== "refused") {
        if (body !== null) write(url, action, "");
        if (answer.kind === "ran") await reread();
        else void reread();
      }
      return answer;
    } catch {
      return {
        kind: "refused",
        words: "No confirmation arrived. Refresh before trying again.",
      };
    } finally {
      one.presses--;
      pressing.delete(key);
      changed(url);
    }
  };
  return {
    snapshot: () => openings.get(key)?.snapshot ?? empty,
    listen: (tell: () => void) => {
      const one = opening();
      one.listeners.add(tell);
      return () => one.listeners.delete(tell);
    },
    open,
    write,
    draft: (url: string, action: WordButton) =>
      opening().snapshot.drafts.get(actionKey(url, action)) ?? "",
    pressing: (url: string, action: WordButton) =>
      pressing.has(actionKey(url, action)),
    press,
    warm: () => {
      if (!openings.get(key)?.snapshot.read) void open();
    },
  };
};
