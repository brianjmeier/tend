import { useState, type ComponentProps, type ReactNode } from "react"

import type { Call } from "../../../packages/client/src/index"
import { DIALING_MACHINE, placeWordsOf, type RoleId, type TendyId } from "../../../packages/protocol/src/index"
import type { Choice } from "../../../packages/view/src/index"
import type { SecretWords } from "../../../packages/view/src/machines"
import { SettingsPage } from "../src/descriptions/parts/settings/settings-page"
import { useSettingsAt } from "../src/descriptions/parts/settingrow/settingrow"
import { PressesIn } from "../src/descriptions/presses"
import { NO_SETTINGS, SettingsHere } from "../src/descriptions/settings-port"
import type { Garden } from "../src/settings/gardens"
import type { ViewerClock } from "../src/transcript/turn-time"
import { pressPort } from "./descriptions/ports"

type Facts = {
  readonly home: TendyId
  readonly gardens: readonly Garden[]
  readonly secrets: SecretWords
  readonly machines: readonly Choice<string>[]
  readonly roles: readonly Choice<RoleId>[]
  readonly mapRoles: readonly Choice<RoleId>[]
  readonly now: number
  readonly viewer: ViewerClock
}

type PageProps = Omit<ComponentProps<typeof SettingsPage>, "at"> & Facts

function PageAt({ home, gardens, secrets, machines, roles, mapRoles, now, viewer, ...page }: PageProps) {
  const facts = { home, homeOn: placeWordsOf(page.here ?? DIALING_MACHINE), gardens, secrets, machines, roles, mapRoles, now, viewer }
  return <SettingsPage {...page} at={useSettingsAt(page.call, page.here, facts, page.call, null)} />
}

function AnsweredOn({ call, children }: { readonly call: Call; readonly children: ReactNode }) {
  const [presses] = useState(() => pressPort({ sent: () => {}, answers: call }))
  return (
    <PressesIn presses={presses}>
      <SettingsHere settings={NO_SETTINGS}>{children}</SettingsHere>
    </PressesIn>
  )
}

export function SettingsPageOn(props: PageProps) {
  return (
    <AnsweredOn call={props.call}>
      <PageAt {...props} />
    </AnsweredOn>
  )
}
