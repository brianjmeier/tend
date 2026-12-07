import { useState, type ReactNode } from "react"

import { plainOf, type Json, type ListedSetting, type Plain } from "../../../../../../packages/protocol/src/index"
import { Confirm } from "../../../kit/confirm"
import type { Notice } from "../../../kit/refusal"
import { CarryRows } from "../../../settings/carrying"
import { FallbackSetting, ListRow, markOf, SecretRow, ValueRow } from "../../../settings/declared"
import type { MachinePicks } from "../../../settings/machine-picks"
import { ProgramRows } from "../../../settings/programs"
import type { GardenRowAt, RowAt } from "../../../settings/row-at"
import { SafetyRow } from "../../../settings/safety-row"
import { StartRows } from "../../../settings/starting"
import type { DeclaredState } from "../../../settings/use-declared"
import { useSettingsPort } from "../../settings-port"

export const routesPicks = (listed: ListedSetting): boolean => listed.setting.control.kind === "programs" || listed.setting.control.kind === "fallbacks"

export function PlainRow({ listed, control, state, at }: { readonly listed: ListedSetting; readonly control: Plain; readonly state: DeclaredState; readonly at: RowAt }): ReactNode {
  switch (control.kind) {
    case "secret":
      return <SecretRow listed={listed} state={state} at={at} />
    case "list":
      return <ListRow listed={listed} control={control} state={state} at={at} />
    default:
      return <ValueRow listed={listed} control={control} state={state} at={at} below={null} />
  }
}

type Asking = { readonly value: Json; readonly send: () => Promise<Notice | null>; readonly settle: (told: Notice | null) => void }

const valueWords = (listed: ListedSetting, value: Json): string | null => {
  const control = plainOf(listed.setting.control)
  if (control.kind === "select") return control.options.find((one) => one.value === value)?.words ?? null
  if (control.kind === "toggle") return value === true ? "On" : "Off"
  return null
}

const askedWords = (listed: ListedSetting, garden: string, value: Json): string => {
  const words = valueWords(listed, value)
  return words === null ? `Change ${listed.setting.label} in ${garden}?` : `Change ${listed.setting.label} in ${garden} to ${words}?`
}

const sentence = (why: string): string => `${why.charAt(0).toUpperCase()}${why.slice(1)}.`

const useAskedFirst = (listed: ListedSetting, state: DeclaredState, garden: string): { readonly state: DeclaredState; readonly asking: ReactNode } => {
  const port = useSettingsPort()
  const [asking, setAsking] = useState<Asking | null>(null)
  const why = listed.critical
  if (why === null || port.kind === "none" || port.drawnOn === "page") return { state, asking: null }
  const askedFor = (value: Json, send: () => Promise<Notice | null>): Promise<Notice | null> => new Promise((settle) => setAsking({ value, send, settle }))
  const answered = (asked: Asking, go: boolean): void => {
    setAsking(null)
    if (go) void asked.send().then(asked.settle)
    else asked.settle(null)
  }
  return {
    state: {
      ...state,
      write: (setting, edit) => askedFor(edit.kind === "value" ? edit.value : listed.aboveValue, () => state.write(setting, edit)),
      save: (setting, value) => askedFor(value, () => state.save(setting, value)),
    },
    asking:
      asking === null ? null : (
        <Confirm title={askedWords(listed, garden, asking.value)} verb="Change" icon="check" press="primary" onConfirm={() => answered(asking, true)} onCancel={() => answered(asking, false)}>
          {sentence(why)}
        </Confirm>
      ),
  }
}

export function ByKind({ listed, state, at, picks }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly at: GardenRowAt; readonly picks: MachinePicks }): ReactNode {
  const asked = useAskedFirst(listed, state, at.name)
  return (
    <>
      <Control listed={listed} state={asked.state} at={at} picks={picks} />
      {asked.asking}
    </>
  )
}

function Control({ listed, state, at, picks }: { readonly listed: ListedSetting; readonly state: DeclaredState; readonly at: GardenRowAt; readonly picks: MachinePicks }): ReactNode {
  const control = listed.setting.control
  switch (control.kind) {
    case "programs":
      return <ProgramRows listed={listed} list={control.list} state={state} rowAt={at} picks={picks} words={(item) => markOf(item.from, at)} />
    case "fallbacks":
      return <FallbackSetting listed={listed} state={state} at={at} picks={picks} />
    case "carried":
      return <CarryRows listed={listed} state={state} at={at} />
    case "starts":
      return <StartRows listed={listed} state={state} at={at} />
    case "gate":
      return <SafetyRow listed={listed} state={state} at={at} row={(below) => <ValueRow listed={listed} control={{ kind: "select", options: control.options }} state={state} at={at} below={below} />} />
    default:
      return <PlainRow listed={listed} control={control} state={state} at={at} />
  }
}
