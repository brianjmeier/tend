import { useState } from "react";

import {
  SNOOZE_PRESETS,
  untilOf,
  whenWords,
  type At,
  type SnoozePreset,
  type SnoozeUntil,
  type TendyId,
} from "../../../../../packages/protocol/src/index";
import type {
  Acts,
  TendyRowHead,
} from "../../../../../packages/view/src/index";
import { stampOf } from "../../../../../packages/world/src/index";
import { Confirm } from "../../kit/confirm";
import { cx, Icon } from "../../kit/icons";
import type { MenuItem } from "../../kit/menu";
import { LABELLED_PRESS } from "../../kit/primitives";
import { MomentField } from "../../kit/time-field";
import { useLive } from "../live";
import { useWindowPorts } from "../window";

export const PRESET_WORDS: Readonly<Record<SnoozePreset, string>> = {
  laterToday: "Later today",
  tomorrowMorning: "Tomorrow morning",
  nextMonday: "Next Monday",
  inAWeek: "In a week",
};

export type SnoozeClock = { readonly now: number; readonly zone: string };

const nowOf = (clock: SnoozeClock): At => stampOf(clock.now) as At;

export const wakeWhen = (until: At, clock: SnoozeClock): string =>
  whenWords(until, nowOf(clock), clock.zone);

export const presetWhen = (preset: SnoozePreset, clock: SnoozeClock): string =>
  wakeWhen(untilOf(preset, nowOf(clock), clock.zone), clock);

export const useSnoozeClock = (): SnoozeClock => ({
  now: useLive().now,
  zone: useWindowPorts().viewer.timeZone,
});

function PresetWhen({ preset }: { readonly preset: SnoozePreset }) {
  return (
    <span className="flex-none font-mono text-fact text-faint">
      {presetWhen(preset, useSnoozeClock())}
    </span>
  );
}

const snoozed = (tendy: TendyId, until: SnoozeUntil) =>
  ({ kind: "snooze", tendy, until }) as const;

const untilItems = (
  row: TendyRowHead,
  act: Acts,
  pick: () => void,
): readonly MenuItem[] => [
  ...SNOOZE_PRESETS.map((preset): MenuItem => ({
    kind: "counted",
    label: PRESET_WORDS[preset],
    icon: "clock",
    count: <PresetWhen preset={preset} />,
    onSelect: () => void act(snoozed(row.id, { kind: "preset", preset })),
  })),
  { kind: "glyph", label: "Pick a date…", icon: "pencil", onSelect: pick },
];

export const snoozeItems = (
  row: TendyRowHead,
  act: Acts,
  pick: () => void,
): readonly MenuItem[] => {
  if (row.snooze.kind === "backyard" || row.snooze.kind === "never") return [];
  if (row.snooze.kind === "snoozable")
    return [
      {
        kind: "more",
        label: "Snooze",
        icon: "moon",
        items: untilItems(row, act, pick),
      },
    ];
  return [
    {
      kind: "glyph",
      label: "Wake now",
      icon: "sun",
      onSelect: () => void act(snoozed(row.id, { kind: "awake" })),
    },
    {
      kind: "more",
      label: "Snooze until",
      icon: "moon",
      items: untilItems(row, act, pick),
    },
  ];
};

export function SnoozeDialog({
  tendy,
  name,
  act,
  onClose,
}: {
  readonly tendy: TendyId;
  readonly name: string;
  readonly act: Acts;
  readonly onClose: () => void;
}) {
  const [picked, setPicked] = useState<number | null>(null);
  const clock = useSnoozeClock();
  const onSnooze = (until: SnoozeUntil) => {
    onClose();
    void act(snoozed(tendy, until));
  };
  return (
    <Confirm
      title={`Snooze ${name} until…`}
      verb="Snooze"
      icon="moon"
      press="primary"
      onConfirm={
        picked === null
          ? null
          : () => onSnooze({ kind: "at", at: stampOf(picked) as At })
      }
      onCancel={onClose}
    >
      <span className="mt-2 flex flex-col gap-1">
        {SNOOZE_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className={cx(LABELLED_PRESS, "w-full justify-between")}
            onClick={() => onSnooze({ kind: "preset", preset })}
          >
            <span className="flex items-center gap-[6px] text-ink">
              <Icon name="clock" size={14} />
              {PRESET_WORDS[preset]}
            </span>
            <span className="font-mono text-fact text-faint">
              {presetWhen(preset, clock)}
            </span>
          </button>
        ))}
      </span>
      <label className="mt-3 flex flex-col gap-1 text-meta">
        Pick a date
        <MomentField
          label="Pick a date"
          value={picked}
          timeZone={clock.zone}
          onSet={setPicked}
        />
      </label>
    </Confirm>
  );
}
