import { createContext, useContext, useMemo, type ReactNode } from "react";

import {
  isKept,
  linksByName,
  TendyId,
  type KeptCall,
  type Subject,
  type CallTally,
} from "../../../../packages/protocol/src/index";
import {
  askerWords,
  askViewOf,
  mapKeyOf,
  mapPaused,
  grouped,
  type Group,
  askWhoOf,
} from "../../../../packages/view/src/asks";
import {
  fillBoard,
  gardenFactsOf,
  gardenLineOf,
  gardenPathOf,
  failedHeld,
  listWaits,
  type GardenLine,
} from "../../../../packages/view/src/fill";
import {
  homeOf,
  isHelper,
  listedAt,
  tallyOf,
  type Act,
  type AskView,
  type WordsDrawn,
  type AskWho,
  type Board,
  type BoardRegion,
  type Data,
  type DetailsView,
  type HoldsView,
  type Tendy,
} from "../../../../packages/view/src/index";
import {
  boardOffered,
  type Offered,
} from "../../../../packages/view/src/offered";
import {
  isWaiting,
  nameIn,
  tendyOfCall,
  waitingWords,
  waitsWords,
} from "../../../../packages/view/src/waiting";
import {
  callsOf,
  stateCallWords,
  troubleOf,
} from "../../../../packages/view/src/calls";
import { callsReach } from "../../../../packages/view/src/snooze";
import type { Send } from "./acts";
import { useWords, WordsContext } from "../transcript/markdown";
import { useTendyRefs } from "../transcript/tendy-refs";

export type InView =
  | { readonly kind: "garden" }
  | { readonly kind: "terminal"; readonly tendy: TendyId }
  | { readonly kind: "page"; readonly page: Subject["kind"] };

export const GARDEN_IN_VIEW: InView = { kind: "garden" };

export const inViewOf = (shown: Subject, garden: boolean): InView => {
  if (garden) return GARDEN_IN_VIEW;
  if (shown.kind === "terminal")
    return { kind: "terminal", tendy: shown.tendy };
  return { kind: "page", page: shown.kind };
};

export const footOf = ({ inView, here }: Moment): TendyId | null => {
  if (inView.kind === "garden") return here;
  if (inView.kind === "terminal") return inView.tendy;
  return null;
};

export type Moment = {
  readonly data: Data;
  readonly now: number;
  readonly here: TendyId;
  readonly inView: InView;
};

export type Live = Moment & { readonly act: Send };

export const gardenInView = (live: Live): TendyId | null =>
  live.inView.kind === "garden" ? live.here : null;

const LiveContext = createContext<Live | null>(null);

export function LiveData({
  live,
  children,
}: {
  readonly live: Live;
  readonly children: ReactNode;
}) {
  return <LiveContext.Provider value={live}>{children}</LiveContext.Provider>;
}

const NO_LIVE_DATA = "Nothing live reaches this part here.";

export const NOT_HERE = { words: "The garden in view is not here." };

export type Missing = { readonly words: string };

export function Unread({ missing }: { readonly missing: Missing }) {
  return (
    <p data-unread="" className="m-0 text-meta text-muted">
      {missing.words}
    </p>
  );
}

export const useLiveHere = (): Live | null => useContext(LiveContext);

export const useLive = (): Live => {
  const live = useLiveHere();
  if (live === null) throw new Error(NO_LIVE_DATA);
  return live;
};

export function Reading<T>({
  find,
  missing,
  children,
}: {
  readonly find: (live: Live) => T | null;
  readonly missing: Missing;
  readonly children: (found: T, live: Live) => ReactNode;
}) {
  const live = useLive();
  const found = find(live);
  return found === null ? <Unread missing={missing} /> : children(found, live);
}

type LiveDataCache = {
  readonly byId: ReadonlyMap<string, Tendy>;
  readonly children: ReadonlyMap<string, readonly Tendy[]>;
  readonly needsCache: Map<string, readonly Needed[]>;
  callingRows?: ReadonlySet<TendyId>;
};

