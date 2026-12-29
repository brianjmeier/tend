import {
  ROLE_LISTENERS,
  MODEL_DEFAULTS,
  MODEL_MATCHES,
  lockList,
  decodeWith,
  unseenEscaped,
} from "../../../../../../packages/protocol/src/index";
import { pressClass } from "../../../kit/primitives";
import { useRemoves } from "../../../kit/removes";
import type { ReactNode } from "react";

import type {
  Json,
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
import { rowsSayAll } from "../../../settings/list-items";
import type { MachinePicks } from "../../../settings/machine-picks";
import { ProgramRows } from "../../../settings/programs";
import type { GardenRowAt, RowAt } from "../../../settings/row-at";
import { shown } from "../../../settings/edits";
import { Note } from "../../../settings/note";
import { SafetyRow } from "../../../settings/safety-row";
import { StartRows } from "../../../settings/starting";
import type { DeclaredState } from "../../../settings/use-declared";
import { ProviderSetting } from "./providers";

const providerSetting = (one: ListedSetting) =>
  one.setting.id === MODEL_DEFAULTS || one.setting.id === MODEL_MATCHES;

const holdsBans = (listed: ListedSetting): boolean =>
  String(listed.setting.id) === "models.banned";

export const routesPicks = (listed: ListedSetting): boolean =>
  providerSetting(listed) ||
  listed.setting.control.kind === "programs" ||
  listed.setting.control.kind === "fallbacks" ||
  holdsBans(listed);

export const standsApart = (listed: ListedSetting): boolean =>
  listed.setting.control.kind === "fallbacks" || providerSetting(listed);

const DRAWN_APART: ReadonlySet<ListedSetting["setting"]["control"]["kind"]> =
  new Set(["programs", "fallbacks", "carried", "starts", "secret", "list"]);

export const drawnAsValue = (listed: ListedSetting): boolean =>
  !DRAWN_APART.has(listed.setting.control.kind);

const SAYS_ALL: ReadonlySet<ListedSetting["setting"]["control"]["kind"]> =
  new Set(["select", "gate", "toggle", "count", "json", "fallbacks"]);

// How much of a value its field is sure to show at once, on a phone too.
const FIELD_SHOWS = 32;

const readsAsIs = (text: string): boolean => unseenEscaped(text) === text;

// Whether the row of a held setting shows all of the value held, so that nothing under it has to.
export const rowSaysAll = (listed: ListedSetting, value: Json): boolean => {
  const { control, value: now } = listed.setting;
  if (SAYS_ALL.has(control.kind) || holdsBans(listed)) return true;
  if (control.kind === "list")
    return (
      Array.isArray(now) &&
      rowsSayAll(control, value) &&
      readsAsIs(JSON.stringify(value))
    );
  return (
    typeof value === "string" && value.length <= FIELD_SHOWS && readsAsIs(value)
  );
};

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
  const removing = useRemoves();
  if (providerSetting(listed))
    return (
      <ProviderSetting listed={listed} state={state} at={at} picks={picks} />
    );
  if (listed.setting.id === ROLE_LISTENERS && at.drawn.kind === "live") {
    const locked = decodeWith(
      lockList,
      shown(listed, state.edits.get(listed.setting.id), at.here).value,
    );
    if (
      locked.kind === "refused" ||
      !locked.value.length ||
      at.marks !== "home"
    )
      return null;
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <span className="font-semibold">{listed.setting.label}</span>
        <Note notice={state.notes.get(listed.setting.id) ?? null} />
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
              onClick={removing(
                () =>
                  void state.write(listed.setting, {
                    kind: "value",
                    value: locked.value.filter((_, j) => j !== i),
                  }),
              )}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
    );
  }
  if (holdsBans(listed))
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
