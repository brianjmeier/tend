import {
  ROLE_LISTENERS,
  lockList,
  decodeWith,
} from "../../../../../../packages/protocol/src/index";
import { pressClass } from "../../../kit/primitives";
import type { ReactNode } from "react";

import type {
  ListedSetting,
  Plain,
} from "../../../../../../packages/protocol/src/index";
import { CarryRows } from "../../../settings/carrying";
import {
  BannedModelsSetting,
  FallbackSetting,
  ListRow,
  markOf,
  SecretRow,
  ValueRow,
} from "../../../settings/declared";
import type { MachinePicks } from "../../../settings/machine-picks";
import { ProgramRows } from "../../../settings/programs";
import type { GardenRowAt, RowAt } from "../../../settings/row-at";
import { SafetyRow } from "../../../settings/safety-row";
import { StartRows } from "../../../settings/starting";
import type { DeclaredState } from "../../../settings/use-declared";

export const routesPicks = (listed: ListedSetting): boolean =>
  listed.setting.control.kind === "programs" ||
  listed.setting.control.kind === "fallbacks" ||
  String(listed.setting.id) === "models.banned";

export const standsApart = (listed: ListedSetting): boolean =>
  listed.setting.control.kind === "fallbacks";

const DRAWN_APART: ReadonlySet<ListedSetting["setting"]["control"]["kind"]> =
  new Set(["programs", "fallbacks", "carried", "starts", "secret", "list"]);

export const drawnAsValue = (listed: ListedSetting): boolean =>
  !DRAWN_APART.has(listed.setting.control.kind);

export function PlainRow({
  listed,
  control,
  state,
  at,
}: {
  readonly listed: ListedSetting;
  readonly control: Plain;
  readonly state: DeclaredState;
  readonly at: RowAt;
}): ReactNode {
  switch (control.kind) {
    case "secret":
      return <SecretRow listed={listed} state={state} at={at} />;
    case "list":
      return (
        <ListRow listed={listed} control={control} state={state} at={at} />
      );
    default:
      return (
        <ValueRow
          listed={listed}
          control={control}
          state={state}
          at={at}
          below={null}
        />
      );
  }
}

export function ByKind({
  listed,
  state,
  at,
  picks,
}: {
  readonly listed: ListedSetting;
  readonly state: DeclaredState;
  readonly at: GardenRowAt;
  readonly picks: MachinePicks;
}): ReactNode {
  if (listed.setting.id === ROLE_LISTENERS) {
    const locked = decodeWith(lockList, listed.setting.value);
    if (
      locked.kind === "refused" ||
      !locked.value.length ||
      at.marks !== "home"
    )
      return null;
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <span className="font-semibold">{listed.setting.label}</span>
        {locked.value.map((one, i) => (
          <div
            className="flex flex-wrap items-center justify-between gap-2"
            key={one.id}
          >
            <span className="min-w-0 break-all">
              {one.id} · every {one.every / 1000}s · all gardens
            </span>
            <button
              type="button"
              className={pressClass("quiet")}
              aria-label={"Remove " + one.id + " from all Builders"}
              onClick={() =>
                void state.save(
                  listed.setting,
                  locked.value.filter((_, j) => j !== i),
                )
              }
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    );
  }
  if (String(listed.setting.id) === "models.banned")
    return (
      <BannedModelsSetting
        listed={listed}
        state={state}
        at={at}
        picks={picks}
      />
    );
  const control = listed.setting.control;
  switch (control.kind) {
    case "programs":
      return (
        <ProgramRows
          listed={listed}
          list={control.list}
          state={state}
          rowAt={at}
          picks={picks}
          words={(item) => markOf(item.from, at)}
        />
      );
    case "fallbacks":
      return (
        <FallbackSetting listed={listed} state={state} at={at} picks={picks} />
      );
    case "carried":
      return <CarryRows listed={listed} state={state} at={at} />;
    case "starts":
      return <StartRows listed={listed} state={state} at={at} />;
    case "gate":
      return (
        <SafetyRow
          listed={listed}
          state={state}
          at={at}
          row={(below) => (
            <ValueRow
              listed={listed}
              control={{ kind: "select", options: control.options }}
              state={state}
              at={at}
              below={below}
            />
          )}
        />
      );
    default:
      return (
        <PlainRow listed={listed} control={control} state={state} at={at} />
      );
  }
}
