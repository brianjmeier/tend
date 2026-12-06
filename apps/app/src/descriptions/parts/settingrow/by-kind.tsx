import type { ReactNode } from "react"

import type { ListedSetting } from "../../../../../../packages/protocol/src/index"
import { CarryRows } from "../../../settings/carrying"
import { FallbackSetting, ListRow, markOf, SecretRow, ValueRow } from "../../../settings/declared"
import type { MachinePicks } from "../../../settings/machine-picks"
import { ProgramRows } from "../../../settings/programs"
import { gardenOf, type RowAt } from "../../../settings/row-at"
import { SafetyRow } from "../../../settings/safety-row"
import { StartRows } from "../../../settings/starting"
import type { DeclaredState } from "../../../settings/use-declared"

export const routesPicks = (listed: ListedSetting): boolean => listed.setting.control.kind === "programs" || listed.setting.control.kind === "fallbacks"

export function ByKind({ listed, state, at, picks }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly at: RowAt; readonly picks: MachinePicks }): ReactNode {
  const control = listed.setting.control
  const garden = gardenOf(at)
  switch (control.kind) {
    case "secret":
      return <SecretRow listed={listed} state={state} at={at} />
    case "list":
      return <ListRow listed={listed} control={control} state={state} at={at} />
    case "programs":
      return <ProgramRows listed={listed} list={control.list} state={state} rowAt={at} picks={picks} words={(item) => markOf(item.from, at)} />
    case "fallbacks":
      return <FallbackSetting listed={listed} state={state} at={at} picks={picks} />
    case "carried":
      return garden === null ? <ListRow listed={listed} control={control.list} state={state} at={at} /> : <CarryRows listed={listed} state={state} at={at} garden={garden} />
    case "starts":
      return garden === null ? <ListRow listed={listed} control={control.list} state={state} at={at} /> : <StartRows listed={listed} state={state} at={at} garden={garden} />
    case "gate":
      return <SafetyRow listed={listed} state={state} at={at} row={(below) => <ValueRow listed={listed} control={{ kind: "select", options: control.options }} state={state} at={at} below={below} />} />
    default:
      return <ValueRow listed={listed} control={control} state={state} at={at} below={null} />
  }
}
