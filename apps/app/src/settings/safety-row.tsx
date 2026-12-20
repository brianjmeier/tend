import { useCallback, useEffect, useState, type ReactNode } from "react";

import {
  SettingId,
  type ListedSetting,
  type Picked,
  type StartsOn,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import type { Choice } from "../../../../packages/view/src/index";
import { ReviewerPick } from "../kit/reviewer-pick";
import { READING, type Picks } from "../kit/route-picker";
import type { GardenRowAt } from "./row-at";
import { shown } from "./edits";
import { allPicks, useMachineReads } from "./machine-picks";
import type { DeclaredState } from "./use-declared";

export const SAFETY_RULES = SettingId.spelled("safety-rules.rules");

export const addsToWords = (above: string): string =>
  `These rules add to ${above}'s and cannot loosen them.`;

export type StartsRead =
  | { readonly kind: "read"; readonly starts: StartsOn }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "unheard" };

export type ReviewerPlace = {
  readonly served: (garden: TendyId) => Promise<Picks>;
  readonly keep: (picked: Picked) => Promise<void>;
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
      words: `Safety is off on ${machine} because no account of ${starts.map} runs there, so every call there runs unchecked. Add an account that runs on ${machine} to ${starts.map} under Fallbacks.`,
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

const offWords = (name: string): string =>
  `Safety is off for ${name} because no reviewer is chosen, so every call runs unchecked.`;

export function SafetyRow({
  listed,
  state,
  at,
  row,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
  readonly row: (below: ReactNode) => ReactNode;
}) {
  const garden = at.here.at;
  const reviewing =
    shown(listed, state.edits.get(listed.setting.id), at.here).value ===
    "reviewing";
  const [served, setServed] = useState<Picks>(READING);
  const [asked, setAsked] = useState(0);
  const read = at.garden.reviewer.served;
  useEffect(() => {
    if (!reviewing) return;
    let live = true;
    void read(garden).then((read) => {
      if (live) setServed(read);
    });
    return () => {
      live = false;
    };
  }, [garden, reviewing, read, asked]);
  const none =
    reviewing && served.kind === "read" && served.pickable.ladders.length === 0;
  const picks = allPicks(
    useMachineReads(
      at.garden.readPicks,
      none ? at.facts.machines.map((one) => one.value) : [],
      asked,
    ),
  );
  const lines = useMachineLines(
    at.garden.reviewer.startsOn,
    reviewing ? garden : null,
    at.facts.machines,
    asked,
  );
  const keep = async (picked: Picked): Promise<void> => {
    await at.garden.reviewer.keep(picked);
    setAsked((was) => was + 1);
  };
  const perMachine =
    reviewing && lines.length > 0 ? (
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
    ) : null;
  return row(
    none ? (
      <div data-reviewer-missing="" className="flex flex-col gap-2 pb-2">
        <p className="m-0 text-meta text-amber">{offWords(at.name)}</p>
        <ReviewerPick
          picks={picks}
          host={at.calls.picker}
          chosen={null}
          onChoose={(picked) => void keep(picked)}
        />
      </div>
    ) : (
      perMachine
    ),
  );
}
