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
import type { VineLayer, VineShown, VineTone } from "../kit/usage-vine";
import { atWords, type ViewerClock } from "../transcript/turn-time";

export type PrintedFact = {
  readonly words: string;
  readonly whenNarrow: "stays" | "hides";
};

export type PrintLine = {
  readonly facts: readonly PrintedFact[];
  readonly vines: readonly VineShown[];
};

export const NO_PRINT_LINE: PrintLine = { facts: [], vines: [] };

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

const SHORT: Readonly<Record<LimitKind, string>> = {
  weekly: "Week",
  "five-hour": "5h",
  budget: "Budget",
  usage: "Limit",
};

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

const usageTone = (share: number): VineTone =>
  share >= USAGE_NEAR ? "near" : "calm";

const contextVine = (fact: Fact): VineShown | null => {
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
  const layer: VineLayer = {
    label: "Context",
    short: "Context",
    share,
    value: `${Math.round(gauge.percent)}%`,
    tone: near ? "near" : "calm",
    note,
  };
  return { kind: "context", title: null, lead: layer, layers: [layer] };
};

const spentKind = (limit: LimitShown): LimitKind =>
  limitOf(limitKindWords(limit.limit, limit.reason));

const spentLayer = (
  limit: LimitShown,
  now: number,
  clock: ViewerClock,
): VineLayer => ({
  label: limitLabel(spentKind(limit)),
  short: SHORT[spentKind(limit)],
  share: 0,
  value: "used up",
  tone: "out",
  note:
    limit.frees === null ? null : `back ${atWords(limit.frees, now, clock)}`,
});

type LiveReading = UsageReading & { readonly resets: At };

const leftOf = (utilization: number): number =>
  Math.max(0, Math.round((1 - utilization) * 100)) / 100;

const leastLeft = (layers: readonly VineLayer[]): VineLayer =>
  layers.reduce((least, layer) =>
    layer.share !== null && (least.share === null || layer.share < least.share)
      ? layer
      : least,
  );

const readLayer = (
  kind: LimitKind,
  readings: readonly LiveReading[],
  now: number,
  clock: ViewerClock,
): VineLayer => {
  const read =
    readings
      .filter((reading) => limitOf(reading.window) === kind)
      .sort((one, other) => other.utilization - one.utilization)[0] ?? null;
  if (read === null)
    return {
      label: limitLabel(kind),
      short: SHORT[kind],
      share: null,
      value: null,
      tone: "calm",
      note: "no reading yet",
    };
  const left = leftOf(read.utilization);
  return {
    label: limitLabel(kind),
    short: SHORT[kind],
    share: left,
    value: `${Math.round(left * 100)}% left`,
    tone: usageTone(read.utilization),
    note: `resets ${atWords(read.resets, now, clock)}`,
  };
};

const usageVine = (
  readings: readonly LiveReading[],
  spent: LimitShown | null,
  who: Teller,
  now: number,
  clock: ViewerClock,
): VineShown | null => {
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
    lead: layers.find((layer) => layer.tone === "out") ?? leastLeft(layers),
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
  const vine = context === null ? null : contextVine(context);
  const live = readings.filter(
    (reading): reading is LiveReading =>
      reading.resets !== null && Date.parse(reading.resets) > now,
  );
  const usage = usageVine(live, limit, who, now, clock);
  const hidden = (fact: Fact): boolean =>
    fact.id === MODEL_FACT ||
    (vine !== null && fact === context) ||
    (who.windows.length > 0 && fact.id === "cost");
  return {
    facts: facts.filter((fact) => !hidden(fact)).map(printed),
    vines: [
      ...(vine === null ? [] : [vine]),
      ...(usage === null ? [] : [usage]),
    ],
  };
};
