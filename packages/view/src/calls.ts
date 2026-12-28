import {
  answersOf,
  ITS_RESULT,
  placeWordsOf,
  type At,
  type Call,
  type CallId,
  type CallTrouble,
  type TendyId,
} from "../../protocol/src/index";
import { automationsIn } from "./automations";
import { capitalised, cardOfAsk, mapPaused } from "./asks";
import {
  faceOf,
  homeOf,
  IDLE,
  isHelper,
  shownNameOf,
  WAITS_FOR_THE_WAKE,
  type Data,
  type Face,
  type Tendy,
  type TroubleAct,
  type TroubleShown,
  type TroubleView,
} from "./index";
import { snoozeOf } from "./snooze";
import { tendyOfCall } from "./waiting";

type Refused = Extract<CallTrouble, { readonly kind: "refused" }>;

const troubleAt = (tendy: Tendy, trouble: CallTrouble): At => {
  if (trouble.kind === "refused") return trouble.call.at;
  if (trouble.kind === "stalled") return trouble.state.at;
  return tendy.activeAt;
};

const troubleKey = (trouble: CallTrouble): string =>
  trouble.kind === "refused" ? `refused-${trouble.call.id}` : trouble.kind;

export const troubleCall = (tendy: Tendy, trouble: CallTrouble): Call => {
  const at = troubleAt(tendy, trouble);
  const key = troubleKey(trouble);
  return {
    id: `trouble-${tendy.id}-${key}` as CallId,
    from: tendy.id,
    askedBy: "tend",
    key,
    version: 1,
    changes: [],
    context: "",
    raisedAt: at,
    wants: { kind: "trouble", trouble },
  };
};

export const troubleOf = (call: Call): CallTrouble | null =>
  call.wants.kind === "trouble" ? call.wants.trouble : null;

type CallsIndex = {
  readonly asksByFrom: ReadonlyMap<TendyId, readonly Call[]>;
  readonly refusedByCaller: ReadonlyMap<TendyId, readonly Refused[]>;
  readonly helpersByParent: ReadonlyMap<TendyId, readonly Tendy[]>;
  readonly callsByTendy: Map<TendyId, readonly Call[]>;
  readonly faceByTendy: Map<TendyId, Face>;
  asksCalling: readonly Call[] | null;
};

const CALLS_CACHE = new WeakMap<Data, CallsIndex>();

const EMPTY_ASKS: readonly Call[] = [];
const EMPTY_REFUSED: readonly Refused[] = [];
const EMPTY_HELPERS: readonly Tendy[] = [];
const EMPTY_CALLS: readonly Call[] = [];

const indexOf = (data: Data): CallsIndex => {
  const cached = CALLS_CACHE.get(data);
  if (cached !== undefined) return cached;
  const known = new Set<string>();
  const helpersByParent = new Map<TendyId, Tendy[]>();
  for (const one of data.tendies) {
    known.add(one.id);
    if (one.parent !== null && isHelper(one)) {
      let list = helpersByParent.get(one.parent);
      if (list === undefined) {
        list = [];
        helpersByParent.set(one.parent, list);
      }
      list.push(one);
    }
  }
  const asksByFrom = new Map<TendyId, Call[]>();
  for (const ask of data.asks) {
    if (mapPaused(data, ask)) continue;
    let list = asksByFrom.get(ask.from);
    if (list === undefined) {
      list = [];
      asksByFrom.set(ask.from, list);
    }
    list.push(ask);
  }
  const homeId = homeOf(data)?.id ?? null;
  const refusedByCaller = new Map<TendyId, Refused[]>();
  for (const call of data.waiting) {
    if (call.refused !== null) {
      const tendy = tendyOfCall(data, call);
      const caller = tendy !== null && known.has(tendy) ? tendy : homeId;
      if (caller !== null) {
        let list = refusedByCaller.get(caller);
        if (list === undefined) {
          list = [];
          refusedByCaller.set(caller, list);
        }
        list.push({ kind: "refused", call, why: call.refused.why });
      }
    }
  }
  const index: CallsIndex = {
    asksByFrom,
    refusedByCaller,
    helpersByParent,
    callsByTendy: new Map(),
    faceByTendy: new Map(),
    asksCalling: null,
  };
  CALLS_CACHE.set(data, index);
  return index;
};

