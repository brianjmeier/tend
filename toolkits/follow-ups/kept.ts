import {
  decodeWith,
  flag,
  isRecord,
  list,
  nullable,
  refusal,
  struct,
  text,
  union,
  whole,
  words,
  type Json,
  type Outcome,
  type Tend,
} from "tend";

import type { PullState } from "../github/facts";

export type Pull = {
  readonly owner: string;
  readonly repo: string;
  readonly number: number;
  readonly link: string;
};

type Answered =
  | { readonly kind: "unasked" }
  | { readonly kind: "asking"; readonly by: string }
  | { readonly kind: "asked"; readonly by: string; readonly ask: string }
  | { readonly kind: "started" }
  | { readonly kind: "later" };

export type Ticket = {
  readonly title: string;
  readonly description: string;
  readonly filed: string | null;
  readonly replied: boolean;
  readonly noted: boolean;
  readonly answered: Answered;
};

type From = { readonly by: string; readonly where: string };

type Written = {
  readonly kind: "written";
  readonly from: From;
  readonly follows: string | null;
  readonly tickets: readonly Ticket[];
};

type Stage = { readonly kind: "words" } | Written;

export type Source = {
  readonly source: string;
  readonly stage: Stage;
  readonly waits: string | null;
};

export const failedWith = (why: string): Outcome => ({
  kind: "failed",
  refusal: refusal("unreachable", why),
});

export const unreadable = (why: string): string =>
  `GitHub did not show its pull request, so nothing more is done for it until it does: ${why}`;

type Mover = { readonly holder: string; readonly until: number };

export type Follow = {
  readonly pull: Pull;
  readonly garden: string;
  readonly state: PullState;
  readonly sources: readonly Source[];
  readonly handled: readonly string[];
  readonly filed: readonly string[];
  readonly waits: string | null;
  readonly mover: Mover | null;
  readonly readsUntil: number | null;
};

export const pull = struct<Pull>({
  owner: text,
  repo: text,
  number: whole,
  link: text,
});

const answered = union<Answered>({
  unasked: {},
  asking: { by: text },
  asked: { by: text, ask: text },
  started: {},
  later: {},
});

const ticket = struct<Ticket>({
  title: text,
  description: text,
  filed: nullable(text),
  replied: flag,
  noted: flag,
  answered,
});

const stage = union<Stage>({
  words: {},
  written: {
    from: struct<From>({ by: text, where: text }),
    follows: nullable(text),
    tickets: list(ticket),
  },
});

const STATES: readonly PullState[] = ["open", "closed", "merged"];

const follow = struct<Follow>({
  pull,
  garden: text,
  state: words(STATES),
  sources: list(struct<Source>({ source: text, stage, waits: nullable(text) })),
  handled: list(text),
  filed: list(text),
  waits: nullable(text),
  mover: nullable(struct<Mover>({ holder: text, until: whole })),
  readsUntil: nullable(whole),
});

const ADDED_SINCE_FIRST: Pick<Follow, "readsUntil"> = { readsUntil: null };

const FOLLOW_UPS = "follow-ups ";

const keyOf = (link: string): string => `${FOLLOW_UPS}${link}`;

const followIn = (raw: Json | null): Follow | null => {
  const read = decodeWith(
    follow,
    isRecord(raw) ? { ...ADDED_SINCE_FIRST, ...raw } : raw,
  );
  return read.kind === "decoded" ? read.value : null;
};

export const allFollows = async (tend: Tend): Promise<readonly Follow[]> => {
  const keys = (await tend.store.keys())
    .filter((key) => key.startsWith(FOLLOW_UPS))
    .sort();
  const read = await Promise.all(
    keys.map(async (key) => followIn(await tend.store.get(key))),
  );
  return read.flatMap((one) => (one === null ? [] : [one]));
};

export const followsIn = async (
  tend: Tend,
  garden: string,
): Promise<readonly Follow[]> =>
  (await allFollows(tend)).filter((one) => one.garden === garden);

export const followOf = async (
  tend: Tend,
  link: string,
): Promise<Follow | null> => followIn(await tend.store.get(keyOf(link)));

export const TICKETS_PER_PULL = 20;

export type Placed = {
  readonly source: Source;
  readonly written: Written;
  readonly at: number;
  readonly ticket: Ticket;
};

