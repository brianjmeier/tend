import {
  decodedOr,
  filledSince,
  flag,
  list,
  nullable,
  refusal,
  struct,
  text,
  union,
  whole,
  words,
  type Answer,
  type Got,
  type Json,
  type Refusal,
  type Tend,
} from "tend";

import type { Said, Transcript } from "./fireflies";

const SECTION_SENTENCES = 30;

export const WINDOW_MS = 7 * 24 * 60 * 60_000;

type Kind = "research" | "ticket" | "plan-change" | "fyi";

const KINDS: readonly Kind[] = ["research", "ticket", "plan-change", "fyi"];

type To =
  | { readonly kind: "garden"; readonly garden: string }
  | { readonly kind: "unsure"; readonly gardens: readonly string[] }
  | { readonly kind: "new" }
  | { readonly kind: "none" };

export type Verdict = {
  readonly section: number;
  readonly to: To;
  readonly kind: Kind;
  readonly reason: string;
};

export type Claim = { readonly by: string; readonly at: number };

export type Route =
  | { readonly kind: "noted" }
  | {
      readonly kind: "send";
      readonly garden: string;
      readonly claim: Claim | null;
    }
  | { readonly kind: "sent"; readonly garden: string }
  | { readonly kind: "ask"; readonly claim: Claim | null }
  | { readonly kind: "asked"; readonly ask: string }
  | { readonly kind: "started"; readonly tendy: string }
  | { readonly kind: "dropped" };

export type Placed = { readonly verdict: Verdict; readonly route: Route };

export type Offered = { readonly id: string; readonly name: string };

type Stage =
  | { readonly kind: "unready"; readonly why: string; readonly at: number }
  | { readonly kind: "reading"; readonly sections: number }
  | {
      readonly kind: "sorted";
      readonly sections: number;
      readonly offered: readonly Offered[];
      readonly placed: readonly Placed[];
    };

export type Section = { readonly n: number; readonly words: string };

export type Meeting = {
  readonly id: string;
  readonly title: string;
  readonly date: number;
  readonly attendees: readonly string[];
  readonly overview: string;
  readonly actions: string;
  readonly link: string | null;
  readonly owned: boolean;
  readonly refusals: number;
  readonly stage: Stage;
};

export type Read = {
  readonly meeting: Meeting;
  readonly sections: readonly Section[];
};

const toCodec = union<To>({
  garden: { garden: text },
  unsure: { gardens: list(text) },
  new: {},
  none: {},
});

export const verdictCodec = struct<Verdict>({
  section: whole,
  to: toCodec,
  kind: words(KINDS),
  reason: text,
});

const claim = nullable(struct<Claim>({ by: text, at: whole }));

const route = union<Route>({
  noted: {},
  send: { garden: text, claim },
  sent: { garden: text },
  ask: { claim },
  asked: { ask: text },
  started: { tendy: text },
  dropped: {},
});

export const offeredCodec = struct<Offered>({ id: text, name: text });

const stage = union<Stage>({
  unready: { why: text, at: whole },
  reading: { sections: whole },
  sorted: {
    sections: whole,
    offered: list(offeredCodec),
    placed: list(struct<Placed>({ verdict: verdictCodec, route })),
  },
});

const meeting = filledSince(
  { owned: false, refusals: 0 },
  struct<Meeting>({
    id: text,
    title: text,
    date: whole,
    attendees: list(text),
    overview: text,
    actions: text,
    link: nullable(text),
    owned: flag,
    refusals: whole,
    stage,
  }),
);

const sectionsCodec = list(struct<Section>({ n: whole, words: text }));

const MEETING = "meeting/";

const SECTIONS = "sections/";

const keyOf = (garden: string, id: string): string =>
  `${MEETING}${garden}/${id}`;

const sectionsKey = (garden: string, id: string): string =>
  `${SECTIONS}${garden}/${id}`;

const meetingIn = (raw: Json | null): Meeting | null =>
  decodedOr(meeting, raw, null);

export const meetingOf = async (
  tend: Tend,
  garden: string,
  id: string,
): Promise<Meeting | null> =>
  meetingIn(await tend.store.get(keyOf(garden, id)));

export const sectionsIn = async (
  tend: Tend,
  garden: string,
  id: string,
): Promise<readonly Section[]> =>
  decodedOr(sectionsCodec, await tend.store.get(sectionsKey(garden, id)), []);

export const meetingsIn = async (
  tend: Tend,
  garden: string,
): Promise<readonly Meeting[]> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(keyOf(garden, "")),
  );
  const read = await Promise.all(
    keys.map(async (key) => meetingIn(await tend.store.get(key))),
  );
  return read
    .flatMap((one) => (one === null ? [] : [one]))
    .sort((left, right) => right.date - left.date);
};

type Changed = "changed" | "unchanged" | "unkept";

export const changed = async (
  tend: Tend,
  garden: string,
  id: string,
  change: (now: Meeting | null) => Meeting | null | "same",
): Promise<Changed> => {
  const won = { now: false };
  const written = await tend.store.update(keyOf(garden, id), (raw) => {
    const next = change(meetingIn(raw));
    if (next === "same") return raw;
    won.now = true;
    return next as unknown as Json;
  });
  if (written.kind !== "written") return "unkept";
  return won.now ? "changed" : "unchanged";
};