const LIVE_DATA_CACHE = new WeakMap<Data, LiveDataCache>();
const EMPTY_TENDY_LIST: readonly Tendy[] = [];

const liveCacheOf = (data: Data): LiveDataCache => {
  const cached = LIVE_DATA_CACHE.get(data);
  if (cached !== undefined) return cached;
  const byId = new Map<string, Tendy>();
  const children = new Map<string, Tendy[]>();
  for (const one of data.tendies) {
    byId.set(one.id, one);
    if (one.parent !== null) {
      let list = children.get(one.parent);
      if (list === undefined) {
        list = [];
        children.set(one.parent, list);
      }
      list.push(one);
    }
  }
  const entry: LiveDataCache = {
    byId,
    children,
    needsCache: new Map(),
  };
  LIVE_DATA_CACHE.set(data, entry);
  return entry;
};

export const tendyIn = (data: Data, id: string): Tendy | null =>
  liveCacheOf(data).byId.get(id) ?? null;

export const whoIn = (data: Data, id: string): AskWho | null => {
  const tendy = tendyIn(data, id);
  return tendy === null ? null : askWhoOf(data, tendy);
};

export const settledIn = (
  { data }: Live,
  id: string,
): Data["answered"][number] | null =>
  data.answered.find((one) => one.ask.id === id) ?? null;

export const askIn = (
  { data, now }: Pick<Moment, "data" | "now">,
  id: string,
): AskView | null => {
  const ask = data.asks.find(
    (one): one is KeptCall =>
      isKept(one) && one.id === id && !mapPaused(data, one),
  );
  const asker = ask === undefined ? null : tendyIn(data, ask.from);
  return ask === undefined || asker === null
    ? null
    : askViewOf(data, asker, ask, now);
};

export const helpersOf = (data: Data, tendy: TendyId): readonly TendyId[] =>
  (liveCacheOf(data).children.get(tendy) ?? EMPTY_TENDY_LIST)
    .filter(isHelper)
    .map((one) => one.id);

export const ownAskIn = (live: Live, id: string): AskView | null => {
  const ask = live.data.asks.find((one) => one.id === id);
  const own =
    ask !== undefined &&
    (ask.from === live.here ||
      helpersOf(live.data, live.here).includes(ask.from));
  return own ? askIn(live, id) : null;
};

const underTendies = (
  cache: LiveDataCache,
  id: TendyId,
  out: Tendy[],
): void => {
  const self = cache.byId.get(id);
  if (self !== undefined) out.push(self);
  const kids = cache.children.get(id);
  if (kids !== undefined) {
    for (let i = 0; i < kids.length; i += 1)
      underTendies(cache, kids[i]!.id, out);
  }
};

export type Needed = {
  readonly key: string;
  /** Every Tendy it waits for, first the one it opens at. */
  readonly askers: readonly [string, ...string[]];
  readonly line: string;
  readonly alone: string;
  readonly wordsDrawn: WordsDrawn;
  readonly open: Act;
} & (
  { readonly on: "you"; readonly wants: CallTally } | { readonly on: "link" }
);

export const neededOfAsk = (ask: AskView): Needed => ({
  key: ask.key,
  askers: [ask.who.id],
  line: `${askerWords(ask.who.name, ask.wants.kind)}: ${ask.line}`,
  alone: ask.line,
  wordsDrawn: ask.wordsDrawn,
  on: "you",
  wants: tallyOf(ask),
  open: ask.open,
});

/** Words that may repeat what another machine or a program said, so no link in them is live. */
const told = (
  line: string,
  alone: string,
): Pick<Needed, "line" | "alone" | "wordsDrawn"> => ({
  line: linksByName(line),
  alone: linksByName(alone),
  wordsDrawn: "plain",
});

