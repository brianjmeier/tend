import {
  actsFor,
  refusal,
  valueOf,
  type Got,
  type Outcome,
  type Refusal,
  type Tend,
} from "tend";

import { readingState } from "../reading/index";
import type { Fireflies, Listed, RecordedFor, Transcript } from "./fireflies";
import {
  changed,
  keptRead,
  looked,
  lookOf,
  meetingsIn,
  placedIn,
  readFrom,
  refusalOf,
  removed,
  sectionsIn,
  unkept,
  WINDOW_MS,
  type Meeting,
  type Read,
} from "./kept";
import {
  asksOn,
  closedAsk,
  itemOf,
  openAsks,
  peersFor,
  readingKey,
  routed,
  routes,
  SORTED,
  type Item,
  type Open,
} from "./sorting";

export const LOOK_MS = 10 * 60_000;

export const REFUSALS_AT_MOST = WINDOW_MS / LOOK_MS;

const UNREADY_AGAIN_MS = 60 * 60_000;

export type Seen =
  | {
      readonly kind: "listed";
      readonly fresh: readonly Listed[];
      readonly cut: boolean;
      readonly unowned: number;
      readonly at: number;
      readonly kept: readonly Meeting[];
    }
  | { readonly kind: "failed"; readonly refusal: Refusal };

export type Reach = (tend: Tend) => Fireflies;

const SETTLED: Outcome = { kind: "settled" };

const asksOpenOn = (one: Meeting, open: Open): boolean =>
  placedIn(one).some(
    (placed) => placed.route.kind === "asked" && !closedAsk(placed.route, open),
  );

const past = (one: Meeting, at: number): boolean => one.date < at - WINDOW_MS;

const stale = (one: Meeting, at: number, open: Open): boolean =>
  past(one, at) && !asksOpenOn(one, open);

const due = (one: Meeting, at: number): boolean =>
  one.stage.kind === "unready" && at - one.stage.at >= UNREADY_AGAIN_MS;

const owes = (one: Meeting, at: number, open: Open): boolean =>
  !one.owned ||
  stale(one, at, open) ||
  one.stage.kind === "reading" ||
  due(one, at) ||
  routes(one, at, open);

export const looking =
  (reach: Reach) =>
  async (tend: Tend): Promise<Seen | null> => {
    const garden = actsFor(tend.caller);
    const look = await lookOf(tend, garden);
    const at = tend.world.clock.now();
    const listed = await reach(tend).list(at - WINDOW_MS);
    if (listed.kind !== "value")
      return { kind: "failed", refusal: refusalOf(listed) };
    const kept = await meetingsIn(tend, garden);
    const fresh = listed.value.meetings.filter(
      (one) =>
        one.date >= at - WINDOW_MS && !kept.some((was) => was.id === one.id),
    );
    const open = openAsks(tend);
    const quiet =
      fresh.length === 0 &&
      look.why === null &&
      look.cut === listed.value.cut &&
      look.unowned === listed.value.unowned &&
      !kept.some((one) => owes(one, at, open));
    return quiet
      ? null
      : {
          kind: "listed",
          fresh,
          cut: listed.value.cut,
          unowned: listed.value.unowned,
          at,
          kept,
        };
  };

const unreadFrom = (one: Listed, why: string, at: number): Read => ({
  meeting: {
    id: one.id,
    title: one.title,
    date: one.date,
    attendees: [],
    overview: "",
    actions: "",
    link: null,
    owned: true,
    refusals: 0,
    stage: { kind: "unready", why, at },
  },
  sections: [],
});

const readOf = async (
  reach: Reach,
  tend: Tend,
  one: Listed,
  at: number,
): Promise<Read> => {
  const got: Got<Transcript> = await reach(tend).read(one.id);
  return got.kind === "value"
    ? readFrom(got.value, at)
    : unreadFrom(one, refusalOf(got).why, at);
};

const UNKEPT = unkept("what it read", "it reads it again on its next look");

export const readerFailedWords = (why: string): string =>
  `the Reader of these meetings failed, as ${why}, so a new Reader reads them on the next look`;

export const readerUnstartedWords = (why: string): string =>
  `no Reader could start to read these meetings: ${why}`;

const shownFailed = async (
  tend: Tend,
  garden: string,
  why: string,
): Promise<Outcome> => {
  await looked(tend, garden, (now) => ({ ...now, why }));
  return { kind: "failed", refusal: refusal("unreachable", why) };
};

const assigned = async (
  tend: Tend,
  garden: string,
  waiting: readonly Read[],
): Promise<Outcome> => {
  const gardens = peersFor(tend, garden);
  const assign = (items: readonly Item[]) =>
    tend.call("reading.assign", {
      adopt: "any",
      once: tend.world.ids.mint(),
      key: readingKey(garden),
      under: "caller",
      items,
      then: SORTED,
    });
  const state = valueOf(
    await assign(waiting.map((one) => itemOf(one, gardens))),
    "state",
    readingState,
  );
  if (state.kind !== "value")
    return { kind: "failed", refusal: refusalOf(state) };
  if (state.value.kind === "unstarted")
    return shownFailed(tend, garden, readerUnstartedWords(state.value.why));
  if (state.value.kind !== "failed") return SETTLED;
  const ended = await assign([]);
  return shownFailed(
    tend,
    garden,
    ended.kind === "refused"
      ? `${readerFailedWords(state.value.why)}; ending it was refused: ${ended.refusal.why}`
      : readerFailedWords(state.value.why),
  );
};

