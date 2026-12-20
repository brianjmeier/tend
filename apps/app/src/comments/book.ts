import { useEffect, useMemo, useRef, useState } from "react";

import type { Call } from "../../../../packages/client/src/index";
import {
  decodedOr,
  decodeWith,
  droppedSince,
  letter,
  list,
  sameCard,
  shownRegions,
  struct,
  text,
  type CardAbout,
  type CommentAbout,
  type Letter,
  type TendyId,
  type ThreadId,
  type WaitingCall,
} from "../../../../packages/protocol/src/index";
import type { Data } from "../../../../packages/view/src/index";
import { isAboutTendy } from "../../../../packages/view/src/waiting";
import type { Ids } from "../../../../packages/world/src/index";
import { readKept, writeKept } from "../composer/stash";
import type { Ask } from "../descriptions/acts";
import { outcomeOf } from "../outcome";
import type { Place } from "../shell/tabs";

export type Draft = {
  readonly id: string;
  readonly tendy: TendyId;
  readonly about: CommentAbout;
  readonly body: string;
};

type Sent = { readonly tendy: TendyId; readonly going: readonly string[] };

export type Sending = Sent &
  (
    | { readonly kind: "going" }
    | { readonly kind: "refused"; readonly why: string }
    | { readonly kind: "waits"; readonly machine: string }
  );

export type Unsent = {
  readonly tendy: TendyId;
  readonly about: CommentAbout;
  readonly words: string;
};

export type Book = {
  readonly drafts: readonly Draft[];
  readonly unsent: ReadonlyMap<string, Unsent>;
  readonly sends: ReadonlyMap<string, Sending>;
};

type ReplyAttempt =
  | { readonly kind: "going" }
  | { readonly kind: "refused"; readonly why: string; readonly body: string };

export const replySpot = (thread: ThreadId): string => `reply:${thread}`;

export const isReply = (spot: string): boolean => spot.startsWith("reply:");

export type Drafting = {
  readonly replies: ReadonlyMap<ThreadId, ReplyAttempt>;
  readonly reply: (thread: ThreadId, ask: Ask) => void;
  readonly book: Book;
  readonly add: (tendy: TendyId, about: CommentAbout, body: string) => void;
  readonly reword: (draft: string, body: string) => void;
  readonly remove: (draft: string) => void;
  readonly keepUnsent: (spot: string, unsent: Unsent) => void;
  readonly keepAsDraft: (spot: string) => void;
  readonly send: (tendy: TendyId) => void;
  readonly sendDraft: (draft: string) => void;
  readonly sendThese: (drafts: readonly string[]) => void;
  readonly sendOn: (card: CardAbout) => void;
  readonly retry: (key: string) => void;
};

const EMPTY: Book = { drafts: [], unsent: new Map(), sends: new Map() };

const NO_WAITING: readonly WaitingCall[] = [];

const without = <K, V>(map: ReadonlyMap<K, V>, key: K): ReadonlyMap<K, V> =>
  new Map([...map].filter(([held]) => held !== key));

const letterOf = (tendy: TendyId, drafts: readonly Draft[]): Letter => ({
  kind: "comments",
  to: tendy,
  comments: drafts.map((draft) => ({ about: draft.about, body: draft.body })),
});

export const sendsAbout = (
  waiting: readonly WaitingCall[],
  tendy: TendyId,
): readonly WaitingCall[] =>
  waiting.filter(
    (call) => call.procedure === "comments.send" && isAboutTendy(call, tendy),
  );

const sent = (book: Book, key: string): Book => {
  const going = book.sends.get(key)?.going ?? [];
  return {
    ...book,
    drafts: book.drafts.filter((draft) => !going.includes(draft.id)),
    sends: without(book.sends, key),
  };
};

const settledBy = (book: Book, waiting: readonly WaitingCall[]): Book =>
  [...book.sends].reduce((was, [key, sending]) => {
    if (sending.kind !== "waits") return was;
    const sends = sendsAbout(waiting, sending.tendy);
    if (sends.some((one) => one.refused === null)) return was;
    const refused = sends.flatMap((one) =>
      one.refused === null ? [] : [one.refused],
    )[0];
    if (refused === undefined) return sent(was, key);
    return {
      ...was,
      sends: new Map(was.sends).set(key, {
        kind: "refused",
        tendy: sending.tendy,
        going: sending.going,
        why: refused.why,
      }),
    };
  }, book);

export const heldIn = (book: Book): ReadonlySet<string> =>
  new Set([...book.sends.values()].flatMap((sending) => sending.going));

const goingIn = (book: Book): ReadonlySet<string> =>
  new Set(
    [...book.sends.values()].flatMap((sending) =>
      sending.kind === "refused" ? [] : sending.going,
    ),
  );

type Kept = { readonly id: string; readonly letter: Letter };