const transacted = async (
  tend: Tend,
  garden: string,
  id: string,
  writes: (now: Meeting | null) => ReadonlyMap<string, Json | null> | "same",
): Promise<Changed> => {
  const won = { now: false };
  const written = await tend.store.transact((stored) => {
    const next = writes(meetingIn(stored.get(keyOf(garden, id))));
    if (next === "same") return new Map();
    won.now = true;
    return next;
  });
  if (written.kind !== "written") return "unkept";
  return won.now ? "changed" : "unchanged";
};

export const keptRead = (
  tend: Tend,
  garden: string,
  read: Read,
  over: (now: Meeting | null) => boolean,
): Promise<Changed> =>
  transacted(tend, garden, read.meeting.id, (now) =>
    over(now)
      ? new Map<string, Json>([
          [keyOf(garden, read.meeting.id), read.meeting as unknown as Json],
          ...(read.sections.length === 0
            ? []
            : [
                [
                  sectionsKey(garden, read.meeting.id),
                  read.sections as unknown as Json,
                ] as const,
              ]),
        ])
      : "same",
  );

export const removed = (
  tend: Tend,
  garden: string,
  id: string,
  when: (now: Meeting) => boolean,
): Promise<Changed> =>
  transacted(tend, garden, id, (now) =>
    now !== null && when(now)
      ? new Map([
          [keyOf(garden, id), null],
          [sectionsKey(garden, id), null],
        ])
      : "same",
  );

const withPlaced = (now: Meeting, move: (one: Placed) => Placed): Meeting =>
  now.stage.kind === "sorted"
    ? { ...now, stage: { ...now.stage, placed: now.stage.placed.map(move) } }
    : now;

export const rerouted = async (
  tend: Tend,
  garden: string,
  id: string,
  to: (one: Placed) => Route | null,
): Promise<Changed> =>
  changed(tend, garden, id, (now) => {
    if (now === null) return "same";
    const moved = placedIn(now).some((one) => to(one) !== null);
    return moved
      ? withPlaced(now, (one) => ({ ...one, route: to(one) ?? one.route }))
      : "same";
  });

export const placedIn = (one: Meeting): readonly Placed[] =>
  one.stage.kind === "sorted" ? one.stage.placed : [];

const lineOf = (said: Said): string => `${said.speaker}: ${said.words}`;

const sectionsOf = (said: readonly Said[]): readonly Section[] =>
  Array.from(
    { length: Math.ceil(said.length / SECTION_SENTENCES) },
    (_, at) => ({
      n: at + 1,
      words: said
        .slice(at * SECTION_SENTENCES, (at + 1) * SECTION_SENTENCES)
        .map(lineOf)
        .join("\n"),
    }),
  );

export const NOT_READY =
  "Fireflies has no transcript for it yet, so it is read again each hour until one comes";

export const UNCHECKED =
  "Fireflies has not said yet whether it recorded this meeting for the owner of the key, so nothing of it is read or sent: each look asks again";

export const readFrom = (transcript: Transcript, at: number): Read => {
  const sections = sectionsOf(transcript.said);
  return {
    meeting: {
      id: transcript.id,
      title: transcript.title,
      date: transcript.date,
      attendees: transcript.attendees,
      overview: transcript.overview,
      actions: transcript.actions,
      link: transcript.link,
      owned: true,
      refusals: 0,
      stage:
        sections.length === 0
          ? { kind: "unready", why: NOT_READY, at }
          : { kind: "reading", sections: sections.length },
    },
    sections,
  };
};

export const refusalOf = (answer: Answer | Got<unknown>): Refusal =>
  answer.kind === "refused"
    ? answer.refusal
    : refusal(
        "unreachable",
        answer.kind === "queued"
          ? answer.condition.waitsFor
          : "it answered nothing",
      );

export const unkept = (what: string, then: string): Refusal =>
  refusal(
    "unreachable",
    `the call ended before meetings could keep ${what}; ${then}`,
  );

export type Look = {
  readonly mark: number | null;
  readonly why: string | null;
  readonly cut: boolean;
  readonly unowned: number;
};

const lookCodec = filledSince(
  { unowned: 0 },
  struct<Look>({
    mark: nullable(whole),
    why: nullable(text),
    cut: flag,
    unowned: whole,
  }),
);

const UNLOOKED: Look = { mark: null, why: null, cut: false, unowned: 0 };

const LOOK = "look/";

const lookKey = (garden: string): string => `${LOOK}${garden}`;

export const lookOf = async (tend: Tend, garden: string): Promise<Look> =>
  decodedOr(lookCodec, await tend.store.get(lookKey(garden)), UNLOOKED);

export const looked = async (
  tend: Tend,
  garden: string,
  change: (now: Look) => Look,
): Promise<boolean> => {
  const written = await tend.store.update(lookKey(garden), (raw) => {
    const now = decodedOr(lookCodec, raw, UNLOOKED);
    const next = change(now);
    return next.mark === now.mark &&
      next.why === now.why &&
      next.cut === now.cut &&
      next.unowned === now.unowned
      ? raw
      : (next as unknown as Json);
  });
  return written.kind === "written";
};

export const forgotten = async (tend: Tend, garden: string): Promise<void> => {
  const keys = (await tend.store.keys()).filter(
    (key) =>
      key.startsWith(keyOf(garden, "")) ||
      key.startsWith(sectionsKey(garden, "")) ||
      key === lookKey(garden),
  );
  for (const key of keys) await tend.store.remove(key);
};