const stateTroubles = (data: Data, tendy: Tendy): readonly CallTrouble[] => {
  const { state } = tendy;
  if (state.kind === "chooses") return [{ kind: "chooses", to: state.to }];
  // A stall told to no Tendy is told to the person.
  if (state.kind === "missed" && state.owedTo === null)
    return [{ kind: "stalled", state }];
  if (
    state.kind === "stoppedByDaemon" &&
    state.revival.kind === "refused" &&
    automationsIn(data, tendy.parent ?? tendy.id) === "on"
  )
    return [{ kind: "unrevived", why: state.revival.why }];
  return [];
};

export const callsOf = (data: Data, tendy: Tendy): readonly Call[] => {
  const index = indexOf(data);
  const cached = index.callsByTendy.get(tendy.id);
  if (cached !== undefined) return cached;
  const asks = index.asksByFrom.get(tendy.id) ?? EMPTY_ASKS;
  const refused = index.refusedByCaller.get(tendy.id) ?? EMPTY_REFUSED;
  const state = stateTroubles(data, tendy);
  const result: readonly Call[] =
    asks.length === 0 && refused.length === 0 && state.length === 0
      ? EMPTY_CALLS
      : [
          ...asks,
          ...[...refused, ...state].map((trouble) =>
            troubleCall(tendy, trouble),
          ),
        ];
  index.callsByTendy.set(tendy.id, result);
  return result;
};

export const callsOnYou = (data: Data, tendy: Tendy): boolean =>
  snoozeOf(data, tendy.id) === null && callsOf(data, tendy).length > 0;

export const asksCalling = (data: Data): readonly Call[] => {
  const index = indexOf(data);
  if (index.asksCalling !== null) return index.asksCalling;
  const calling = new Set<string>();
  const known = new Set<string>();
  for (const tendy of data.tendies) {
    known.add(tendy.id);
    if (snoozeOf(data, tendy.id) === null) {
      for (const call of callsOf(data, tendy)) {
        if (call.wants.kind !== "trouble") calling.add(call.id);
      }
    }
  }
  const result = data.asks.filter(
    (ask) => calling.has(ask.id) || !known.has(ask.from),
  );
  index.asksCalling = result;
  return result;
};

const helpersOf = (data: Data, tendy: Tendy): readonly Tendy[] =>
  indexOf(data).helpersByParent.get(tendy.id) ?? EMPTY_HELPERS;

export const callsOnYouAt = (data: Data, tendy: Tendy): boolean => {
  if (callsOnYou(data, tendy)) return true;
  const helpers = helpersOf(data, tendy);
  for (let i = 0; i < helpers.length; i += 1) {
    if (callsOnYou(data, helpers[i]!)) return true;
  }
  return false;
};

const hasNonUnrevived = (calls: readonly Call[]): boolean => {
  for (let i = 0; i < calls.length; i += 1) {
    if (troubleOf(calls[i]!)?.kind !== "unrevived") return true;
  }
  return false;
};

const questionWaits = (data: Data, tendy: Tendy): boolean => {
  if (snoozeOf(data, tendy.id) === null) return false;
  if (hasNonUnrevived(callsOf(data, tendy))) return true;
  const helpers = helpersOf(data, tendy);
  for (let i = 0; i < helpers.length; i += 1) {
    if (hasNonUnrevived(callsOf(data, helpers[i]!))) return true;
  }
  return false;
};