const KEPT = list(droppedSince(["number"], struct<Kept>({ id: text, letter })));

type KeptUnsent = { readonly spot: string; readonly letter: Letter };

type KeptBook = {
  readonly drafts: readonly Kept[];
  readonly unsent: readonly KeptUnsent[];
};

const KEPT_BOOK = struct<KeptBook>({
  drafts: KEPT,
  unsent: list(struct<KeptUnsent>({ spot: text, letter })),
});

const keptBookOf = (raw: unknown): KeptBook => {
  const book = decodeWith(KEPT_BOOK, raw);
  if (book.kind === "decoded") return book.value;
  return { drafts: decodedOr(KEPT, raw, []), unsent: [] };
};

const keptBook = (place: Place): Book => {
  const kept = keptBookOf(readKept(place));
  const drafts = kept.drafts.flatMap((one) =>
    one.letter.comments.map((comment) => ({
      id: one.id,
      tendy: one.letter.to,
      about: comment.about,
      body: comment.body,
    })),
  );
  const unsent = kept.unsent.flatMap((one) =>
    one.letter.comments.map(
      (comment) =>
        [
          one.spot,
          { tendy: one.letter.to, about: comment.about, words: comment.body },
        ] as const,
    ),
  );
  return { ...EMPTY, drafts, unsent: new Map(unsent) };
};

const keptOf = (book: Book): KeptBook => ({
  drafts: book.drafts
    .filter((draft) => !goingIn(book).has(draft.id))
    .map((draft) => ({ id: draft.id, letter: letterOf(draft.tendy, [draft]) })),
  unsent: [...book.unsent].map(([spot, unsent]) => ({
    spot,
    letter: {
      kind: "comments",
      to: unsent.tendy,
      comments: [{ about: unsent.about, body: unsent.words }],
    },
  })),
});

export const standsIn = (
  data: Data,
  draft: { readonly tendy: TendyId; readonly about: CommentAbout },
): boolean => {
  const about = draft.about;
  const tendy = data.tendies.find((one) => one.id === draft.tendy);
  if (tendy === undefined) return false;
  if (about.kind === "page")
    return data.drawn.some(
      (one) =>
        one.by === draft.tendy &&
        one.view.kind === "page" &&
        one.view.page === about.page,
    );
  if (about.kind === "region")
    return shownRegions(tendy.board).some(
      (region) => region.id === about.region,
    );
  if (about.kind === "ask")
    return data.asks.some((one) => one.id === about.ask);
  return true;
};

const tendyIn = (data: Data, tendy: TendyId): boolean =>
  data.tendies.some((one) => one.id === tendy);

const standing = (book: Book, data: Data, mint: () => string): Book => {
  const drafts = book.drafts.filter((draft) => tendyIn(data, draft.tendy));
  const kept = [...book.unsent].filter(([, one]) => tendyIn(data, one.tendy));
  const unsent = kept.filter(
    ([spot, one]) => isReply(spot) || standsIn(data, one),
  );
  const left = kept
    .filter(([spot, one]) => !isReply(spot) && !standsIn(data, one))
    .map(([, one]): Draft => ({
      id: mint(),
      tendy: one.tendy,
      about: one.about,
      body: one.words,
    }));
  return drafts.length === book.drafts.length &&
    unsent.length === book.unsent.size
    ? book
    : { ...book, drafts: [...drafts, ...left], unsent: new Map(unsent) };
};