export const writtenOf = (source: Source): Written | null =>
  source.stage.kind === "written" ? source.stage : null;

export const placedOf = (one: Follow): readonly Placed[] =>
  one.sources.flatMap((source) => {
    const written = writtenOf(source);
    return written === null
      ? []
      : written.tickets.map((ticket, at) => ({ source, written, at, ticket }));
  });

export const placeOf = (one: Placed): string =>
  `${one.source.source} ${one.at}`;

export const overCap = (one: Follow): ReadonlySet<string> => {
  const placed = placedOf(one);
  const room = Math.max(
    0,
    TICKETS_PER_PULL -
      new Set([
        ...one.filed,
        ...placed.flatMap((each) =>
          each.ticket.filed === null ? [] : [each.ticket.filed],
        ),
      ]).size,
  );
  return new Set(
    placed
      .filter((each) => each.ticket.filed === null)
      .slice(room)
      .map(placeOf),
  );
};

const answeredNow = (ticket: Ticket): boolean =>
  ticket.answered.kind === "started" || ticket.answered.kind === "later";

const filable =
  (over: ReadonlySet<string>) =>
  (placed: Placed): boolean =>
    placed.ticket.filed !== null ||
    (placed.written.follows !== null && !over.has(placeOf(placed)));

type Dropped = { readonly one: Follow; readonly gone: readonly string[] };

const unfilableDropped = (one: Follow): Dropped => {
  if (one.state === "open") return { one, gone: [] };
  const over = overCap(one);
  const kept = (source: Source): Source | null => {
    const written = writtenOf(source);
    if (written === null) return source;
    const tickets = placedOf({ ...one, sources: [source] })
      .filter(filable(over))
      .map((placed) => placed.ticket);
    if (tickets.length === written.tickets.length) return source;
    return tickets.length === 0
      ? null
      : { ...source, stage: { ...written, tickets } };
  };
  const sources = one.sources.flatMap((source) => kept(source) ?? []);
  return {
    one: { ...one, sources },
    gone: one.sources
      .filter(
        (source) => !sources.some((each) => each.source === source.source),
      )
      .map((source) => source.source),
  };
};

const finished = (source: Source): boolean => {
  const written = writtenOf(source);
  return written !== null && written.tickets.every(answeredNow);
};

const settled = (was: Follow): Follow => {
  const { one, gone } = unfilableDropped(was);
  const done = [
    ...one.sources.filter(finished).map((source) => source.source),
    ...(one.state === "merged" ? gone : []),
  ];
  return {
    ...one,
    sources: one.sources.filter((source) => !done.includes(source.source)),
    handled: [
      ...one.handled,
      ...done.filter((source) => !one.handled.includes(source)),
    ],
  };
};

export const allDone = (one: Follow): boolean =>
  one.state !== "open" && one.sources.length === 0;

export const readsOn = (one: Follow, now: number): boolean =>
  one.readsUntil !== null && now < one.readsUntil;

type Change = Follow | null | "same";

export type Changed = "changed" | "unchanged" | "unkept";

export const changed = async (
  tend: Tend,
  link: string,
  change: (now: Follow | null) => Change,
): Promise<Changed> => {
  const won = { now: false };
  const written = await tend.store.update(keyOf(link), (raw) => {
    const next = change(followIn(raw));
    if (next === "same") return raw;
    won.now = true;
    return next === null ? null : settled(next);
  });
  if (written.kind !== "written") return "unkept";
  return won.now ? "changed" : "unchanged";
};

export const withSource = (
  one: Follow,
  source: string,
  move: (now: Source) => Source | null,
): Follow => ({
  ...one,
  sources: one.sources.flatMap((each) => {
    if (each.source !== source) return [each];
    const next = move(each);
    return next === null ? [] : [next];
  }),
});

export const withTicket = (
  one: Follow,
  source: string,
  at: number,
  move: (ticket: Ticket) => Ticket,
): Follow =>
  withSource(one, source, (each) => {
    const written = writtenOf(each);
    return written === null
      ? each
      : {
          ...each,
          waits: null,
          stage: {
            ...written,
            tickets: written.tickets.map((ticket, index) =>
              index === at ? move(ticket) : ticket,
            ),
          },
        };
  });