const neededOfCard = ([first, ...rest]: Group<AskView>): Needed => {
  const others = new Set(rest.map(({ who }) => who.id));
  others.delete(first.who.id);
  return { ...neededOfAsk(first), askers: [first.who.id, ...others] };
};

export const stepIn = (tendy: TendyId): Act => ({
  kind: "open",
  subject: { kind: "tendy", tendy },
});

const needsSeenFrom = (
  live: Live,
  id: TendyId,
  from: TendyId,
): readonly Needed[] => {
  const { data } = live;
  const cache = liveCacheOf(data);
  // Needs keep the ask's words and action, without its changing age.
  const key = `${id}\u0000${from}`;
  const cached = cache.needsCache.get(key);
  if (cached !== undefined) return cached;
  const allUnder: Tendy[] = [];
  underTendies(cache, id, allUnder);
  const inside = allUnder.filter((tendy) => callsReach(data, from, tendy.id));
  const called = inside.flatMap((tendy) =>
    callsOf(data, tendy).map((call) => ({ tendy, call })),
  );
  const asked = new Set(
    called.flatMap(({ call }) =>
      call.wants.kind === "trouble" ? [] : [call.id],
    ),
  );
  const asks =
    asked.size === 0
      ? []
      : data.asks
          .filter((ask) => asked.has(ask.id))
          .flatMap((ask) => askIn(live, ask.id) ?? []);
  const ownFirst =
    asks.length === 0
      ? []
      : [
          ...asks.filter((ask) => ask.raisedBy === "itself"),
          ...asks.filter((ask) => ask.raisedBy === "tend"),
        ];
  const waits = called.flatMap(({ tendy, call }): readonly Needed[] => {
    const trouble = troubleOf(call);
    if (trouble === null) return [];
    if (trouble.kind === "refused") {
      const words = `${waitingWords(data, trouble.call)} was refused on ${trouble.call.machine}: ${trouble.why}`;
      return [
        {
          key: trouble.call.id,
          askers: [tendy.id],
          ...told(words, words),
          on: "you",
          wants: { kind: "trouble" },
          open: stepIn(tendy.id),
        },
      ];
    }
    const words = stateCallWords(tendy, trouble);
    return [
      {
        key: `${trouble.kind}-${tendy.id}`,
        askers: [tendy.id],
        ...told(`${nameIn(data, tendy.id)}: ${words}`, words),
        on: "you",
        wants: { kind: "trouble" },
        open: stepIn(tendy.id),
      },
    ];
  });
  const held = new Set<string>(inside.map((tendy) => tendy.id));
  const links =
    data.waiting.length === 0
      ? []
      : data.waiting.flatMap((call): readonly Needed[] => {
          const tendy = isWaiting(call) ? tendyOfCall(data, call) : null;
          if (tendy === null || !held.has(tendy)) return [];
          const words = waitsWords(waitingWords(data, call), call.machine);
          return [
            {
              key: call.id,
              askers: [tendy],
              ...told(words, words),
              on: "link",
              open: stepIn(tendy),
            },
          ];
        });
  const result: readonly Needed[] =
    ownFirst.length === 0 && waits.length === 0 && links.length === 0
      ? []
      : [...grouped(ownFirst, mapKeyOf).map(neededOfCard), ...waits, ...links];
  cache.needsCache.set(key, result);
  return result;
};

export const needsUnder = (live: Live, id: TendyId): readonly Needed[] =>
  needsSeenFrom(live, id, live.here);

export const waitsOnYou = (live: Live, id: TendyId): boolean =>
  needsUnder(live, id).some((need) => need.on === "you");

export const inTreeOrder = ({ data }: Pick<Live, "data">): readonly Tendy[] => {
  const home = homeOf(data);
  const order: Tendy[] = [];
  if (home !== null) underTendies(liveCacheOf(data), home.id, order);
  return order;
};