const waitingIn = (
  tend: Tend,
  garden: string,
  meetings: readonly Meeting[],
  reads: ReadonlyMap<string, Read>,
): Promise<readonly Read[]> =>
  Promise.all(
    meetings
      .filter((one) => one.stage.kind === "reading")
      .map(
        async (one) =>
          reads.get(one.id) ?? {
            meeting: one,
            sections: await sectionsIn(tend, garden, one.id),
          },
      ),
  );

// A look that is refused checks no owner, so the Reader keeps only the meetings known to be the owner's.
const takenFromReader = async (tend: Tend, garden: string): Promise<void> => {
  const kept = await meetingsIn(tend, garden);
  if (kept.every((one) => one.owned || one.stage.kind !== "reading")) return;
  const owned = kept.filter((one) => one.owned);
  await assigned(tend, garden, await waitingIn(tend, garden, owned, new Map()));
};

const NOT_THEIRS =
  "Fireflies did not record this meeting for the owner of the key, so meetings no longer keeps it";

const NOBODYS =
  "Fireflies did not say within 7 days whom it recorded this meeting for, so meetings no longer keeps it";

const refusedWords = (why: string): string =>
  `Fireflies would not say whom it recorded this meeting for in ${REFUSALS_AT_MOST} looks, so meetings no longer keeps it: ${why}`;

const whyDropped = (said: Got<RecordedFor>): string => {
  if (said.kind !== "value") return refusedWords(refusalOf(said).why);
  return said.value === "another" ? NOT_THEIRS : NOBODYS;
};

const ownedNow = async (
  reach: Reach,
  tend: Tend,
  garden: string,
  one: Meeting,
  at: number,
): Promise<boolean> => {
  const said = await reach(tend).recordedFor(one.id);
  if (said.kind === "value" && said.value === "owner") {
    const kept = await changed(tend, garden, one.id, (now) =>
      now === null || now.owned ? "same" : { ...now, owned: true },
    );
    return kept !== "unkept";
  }
  const another = said.kind === "value" && said.value === "another";
  if (!another && !past(one, at)) return false;
  if (said.kind !== "value" && one.refusals + 1 < REFUSALS_AT_MOST) {
    await changed(tend, garden, one.id, (now) =>
      now === null ? "same" : { ...now, refusals: now.refusals + 1 },
    );
    return false;
  }
  if ((await removed(tend, garden, one.id, (now) => !now.owned)) === "unkept")
    return false;
  const why = whyDropped(said);
  for (const ask of asksOn(one))
    await (tend.caller.kind === "person"
      ? tend.withdraw(ask, why)
      : tend.close(ask, why, null));
  return false;
};

export const lookThen =
  (reach: Reach) =>
  async (tend: Tend, seen: Seen): Promise<Outcome> => {
    const garden = actsFor(tend.caller);
    if (seen.kind === "failed") {
      await takenFromReader(tend, garden);
      await looked(tend, garden, (now) => ({ ...now, why: seen.refusal.why }));
      return { kind: "failed", refusal: seen.refusal };
    }
    const outcomes: Outcome[] = [];
    const open = openAsks(tend);
    const gone = new Set<string>();
    for (const one of seen.kept)
      if (
        stale(one, seen.at, open) &&
        (await removed(tend, garden, one.id, (now) =>
          stale(now, seen.at, open),
        )) === "changed"
      )
        gone.add(one.id);
    const kept: Meeting[] = [];
    for (const one of seen.kept)
      if (
        !gone.has(one.id) &&
        (one.owned || (await ownedNow(reach, tend, garden, one, seen.at)))
      )
        kept.push(one);
    const reads = new Map<string, Read>();
    for (const one of seen.fresh) {
      const read = await readOf(reach, tend, one, seen.at);
      const wrote = await keptRead(tend, garden, read, (now) => now === null);
      if (wrote === "unkept")
        outcomes.push({ kind: "failed", refusal: UNKEPT });
      if (wrote === "changed") reads.set(one.id, read);
    }
    for (const one of kept.filter((each) => due(each, seen.at))) {
      const read = await readOf(reach, tend, one, seen.at);
      if (
        (await keptRead(
          tend,
          garden,
          read,
          (now) => now !== null && due(now, seen.at),
        )) === "changed"
      )
        reads.set(one.id, read);
    }
    if (outcomes.length === 0)
      await looked(tend, garden, () => ({
        mark: seen.at,
        why: null,
        cut: seen.cut,
        unowned: seen.unowned,
      }));
    const meetings = [
      ...kept.filter((one) => !reads.has(one.id)),
      ...[...reads.values()].map((read) => read.meeting),
    ];
    for (const one of meetings)
      if (routes(one, seen.at, open))
        outcomes.push(await routed(tend, garden, one.id, open));
    outcomes.push(
      await assigned(
        tend,
        garden,
        await waitingIn(tend, garden, meetings, reads),
      ),
    );
    return outcomes.find((one) => one.kind !== "settled") ?? SETTLED;
  };

export const lookedNow = async (reach: Reach, tend: Tend): Promise<Outcome> => {
  const seen = await looking(reach)(tend);
  return seen === null ? SETTLED : lookThen(reach)(tend, seen);
};