export const useDrafting = (
  call: Call,
  ids: Ids,
  data: Data | null,
  place: Place,
): Drafting => {
  const [book, setBook] = useState<Book>(() => keptBook(place));
  const [replies, setReplies] = useState<ReadonlyMap<ThreadId, ReplyAttempt>>(
    () => new Map(),
  );
  const pending = useRef(new Set<ThreadId>());
  const latest = useRef(book);
  latest.current = book;
  const waiting = data === null ? NO_WAITING : data.waiting;
  useEffect(() => setBook((was) => settledBy(was, waiting)), [waiting]);
  useEffect(() => {
    if (data !== null) setBook((was) => standing(was, data, ids.mint));
  }, [data]);
  useEffect(() => writeKept(place, keptOf(book)), [place, book]);
  return useMemo<Drafting>(() => {
    const deliver = (
      tendy: TendyId,
      key: string,
      drafts: readonly Draft[],
    ): void => {
      if (drafts.length === 0) return;
      const going = drafts.map((draft) => draft.id);
      setBook((was) => ({
        ...was,
        sends: new Map(was.sends).set(key, { kind: "going", tendy, going }),
      }));
      void call("comments.send", { letter: letterOf(tendy, drafts), key }).then(
        (called) => {
          const outcome = outcomeOf(called);
          setBook((was) => {
            if (outcome.kind === "waits")
              return {
                ...was,
                sends: new Map(was.sends).set(key, {
                  kind: "waits",
                  tendy,
                  going,
                  machine: outcome.machine,
                }),
              };
            if (outcome.kind === "refused")
              return {
                ...was,
                sends: new Map(was.sends).set(key, {
                  kind: "refused",
                  tendy,
                  going,
                  why: outcome.why,
                }),
              };
            return sent(was, key);
          });
        },
      );
    };
    const free = (): readonly Draft[] => {
      const held = heldIn(latest.current);
      return latest.current.drafts.filter((draft) => !held.has(draft.id));
    };
    return {
      book,
      replies,
      reply: (thread, ask) => {
        const spot = replySpot(thread);
        const draft = latest.current.unsent.get(spot);
        if (
          pending.current.has(thread) ||
          draft === undefined ||
          draft.words.trim() === ""
        )
          return;
        pending.current.add(thread);
        setReplies((was) => new Map(was).set(thread, { kind: "going" }));
        void ask({ kind: "replyComment", thread, body: draft.words }).then(
          (answer) => {
            pending.current.delete(thread);
            if (answer.kind === "refused") {
              setReplies((was) =>
                new Map(was).set(thread, { ...answer, body: draft.words }),
              );
              return;
            }
            setReplies((was) => without(was, thread));
            setBook((was) =>
              was.unsent.get(spot) === draft
                ? { ...was, unsent: without(was.unsent, spot) }
                : was,
            );
          },
        );
      },
      add: (tendy, about, body) => {
        const id = ids.mint();
        setBook((was) => ({
          ...was,
          drafts: [...was.drafts, { id, tendy, about, body }],
        }));
      },
      reword: (id, body) =>
        setBook((was) => ({
          ...was,
          drafts: was.drafts.map((draft) =>
            draft.id === id ? { ...draft, body } : draft,
          ),
        })),
      remove: (id) =>
        setBook((was) => {
          const drafts = was.drafts.filter((draft) => draft.id !== id);
          const settled = [...was.sends].filter(
            ([, sending]) =>
              sending.kind !== "refused" ||
              drafts.some((draft) => sending.going.includes(draft.id)),
          );
          return { ...was, drafts, sends: new Map(settled) };
        }),
      keepUnsent: (spot, unsent) =>
        setBook((was) => ({
          ...was,
          unsent:
            unsent.words === ""
              ? without(was.unsent, spot)
              : new Map(was.unsent).set(spot, unsent),
        })),
      keepAsDraft: (spot) => {
        const typed = latest.current.unsent.get(spot);
        if (typed === undefined || typed.words.trim() === "") return;
        const id = ids.mint();
        setBook((was) =>
          was.unsent.has(spot)
            ? {
                ...was,
                drafts: [
                  ...was.drafts,
                  {
                    id,
                    tendy: typed.tendy,
                    about: typed.about,
                    body: typed.words,
                  },
                ],
                unsent: without(was.unsent, spot),
              }
            : was,
        );
      },
      send: (tendy) =>
        deliver(
          tendy,
          ids.mint(),
          free().filter((draft) => draft.tendy === tendy),
        ),
      sendDraft: (id) => {
        const draft = free().find((one) => one.id === id);
        if (draft !== undefined) deliver(draft.tendy, ids.mint(), [draft]);
      },
      sendThese: (chosen) => {
        const these = free().filter((draft) => chosen.includes(draft.id));
        new Set(these.map((draft) => draft.tendy)).forEach((tendy) =>
          deliver(
            tendy,
            ids.mint(),
            these.filter((draft) => draft.tendy === tendy),
          ),
        );
      },
      sendOn: (card) => {
        const typed = [...latest.current.unsent].filter(
          ([spot, one]) => !isReply(spot) && sameCard(one.about, card),
        );
        const made = typed.map(([, one]): Draft => ({
          id: ids.mint(),
          tendy: one.tendy,
          about: one.about,
          body: one.words,
        }));
        const on = [
          ...free().filter((draft) => sameCard(draft.about, card)),
          ...made,
        ];
        setBook((was) => ({
          ...was,
          drafts: [...was.drafts, ...made],
          unsent: new Map(
            [...was.unsent].filter(
              ([spot]) => !typed.some(([held]) => held === spot),
            ),
          ),
        }));
        new Set(on.map((draft) => draft.tendy)).forEach((tendy) =>
          deliver(
            tendy,
            ids.mint(),
            on.filter((draft) => draft.tendy === tendy),
          ),
        );
      },
      retry: (key) => {
        const sending = latest.current.sends.get(key);
        if (sending !== undefined)
          deliver(
            sending.tendy,
            key,
            latest.current.drafts.filter((draft) =>
              sending.going.includes(draft.id),
            ),
          );
      },
    };
  }, [book, replies, call, ids]);
};
