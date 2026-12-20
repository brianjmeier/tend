import {
  CONTEXT_FACT,
  limitKindWords,
  limitLabel,
  limitOf,
  limitsReportedBy,
  MODEL_FACT,
  tokensOf,
  type At,
  type Fact,
  type LimitKind,
  type LimitShown,
  type PickedCredential,
  type UsageReading,
} from "../../../../packages/protocol/src/index";
import type { RingLayer, RingShown, RingTone } from "../kit/usage-ring";
import { atWords, type ViewerClock } from "../transcript/turn-time";

export type PrintedFact = {
  readonly words: string;
  readonly whenNarrow: "stays" | "hides";
};

export type PrintLine = {
  readonly facts: readonly PrintedFact[];
  readonly rings: readonly RingShown[];
};

export const NO_PRINT_LINE: PrintLine = { facts: [], rings: [] };

export const USAGE_NEAR = 0.8;

export const CONTEXT_NEAR = 0.9;

export type Teller = {
  readonly program: string;
  readonly account: string | null;
  readonly windows: readonly LimitKind[];
};

const PLAIN_VALUE: ReadonlySet<string> = new Set(["cost", "outputRate"]);

const STAYS_NARROW: ReadonlySet<string> = new Set(["cost"]);

const printed = (fact: Fact): PrintedFact => ({
  words: PLAIN_VALUE.has(fact.id) ? fact.value : `${fact.label} ${fact.value}`,
  whenNarrow: STAYS_NARROW.has(fact.id) ? "stays" : "hides",
});

const SUBSCRIPTION_WINDOWS: readonly LimitKind[] = ["weekly", "five-hour"];

const OUTSIDE_IN: readonly LimitKind[] = [
  ...SUBSCRIPTION_WINDOWS,
  "budget",
  "usage",
];

export const subscriptionWindows = (
  kind: string | null,
  credential: PickedCredential | null,
): readonly LimitKind[] => {
  if (kind === null || credential?.kind === "tag") return [];
  const reported = limitsReportedBy(kind);
  return SUBSCRIPTION_WINDOWS.filter((window) => reported.includes(window));
};

const usageTone = (share: number): RingTone =>
  share >= USAGE_NEAR ? "near" : "calm";

const contextRing = (fact: Fact): RingShown | null => {
  const gauge = fact.gauge;
  if (gauge === null) return null;
  const share = gauge.percent / 100;
  const near = share >= CONTEXT_NEAR;
  const tokens =
    gauge.used === null || gauge.size === null
      ? null
      : `${tokensOf(gauge.used)} of ${tokensOf(gauge.size)} tokens`;
  const note = near
    ? [tokens, "nearly full"].filter((part) => part !== null).join(" · ")
    : tokens;
  return {
    kind: "context",
    title: null,
    layers: [{ label: "Context", share, tone: near ? "near" : "calm", note }],
  };
};

const spentKind = (limit: LimitShown): LimitKind =>
  limitOf(limitKindWords(limit.limit, limit.reason));

const spentLayer = (
  limit: LimitShown,
  now: number,
  clock: ViewerClock,
): RingLayer => ({
  label: limitLabel(spentKind(limit)),
  share: 1,
  tone: "out",
  note:
    limit.frees === null
      ? "used up"
      : `used up · back ${atWords(limit.frees, now, clock)}`,
});

type LiveReading = UsageReading & { readonly resets: At };

const readLayer = (
  kind: LimitKind,
  readings: readonly LiveReading[],
  now: number,
  clock: ViewerClock,
): RingLayer => {
  const read =
    readings
      .filter((reading) => limitOf(reading.window) === kind)
      .sort((one, other) => other.utilization - one.utilization)[0] ?? null;
  if (read === null)
    return {
      label: limitLabel(kind),
      share: null,
      tone: "calm",
      note: "no reading yet",
    };
  return {
    label: limitLabel(kind),
    share: read.utilization,
    tone: usageTone(read.utilization),
    note: `resets ${atWords(read.resets, now, clock)}`,
  };
};

const usageRing = (
  readings: readonly LiveReading[],
  spent: LimitShown | null,
  who: Teller,
  now: number,
  clock: ViewerClock,
): RingShown | null => {
  const limit = spent?.then.kind === "held" ? spent : null;
  const spentAs = limit === null ? null : spentKind(limit);
  const shown = new Set<LimitKind>([
    ...who.windows,
    ...readings.map((reading) => limitOf(reading.window)),
    ...(spentAs === null ? [] : [spentAs]),
  ]);
  if (shown.size === 0) return null;
  const layers = OUTSIDE_IN.filter((kind) => shown.has(kind)).map((kind) =>
    limit !== null && spentAs === kind
      ? spentLayer(limit, now, clock)
      : readLayer(kind, readings, now, clock),
  );
  return {
    kind: "usage",
    title:
      who.account === null ? who.program : `${who.program} · ${who.account}`,
    layers,
  };
};

export const printLineOf = (
  facts: readonly Fact[],
  readings: readonly UsageReading[],
  limit: LimitShown | null,
  who: Teller,
  now: number,
  clock: ViewerClock,
): PrintLine => {
  const context = facts.find((fact) => fact.id === CONTEXT_FACT) ?? null;
  const ring = context === null ? null : contextRing(context);
  const live = readings.filter(
    (reading): reading is LiveReading =>
      reading.resets !== null && Date.parse(reading.resets) > now,
  );
  const usage = usageRing(live, limit, who, now, clock);
  const hidden = (fact: Fact): boolean =>
    fact.id === MODEL_FACT ||
    (ring !== null && fact === context) ||
    (who.windows.length > 0 && fact.id === "cost");
  return {
    facts: facts.filter((fact) => !hidden(fact)).map(printed),
    rings: [
      ...(ring === null ? [] : [ring]),
      ...(usage === null ? [] : [usage]),
    ],
  };
};
