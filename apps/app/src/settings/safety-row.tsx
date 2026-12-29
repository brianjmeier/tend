import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  isRecord,
  SettingId,
  type ItemField,
  type Json,
  type ListedSetting,
  type Picked,
  type StartsOn,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Choice } from "../../../../packages/view/src/index";
import { Icon } from "../kit/icons";
import { usePairedApp } from "../kit/offered";
import { ReviewerPick } from "../kit/reviewer-pick";
import { READING, type Picks } from "../kit/route-picker";
import type { GardenRowAt } from "./row-at";
import { shown } from "./edits";
import { allPicks, useMachineReads } from "./machine-picks";
import type { DeclaredState } from "./use-declared";

export const SAFETY_RULES = SettingId.spelled("safety-rules.rules");

/** Whether Home runs on another machine than this window's computer, by what that computer lists for itself. */
export const HomeAwayShown = createContext(false);
export const MachineDefaults = createContext<ReactNode>(null);

const UNLESS_ALLOWED = "deny";

/** Whether a rule refuses unless a more exact one allows. While Home runs on another machine, nothing kept on the computer the person sits at lifts such a rule of Home's. */
export const refusesUnless = (rule: Json): boolean =>
  isRecord(rule) && rule.tier === UNLESS_ALLOWED;

/** The fields of a rule, with other words for a rule that refuses unless a more exact one allows. */
export const withRefusalWords = (
  fields: readonly ItemField[],
  wordsOf: (plain: string) => string,
): readonly ItemField[] =>
  fields.map((field) =>
    field.path.join(".") === "tier" && field.control.kind === "select"
      ? {
          ...field,
          control: {
            ...field.control,
            options: field.control.options.map((option) =>
              option.value === UNLESS_ALLOWED
                ? { ...option, words: wordsOf(option.words) }
                : option,
            ),
          },
        }
      : field,
  );

export const addsToWords = (above: string): string =>
  `These rules add to ${above}'s and cannot loosen them.`;

export type StartsRead =
  | { readonly kind: "read"; readonly starts: StartsOn }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "unheard" };

export type ReviewerPlace = {
  readonly served: (garden: TendyId) => Promise<Picks>;
  readonly keep: (picked: Picked) => Promise<string | null>;
  readonly startsOn: (garden: TendyId, machine: string) => Promise<StartsRead>;
};

type MachineLine = {
  readonly machine: string;
  readonly words: string;
  readonly off: boolean;
};

const lineOf = (machine: string, read: StartsRead): MachineLine | null => {
  if (read.kind === "unheard")
    return {
      machine,
      words: `What the reviewer runs on ${machine} is not known: ${machine} cannot be heard.`,
      off: false,
    };
  if (read.kind === "refused")
    return {
      machine,
      words: `${machine} refused to say what the reviewer runs on there: ${read.why}`,
      off: false,
    };
  const starts = read.starts;
  if (starts.kind === "runs")
    return {
      machine,
      words: `On ${machine} the reviewer runs on ${starts.program}.`,
      off: false,
    };
  if (starts.kind === "refused")
    return {
      machine,
      words: `The reviewer cannot start on ${machine}. ${starts.why}`,
      off: false,
    };
  if (starts.kind === "none")
    return {
      machine,
      words: `Safety is off on ${machine} because no account of ${starts.map} runs there, so every call there runs unchecked. Add an account that runs on ${machine} to ${starts.map} under Model defaults.`,
      off: true,
    };
  return null;
};

const UNHEARD: StartsRead = { kind: "unheard" };

const useMachineLines = (
  read: ReviewerPlace["startsOn"],
  garden: TendyId | null,
  machines: readonly Choice<string>[],
  asked: unknown,
): readonly MachineLine[] => {
  const readOn = useCallback(
    (machine: string): Promise<StartsRead> =>
      garden === null ? Promise.resolve(UNHEARD) : read(garden, machine),
    [read, garden],
  );
  const held = useMachineReads(
    readOn,
    garden === null ? [] : machines.map((one) => one.value),
    asked,
  );
  return machines.flatMap((one) => {
    const starts = held.get(one.value);
    const line = starts === undefined ? null : lineOf(one.label, starts);
    return line === null ? [] : [line];
  });
};

export const CHOSEN_ON_THE_COMPUTER = "Choose the reviewer on the computer.";

const noneWords = (name: string, refuses: boolean): string =>
  refuses
    ? `No reviewer is chosen for ${name}, so every call that needs a review is refused.`
    : `Safety is off for ${name} because no reviewer is chosen, so every call runs unchecked.`;

export const gateOf = (state: DeclaredState): ListedSetting | undefined =>
  state.listing.kind === "read"
    ? state.listing.listed.find((one) => one.setting.control.kind === "gate")
    : undefined;

const isReviewing = (state: DeclaredState, at: GardenRowAt): boolean => {
  const gate = gateOf(state);
  return (
    gate !== undefined &&
    shown(gate, state.edits.get(gate.setting.id), at.here).value === "reviewing"
  );
};

const laddersOf = (state: DeclaredState): string =>
  JSON.stringify(
    state.listing.kind === "read"
      ? (state.listing.listed.find(
          (one) => one.setting.control.kind === "fallbacks",
        )?.setting.value ?? null)
      : null,
  );