export const waitersIn = (live: Live): readonly TendyId[] => {
  const home = homeOf(live.data);
  if (home === null) return [];
  return [
    ...new Set(
      needsSeenFrom(live, home.id, home.id).flatMap((need) =>
        need.on === "you" ? need.askers.map((one) => TendyId.spelled(one)) : [],
      ),
    ),
  ];
};

export const callingRows = (live: Live): ReadonlySet<TendyId> => {
  const cache = liveCacheOf(live.data);
  if (cache.callingRows === undefined)
    cache.callingRows = new Set(
      waitersIn(live).map((id) => listedAt(live.data, id)),
    );
  return cache.callingRows;
};

export function GardensInWords({ children }: { readonly children: ReactNode }) {
  const live = useLive();
  const words = useWords();
  const refs = useTendyRefs(live.data.tendies, live.act);
  const named = useMemo(() => ({ ...words, tendies: refs }), [words, refs]);
  return (
    <WordsContext.Provider value={named}>{children}</WordsContext.Provider>
  );
}

export const ancestorsIn = (live: Live) => {
  const path = gardenPathOf(live.data, live.here);
  return path.length === 0 ? null : path.slice(0, -1);
};

export const stepInto = (live: Live, line: GardenLine) =>
  live.act({ kind: "open", subject: line.subject });

export const subjectOf = (data: Data, tendy: Tendy): Subject =>
  gardenLineOf(data, tendy).subject;

export const standingIn = (live: Moment, id: TendyId): DetailsView | null => {
  const tendy = tendyIn(live.data, id);
  return tendy === null
    ? null
    : gardenFactsOf(subjectOf(live.data, tendy), live.data, live.now).details;
};

const wholeBoardIn = (live: Live): Board | null => {
  const tendy = tendyIn(live.data, live.here);
  return tendy === null
    ? null
    : fillBoard(subjectOf(live.data, tendy), tendy.board, live.data, live.now);
};

export const boardIn = (live: Live, offered: Offered): Board | null => {
  const whole = wholeBoardIn(live);
  return whole === null ? null : boardOffered(whole, offered);
};

export type RegionPlaced =
  | { readonly kind: "shown"; readonly shown: BoardRegion }
  | { readonly kind: "withheld" };

export const regionPlacedIn = (
  live: Live,
  region: string,
  offered: Offered,
): RegionPlaced | null => {
  const whole = wholeBoardIn(live);
  if (
    whole === null ||
    !whole.regions.some((shown) => shown.region.id === region)
  )
    return null;
  const shown = boardOffered(whole, offered).regions.find(
    (one) => one.region.id === region,
  );
  return shown === undefined ? { kind: "withheld" } : { kind: "shown", shown };
};

export const regionIn = (
  live: Live,
  region: string,
  offered: Offered,
): BoardRegion | null => {
  const placed = regionPlacedIn(live, region, offered);
  return placed !== null && placed.kind === "shown" ? placed.shown : null;
};

export const holdsIn = (live: Live): HoldsView | null => {
  const tendy = tendyIn(live.data, live.here);
  return tendy === null
    ? null
    : gardenFactsOf(subjectOf(live.data, tendy), live.data, live.now).holds;
};

const regionWaits = (live: Live, region: string, offered: Offered): number => {
  const view = regionIn(live, region, offered)?.view;
  return view === undefined || view === null || view.shape !== "list"
    ? 0
    : listWaits(view.view);
};

export type Behind = { readonly waits: number; readonly failed: number };

export const NOTHING_BEHIND: Behind = { waits: 0, failed: 0 };

export const behind = (
  live: Live,
  offered: Offered,
  holds: boolean,
  regions: readonly string[],
): Behind => {
  const held = holds ? holdsIn(live) : null;
  return {
    waits: regions.reduce(
      (sum, region) => sum + regionWaits(live, region, offered),
      0,
    ),
    failed: held === null ? 0 : failedHeld(held),
  };
};
