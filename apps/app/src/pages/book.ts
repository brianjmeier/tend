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
  PageFile,
  PageId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import type { DrawnPage } from "../../../../packages/view/src/index";
import type { PhoneWords } from "../../../../packages/view/src/phone-line";
import { outcomeOf, type Outcome } from "../outcome";

export type FileScripts =
  { readonly kind: "run" } | { readonly kind: "held"; readonly said: string };

export type ShownFile = {
  readonly kind: "file";
  readonly name: string;
  readonly hash: string;
  readonly html: string;
  readonly width: number;
  readonly height: number;
  readonly scripts: FileScripts;
};

export type ShownBody = Exclude<PageBody, PageFile> | ShownFile;

type ShownGot =
  | {
      readonly kind: "crossed";
      readonly revision: number;
      readonly body: ShownBody;
    }
  | {
      readonly kind: "notCrossed";
      readonly revision: number;
      readonly said: string;
    };

const bytesOf = (data: string): Uint8Array =>
  Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0));

const joined = (pieces: readonly Uint8Array[]): Uint8Array => {
  const whole = new Uint8Array(
    pieces.reduce((sum, piece) => sum + piece.length, 0),
  );
  pieces.reduce((at, piece) => {
    whole.set(piece, at);
    return at + piece.length;
  }, 0);
  return whole;
};

const fileRead = async (
  call: Call,
  asked: PageAsked,
  file: PageFile,
): Promise<Outcome<string>> => {
  const pieces: Uint8Array[] = [];
  let at = 0;
  for (;;) {
    const outcome = outcomeOf(
      await call("boards.pageFile", { ...asked, hash: file.hash, at }),
    );
    if (outcome.kind !== "answer") return outcome;
    const piece = bytesOf(outcome.answer.data);
    pieces.push(piece);
    at += piece.length;
    if (piece.length === 0 || at >= outcome.answer.total)
      return {
        kind: "answer",
        answer: new TextDecoder().decode(joined(pieces)),
      };
  }
};

export type PageGot =
  | {
      readonly kind: "crossed";
      readonly revision: number;
      readonly body: PageBody;
      readonly scripts: FileScripts;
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
    : {
        kind: "crossed",
        revision: read.revision,
        body: read.body,
        scripts: { kind: "run" },
      };
};

export const wordsPages =
  (words: PhoneWords): PageReader =>
  async (call, asked) => {
    const read = await call("boards.phonePage", asked);
    if (isRefused(read) || isWaits(read)) return read;
    if (read.kind === "crossed")
      return {
        kind: "crossed",
        revision: read.revision,
        body: read.body,
        scripts: { kind: "held", said: words.scriptsHeld },
      };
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
      readonly body: ShownBody;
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
  held: ShownGot | null;
  asked: number;
  going: Set<number>;
  refused: { readonly unreached: boolean; readonly why: string } | null;
  shown: PageShown;
};

const LOADING: PageShown = { kind: "loading" };

const keyOf = (tendy: TendyId, page: PageId): string => `${tendy}\u0000${page}`;

const entryShown = (entry: Entry): PageShown => {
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
  const files = new Map<string, Promise<Outcome<string>>>();

  const dropUnshown = (): void => {
    const shown = new Set(
      [...entries.values()].flatMap((entry) =>
        entry.held?.kind === "crossed" && entry.held.body.kind === "file"
          ? [entry.held.body.hash]
          : [],
      ),
    );
    [...files.keys()]
      .filter((hash) => !shown.has(hash))
      .forEach((hash) => files.delete(hash));
  };

  const htmlOf = (
    asked: PageAsked,
    file: PageFile,
  ): Promise<Outcome<string>> => {
    const held = files.get(file.hash);
    if (held !== undefined) return held;
    const reading = fileRead(call, asked, file);
    files.set(file.hash, reading);
    void reading.then((outcome) => {
      if (outcome.kind !== "answer") files.delete(file.hash);
    });
    return reading;
  };

  const shownOf = async (
    called: PageGot | Refused | Waits,
    asked: PageAsked,
  ): Promise<Outcome<ShownGot>> => {
    const outcome = outcomeOf(called);
    if (outcome.kind !== "answer") return outcome;
    const got = outcome.answer;
    if (got.kind === "notCrossed") return { kind: "answer", answer: got };
    const body = got.body;
    if (body.kind !== "file")
      return {
        kind: "answer",
        answer: { kind: "crossed", revision: got.revision, body },
      };
    const html = await htmlOf(asked, body);
    return html.kind === "answer"
      ? {
          kind: "answer",
          answer: {
            kind: "crossed",
            revision: got.revision,
            body: {
              kind: "file",
              name: body.name,
              hash: body.hash,
              html: html.answer,
              width: body.width,
              height: body.height,
              scripts: got.scripts,
            },
          },
        }
      : html;
  };

  const changed = (entry: Entry): void => {
    entry.shown = entryShown(entry);
    listeners.forEach((listener) => listener());
  };

  const fetch = (entry: Entry): void => {
    const { tendy, page } = entry;
    const revision = entry.asked;
    entry.going.add(revision);
    entry.refused = null;
    changed(entry);
    void read(call, { tendy, page }).then(async (called) => {
      const outcome = await shownOf(called, { tendy, page });
      entry.going.delete(revision);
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
      dropUnshown();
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
      dropUnshown();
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
