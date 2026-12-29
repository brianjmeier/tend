import {
  GATE_SAFETY,
  GATE_WORDS,
  heardAbove,
  letsThrough,
  listOf,
  plainOf,
  sameJson,
  type Json,
  type ListedCritical,
  type ListedSetting,
  type ProposedHere,
  type ProposedRow,
  type Setting,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { machineWords } from "../../../../packages/view/src/machines";
import {
  reviewerGoneWords,
  reviewerServed,
} from "../../../../packages/view/src/safety-setup";
import {
  criticalWords,
  inlineWords,
} from "../../../../packages/view/src/setting-words";
import { shownItems, takesUnheard, type Edit } from "./edits";

export type AskedChange = {
  readonly title: string;
  readonly why: string | null;
};

// A change asked about on every screen, the computer's Settings page too. Where `types` holds words, Change works only once the person has typed them.
export type SureChange = {
  readonly title: string;
  readonly why: string;
  readonly types: string | null;
};

export const isSure = (
  change: AskedChange | SureChange,
): change is SureChange => "types" in change;

// A change handed over as it stands is always asked about; one still to be read is asked about only where a critical press asks first.
export type AsksFirst = (
  change: SureChange | (() => Promise<AskedChange | SureChange>),
) => Promise<boolean>;

export const reaching =
  (asks: AsksFirst, why: string): AsksFirst =>
  (change) =>
    typeof change === "function"
      ? asks(async () => {
          const read = await change();
          return { ...read, why: read.why ?? why };
        })
      : asks(change);

// Where a setting is written: `where` says it as "in Moss" does, `around` names the garden and then each it grows in, and `listed` is what could be read there.
export type WrittenIn = {
  readonly where: string;
  readonly around: readonly TendyId[];
  readonly listed: readonly ListedSetting[];
};

export const NOWHERE_READ: WrittenIn = {
  where: "in its garden",
  around: [],
  listed: [],
};

export const UNREAD_SETTING =
  "what it does could not be read here, so check it before you save";

const toWords = (listed: ListedSetting, value: Json): string | null => {
  const control = plainOf(listed.setting.control);
  if (control.kind === "select")
    return control.options.find((one) => one.value === value)?.words ?? null;
  if (control.kind === "toggle") return value === true ? "On" : "Off";
  return typeof value === "string" && value !== "" ? value : null;
};

export const ABOVE_UNREAD =
  "what the garden above holds, which could not be read here";

const changeTitle = (
  label: string,
  where: string,
  to: string | null,
): string =>
  to === null
    ? `Change ${label} ${where}?`
    : `Change ${label} ${where} to ${to}?`;

export const whyOf = (critical: ListedCritical | null): string | null =>
  critical === null ? null : criticalWords(critical);

// Whether a change has the gate let every call through: it does, or it takes the gate of a garden above that could not be read, which may.
type Opens = "does" | "may";

const opensOf = (id: string, own: Json, above: Json): Opens | null => {
  if (!letsThrough(id, own, above)) return null;
  return own === null && above === null ? "may" : "does";
};

const letThroughWhy = (where: string, opens: Opens): string => {
  const stops = `Safety stops checking calls ${where}. Every command, file change and other call a Tendy makes there runs at once, and neither your rules nor the reviewer can refuse it. A garden inside it that takes this setting from it stops being checked too`;
  return opens === "does"
    ? stops
    : `What the garden above holds could not be read here, and it may let every call through. If it does, ${stops}`;
};

const letThrough = (where: string, opens: Opens): SureChange => ({
  title: `Let every call through ${where}?`,
  why: letThroughWhy(where, opens),
  types: GATE_WORDS,
});

const editOf = (own: Json): Edit =>
  own === null ? { kind: "default" } : { kind: "value", value: own };

// What writing `own` saves, said in words, or null where the page has none for it. A null `own` takes what the garden above holds.
const savedWords = (listed: ListedSetting, own: Json): string | null => {
  if (takesUnheard(listed, editOf(own))) return ABOVE_UNREAD;
  const to = own ?? heardAbove(listed);
  return to === null ? null : toWords(listed, to);
};

// Whether a change of Fallbacks takes the last account the reviewer could run on from a garden whose calls are reviewed.
const losesReviewer = (
  at: WrittenIn,
  listed: ListedSetting,
  own: Json,
): boolean => {
  const [garden] = at.around;
  if (listed.setting.control.kind !== "fallbacks" || garden === undefined)
    return false;
  const gate = at.listed.find((one) => one.setting.id === GATE_SAFETY);
  if (gate !== undefined && gate.setting.value !== "reviewing") return false;
  const left = shownItems(listed, editOf(own), { kind: "chosen", at: garden });
  return (
    reviewerServed(listed.setting.value, at.around) &&
    !reviewerServed(
      left.map((item) => item.value),
      at.around,
    )
  );
};

type Judged = {
  readonly why: string | null;
  readonly opens: Opens | null;
  readonly endsReview: boolean;
};

// What writing `own` does to a setting read here, null taking what the garden above holds. A gate left reviewing asks for nothing.
const judged = (at: WrittenIn, listed: ListedSetting, own: Json): Judged => {
  const opens = opensOf(listed.setting.id, own, heardAbove(listed));
  const why = whyOf(listed.critical);
  if (listed.setting.id === GATE_SAFETY)
    return { why: opens === null ? null : why, opens, endsReview: false };
  const endsReview = losesReviewer(at, listed, own);
  const gone = endsReview ? reviewerGoneWords(at.where) : null;
  const all = [why, gone].filter((one) => one !== null);
  return {
    why: all.length === 0 ? null : all.join(". "),
    opens: null,
    endsReview,
  };
};

export const askedChangeOf = (
  listed: ListedSetting,
  name: string,
  value: Json,
): AskedChange => ({
  title: changeTitle(
    listed.setting.label,
    `in ${name}`,
    toWords(listed, value),
  ),
  why: whyOf(listed.critical),
});

export const askedIn = (
  at: WrittenIn,
  setting: Setting,
  edit: Edit,
): AskedChange | SureChange => {
  const listed = at.listed.find((one) => one.setting.id === setting.id) ?? null;
  const own = edit.kind === "value" ? edit.value : null;
  if (listed === null) {
    const opens = opensOf(setting.id, own, null);
    return opens === null
      ? {
          title: changeTitle(setting.label, at.where, null),
          why: UNREAD_SETTING,
        }
      : letThrough(at.where, opens);
  }
  const { why, opens, endsReview } = judged(at, listed, own);
  if (opens !== null && at.around.length === 0)
    return {
      title: `Let every call through by default ${at.where}?`,
      why: `Commands, file changes and other calls run without Safety checks for gardens using this default ${at.where}, including Home when it runs there. Other machines and garden overrides do not change`,
      types: GATE_WORDS,
    };
  if (opens !== null) return letThrough(at.where, opens);
  const title = changeTitle(setting.label, at.where, savedWords(listed, own));
  return why !== null && endsReview
    ? { title, why, types: null }
    : { title, why };
};

// One setting a Save writes. `why` is null only where it is known not to ask, and `opens` marks a gate that would, or may, let every call through.
export type Saved = {
  readonly label: string;
  readonly where: string;
  readonly to: string | null;
  readonly why: string | null;
  readonly opens: Opens | null;
};

type SettingRow = Extract<ProposedRow, { readonly kind: "setting" }>;

const plainWords = (value: Json): string =>
  typeof value === "string" ? value : JSON.stringify(value);

const unlistedWords = (
  row: SettingRow,
  value: Json,
  said: string | null,
): string | null => {
  if (value === null && said === null) return ABOVE_UNREAD;
  if ((row.says?.effect ?? null) !== null) return null;
  return said ?? plainWords(value);
};

const savedUnlisted = (
  at: WrittenIn,
  row: SettingRow,
  value: Json,
  said: string | null,
): Saved => {
  const known = row.says !== null && row.says.critical === null;
  const above = known ? "reviewing" : (row.says?.to ?? null);
  const opens = opensOf(row.id, value, above);
  const why = row.says === null ? UNREAD_SETTING : whyOf(row.says.critical);
  return {
    label: row.says?.label ?? row.id,
    where: at.where,
    to: unlistedWords(row, value, said),
    why: row.id === GATE_SAFETY && opens === null ? null : why,
    opens,
  };
};

// One row of a proposal with the value it would save, read from the settings here where they list it and from what its daemon says of it where they do not.
export const savedRow = (
  at: WrittenIn,
  row: SettingRow,
  value: Json,
): Saved => {
  const listed = at.listed.find((one) => one.setting.id === row.id) ?? null;
  const proposed = sameJson(value, row.value) ? (row.says?.to ?? null) : null;
  if (listed === null) return savedUnlisted(at, row, value, proposed);
  const { why, opens } = judged(at, listed, value);
  // The card says what changes in a list, which its whole value on the cover would only bury.
  const to =
    listOf(listed.setting.control) !== null
      ? null
      : (value ?? heardAbove(listed));
  const said = whyOf(row.says?.critical ?? null);
  // What a change of the gate or of Fallbacks does is worked out here, for the value as edited. Of any other row its daemon knows more: what the rest of the proposal does to a review.
  const countsHere =
    row.id === GATE_SAFETY || listed.setting.control.kind === "fallbacks";
  return {
    label: listed.setting.label,
    where: at.where,
    to:
      savedWords(listed, value) ??
      (to === null ? null : (proposed ?? JSON.stringify(to))),
    why:
      row.id === GATE_SAFETY && opens === null
        ? null
        : countsHere
          ? (why ?? said)
          : (said ?? why),
    opens,
  };
};

export const savedHere = (row: ProposedHere, machine: string): Saved => ({
  label: row.label,
  where: `on ${machineWords(machine)}`,
  to: row.to,
  why: whyOf(row.critical),
  opens: null,
});

const savedTo = ({ label, to }: Saved): string =>
  to === null ? label : `${label} to ${inlineWords(to)}`;

const sharedWhere = (saved: readonly Saved[]): string => {
  const places = [...new Set(saved.map((one) => one.where))];
  return places.length === 1 ? ` ${places[0]}` : "";
};

const savedLine = (one: Saved): string =>
  one.opens === null
    ? `${savedTo(one)}: ${one.why}`
    : letThroughWhy(one.where, one.opens);

export const savedChangeOf = (
  saved: readonly Saved[],
): AskedChange | SureChange => {
  const critical = saved.filter(
    (one) => one.opens !== null || one.why !== null,
  );
  const [only] = critical;
  if (only === undefined) return { title: "Save?", why: null };
  if (critical.length === 1)
    return only.opens === null
      ? {
          title: changeTitle(
            only.label,
            only.where,
            only.to === null ? null : inlineWords(only.to),
          ),
          why: only.why,
        }
      : letThrough(only.where, only.opens);
  const title = `Change ${critical.length} settings${sharedWhere(critical)}?`;
  const why = critical.map(savedLine).join("\n");
  return critical.some((one) => one.opens !== null)
    ? { title, why, types: GATE_WORDS }
    : { title, why };
};