export const faceIn = (data: Data, tendy: Tendy): Face => {
  const index = indexOf(data);
  const cached = index.faceByTendy.get(tendy.id);
  if (cached !== undefined) return cached;
  const face = faceOf(tendy.state, callsOnYouAt(data, tendy));
  const result =
    face === IDLE && questionWaits(data, tendy) ? WAITS_FOR_THE_WAKE : face;
  index.faceByTendy.set(tendy.id, result);
  return result;
};

type Stalled = Extract<CallTrouble, { readonly kind: "stalled" }>;

const stalledWords = ({ state }: Stalled): string =>
  state.owes === ITS_RESULT
    ? "Stopped without leaving its result."
    : `Stopped before this was done: ${state.owes}.`;

export const stateCallWords = (
  tendy: Tendy,
  trouble: Exclude<CallTrouble, Refused>,
): string => {
  if (trouble.kind === "unrevived")
    return `Not revived after the restart: ${trouble.why}`;
  if (trouble.kind === "stalled") return stalledWords(trouble);
  return `Waits for you to leave it on ${placeWordsOf(trouble.to)} or keep it on ${placeWordsOf(tendy.machine)}`;
};

const NO_ACTS: readonly TroubleAct[] = [];

// A stall is the person's to end: one more reminder, or rest until the work changes.
export const troubleActs = (
  tendy: Tendy,
  trouble: Exclude<CallTrouble, Refused>,
): readonly TroubleAct[] =>
  trouble.kind === "stalled"
    ? [
        {
          word: "Remind it",
          act: { kind: "unstall", tendy: tendy.id, how: "remind" },
        },
        {
          word: "Let it rest",
          act: { kind: "unstall", tendy: tendy.id, how: "rest" },
        },
      ]
    : NO_ACTS;

export const stateShown = (
  data: Data,
  tendy: Tendy,
  trouble: Exclude<CallTrouble, Refused>,
): TroubleShown => ({
  kind: "state",
  who: shownNameOf(data, tendy),
  words:
    trouble.kind === "stalled"
      ? `${stalledWords(trouble)} ${capitalised(trouble.state.failure)}.`
      : stateCallWords(tendy, trouble),
  acts: troubleActs(tendy, trouble),
});

export const stateTroublesOf = (
  data: Data,
  tendy: Tendy,
): readonly TroubleView[] =>
  callsOf(data, tendy).flatMap((call): readonly TroubleView[] => {
    const trouble = troubleOf(call);
    return trouble === null || trouble.kind === "refused"
      ? []
      : [
          {
            key: call.id,
            wants: { kind: "trouble", shown: stateShown(data, tendy, trouble) },
          },
        ];
  });

export type Alert = {
  readonly key: string;
  /** What the person sees of it: alerts on one card are told as one. */
  readonly card: string;
  readonly from: TendyId;
};

const askKey = (ask: Call): string =>
  JSON.stringify([
    ask.from,
    ask.id,
    ask.changes.filter((one) => one.options === "changed").length,
    answersOf(ask.wants)?.overdue ?? false,
  ]);

const stallAlerts = (data: Data, tendies: readonly Tendy[]): readonly Alert[] =>
  tendies.flatMap((tendy) =>
    stateTroubles(data, tendy).flatMap((trouble) => {
      if (trouble.kind !== "stalled") return [];
      const key = JSON.stringify(["stalled", tendy.id, trouble.state.at]);
      return [{ key, card: key, from: tendy.id }];
    }),
  );

// What may alert the person's phone: each ask and each stall told to nobody, in gardens awake now.
export const alertsCalling = (data: Data): readonly Alert[] => [
  ...asksCalling(data).map((ask) => ({
    key: askKey(ask),
    card: cardOfAsk(data, ask),
    from: ask.from,
  })),
  ...stallAlerts(
    data,
    data.tendies.filter((tendy) => snoozeOf(data, tendy.id) === null),
  ),
];

// The key of every alert there is, awake or asleep: one a snooze held back is not new when its garden wakes.
export const alertsKnown = (data: Data): readonly string[] => [
  ...data.asks.map(askKey),
  ...stallAlerts(data, data.tendies).map(({ key }) => key),
];
