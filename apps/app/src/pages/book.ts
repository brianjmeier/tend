import {
  isRefused,
  isWaits,
  type Call,
  type Refused,
  type Waits,
} from "../../../../packages/client/src/index";
import type {
  PageAsked,
  PageBody,
  PageId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type { DrawnPage } from "../../../../packages/view/src/index";
import type { PhoneWords } from "../../../../packages/view/src/phone-line";
import { outcomeOf } from "../outcome";

export type PageGot =
  | {
      readonly kind: "crossed";
      readonly revision: number;
      readonly body: PageBody;
    }
  | {
      readonly kind: "notCrossed";
      readonly revision: number;
      readonly said: string;
    };

export type PageReader = (
  call: Call,
  asked: PageAsked,
) => Promise<PageGot | Refused | Waits>;

export const WHOLE_PAGES: PageReader = async (call, asked) => {
  const read = await call("boards.page", asked);
  return isRefused(read) || isWaits(read)
    ? read
    : { kind: "crossed", revision: read.revision, body: read.body };
};

export const wordsPages =
  (words: PhoneWords): PageReader =>
  async (call, asked) => {
    const read = await call("boards.phonePage", asked);
    if (isRefused(read) || isWaits(read) || read.kind === "crossed")
      return read;
    return {
      kind: "notCrossed",
      revision: read.revision,
      said: words.notCrossed,
    };
  };

export type PageShown =
  | { readonly kind: "loading" }
  | {
      readonly kind: "shown";
      readonly body: PageBody;
      readonly refused: string | null;
    }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "notCrossed"; readonly said: string };

export type PageBook = {
  readonly shown: (tendy: TendyId, page: PageId) => PageShown;
  readonly want: (tendy: TendyId, page: PageId, revision: number) => void;
  readonly retry: (tendy: TendyId, page: PageId) => void;
  readonly keep: (named: readonly DrawnPage[]) => void;
  readonly subscribe: (listener: () => void) => () => void;
};

type Entry = {
  readonly tendy: TendyId;
  readonly page: PageId;
  held: PageGot | null;
  asked: number;
  going: Set<number>;
  refused: { readonly unreached: boolean; readonly why: string } | null;
  shown: PageShown;
};

const LOADING: PageShown = { kind: "loading" };

const keyOf = (tendy: TendyId, page: PageId): string => `${tendy}\u0000${page}`;

const shownOf = (entry: Entry): PageShown => {
  const why = entry.refused === null ? null : entry.refused.why;
  if (entry.held !== null && entry.held.kind === "crossed")
    return { kind: "shown", body: entry.held.body, refused: why };
  if (entry.held !== null && why === null && entry.held.revision >= entry.asked)
    return { kind: "notCrossed", said: entry.held.said };
  return why === null ? LOADING : { kind: "refused", why };
};

export const pageBook = (call: Call, read: PageReader): PageBook => {
  const entries = new Map<string, Entry>();
  const listeners = new Set<() => void>();

  const changed = (entry: Entry): void => {
    entry.shown = shownOf(entry);
    listeners.forEach((listener) => listener());
  };

  const fetch = (entry: Entry): void => {
    const { tendy, page } = entry;
    const revision = entry.asked;
    entry.going.add(revision);
    entry.refused = null;
    changed(entry);
    void read(call, { tendy, page }).then((called) => {
      entry.going.delete(revision);
      const outcome = outcomeOf(called);
      if (outcome.kind !== "answer") {
        if (revision === entry.asked)
          entry.refused = {
            unreached:
              outcome.kind === "refused" && outcome.cause === "unreachable",
            why: outcome.why,
          };
        changed(entry);
        return;
      }
      const answer = outcome.answer;
      const older =
        answer.revision < entry.asked ||
        (entry.held !== null && answer.revision < entry.held.revision);
      if (!older) entry.held = answer;
      changed(entry);
    });
  };

  return {
    shown: (tendy, page) => entries.get(keyOf(tendy, page))?.shown ?? LOADING,
    want: (tendy, page, revision) => {
      const key = keyOf(tendy, page);
      const entry = entries.get(key) ?? {
        tendy,
        page,
        held: null,
        asked: revision,
        going: new Set<number>(),
        refused: null,
        shown: LOADING,
      };
      entries.set(key, entry);
      if (entry.held !== null && entry.held.revision >= revision) return;
      if (entry.asked === revision && entry.going.has(revision)) return;
      entry.asked = revision;
      fetch(entry);
    },
    retry: (tendy, page) => {
      const entry = entries.get(keyOf(tendy, page));
      if (entry !== undefined) fetch(entry);
    },
    keep: (named) => {
      const kept = new Set(named.map((one) => keyOf(one.tendy, one.page)));
      const gone = [...entries.keys()].filter((key) => !kept.has(key));
      gone.forEach((key) => entries.delete(key));
      if (gone.length > 0) listeners.forEach((listener) => listener());
      const unreached = [...entries.values()].filter(
        (entry) => entry.refused !== null && entry.refused.unreached,
      );
      unreached.forEach(fetch);
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