export type ReviewerChosen = {
  readonly reviewing: boolean;
  readonly none: boolean;
  /** Whether a garden above runs on a linked machine, so none goes without a reviewer. */
  readonly refuses: boolean;
  readonly after: string;
  readonly keep: (picked: Picked) => Promise<string | null>;
};

export const useReviewerChosen = (
  state: DeclaredState,
  at: GardenRowAt,
): ReviewerChosen => {
  const garden = at.here.at;
  const reviewing = isReviewing(state, at);
  const ladders = laddersOf(state);
  const [asked, setAsked] = useState(0);
  const [served, setServed] = useState<Picks>(READING);
  const read = at.garden.reviewer.served;
  const kept = at.garden.reviewer.keep;
  useEffect(() => {
    if (!reviewing) {
      setServed(READING);
      return;
    }
    let live = true;
    void read(garden).then((read) => {
      if (live) setServed(read);
    });
    return () => {
      live = false;
    };
  }, [garden, reviewing, read, ladders, asked]);
  return {
    reviewing,
    none:
      reviewing &&
      served.kind === "read" &&
      served.pickable.ladders.length === 0,
    refuses: (gateOf(state)?.passes ?? null) !== null,
    after: `${ladders} ${asked}`,
    keep: async (picked) => {
      const why = await kept(picked);
      setAsked((was) => was + 1);
      return why;
    },
  };
};

export const SafetyOffShown = createContext<ReviewerChosen | null>(null);

export function SafetyOff({
  at,
  chosen,
  as,
}: {
  readonly at: GardenRowAt;
  readonly chosen: ReviewerChosen;
  readonly as: "banner" | "line";
}) {
  const [refused, setRefused] = useState<string | null>(null);
  const picks = allPicks(
    useMachineReads(
      at.garden.readPicks,
      at.facts.machines.map((one) => one.value),
      chosen.after,
    ),
  );
  const pick = async (picked: Picked): Promise<void> => {
    setRefused(null);
    setRefused(await chosen.keep(picked));
  };
  const picker = usePairedApp() ? (
    <p className="m-0 text-meta">{CHOSEN_ON_THE_COMPUTER}</p>
  ) : (
    <ReviewerPick
      picks={picks}
      host={at.calls.picker}
      chosen={null}
      onChoose={(picked) => void pick(picked)}
    />
  );
  const why =
    refused === null ? null : (
      <p role="alert" className="m-0 basis-full break-words text-meta text-red">
        {refused}
      </p>
    );
  return as === "banner" ? (
    <div
      data-reviewer-missing=""
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-card bg-amber-wash px-3.5 py-3"
    >
      <span className="flex-none text-amber">
        <Icon name="shield" size={16} />
      </span>
      <p className="m-0 min-w-[12rem] flex-1 text-amber">
        {noneWords(at.name, chosen.refuses)}
      </p>
      {picker}
      {why}
    </div>
  ) : (
    <div data-reviewer-missing="" className="flex flex-col gap-2 pb-2">
      <p className="m-0 text-meta text-amber">
        {noneWords(at.name, chosen.refuses)}
      </p>
      {picker}
      {why}
    </div>
  );
}

function MachineLines({
  at,
  chosen,
}: {
  readonly at: GardenRowAt;
  readonly chosen: ReviewerChosen;
}) {
  const lines = useMachineLines(
    at.garden.reviewer.startsOn,
    chosen.reviewing ? at.here.at : null,
    at.facts.machines,
    chosen.after,
  );
  if (!chosen.reviewing || lines.length === 0) return null;
  return (
    <div data-reviewer-machines="" className="flex flex-col gap-1 pb-2">
      {lines.map((line) => (
        <p
          key={line.machine}
          data-reviewer-on={line.machine}
          className={
            line.off ? "m-0 text-meta text-amber" : "m-0 text-meta text-muted"
          }
        >
          {line.words}
        </p>
      ))}
    </div>
  );
}

type Row = (below: ReactNode) => ReactNode;

function LedSafetyRow({
  chosen,
  at,
  row,
}: {
  readonly chosen: ReviewerChosen;
  readonly at: GardenRowAt;
  readonly row: Row;
}) {
  return row(chosen.none ? null : <MachineLines at={at} chosen={chosen} />);
}

function ReadingSafetyRow({
  state,
  at,
  row,
}: {
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
  readonly row: Row;
}) {
  const chosen = useReviewerChosen(state, at);
  return row(
    chosen.none ? (
      <SafetyOff at={at} chosen={chosen} as="line" />
    ) : (
      <MachineLines at={at} chosen={chosen} />
    ),
  );
}

export function SafetyRow({
  state,
  at,
  row,
}: {
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
  readonly row: Row;
}) {
  const defaults = useContext(MachineDefaults);
  const led = useContext(SafetyOffShown);
  if (defaults !== null && at.marks === "home")
    return (
      <>
        {defaults}
        {led?.reviewing && !led.none ? (
          <MachineLines at={at} chosen={led} />
        ) : null}
      </>
    );
  return led === null ? (
    <ReadingSafetyRow state={state} at={at} row={row} />
  ) : (
    <LedSafetyRow chosen={led} at={at} row={row} />
  );
}
