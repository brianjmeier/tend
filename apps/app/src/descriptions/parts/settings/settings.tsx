import { Settings } from "../../../../../../packages/kit/src/parts/settings/settings"
import type { RoleId } from "../../../../../../packages/protocol/src/index"
import { homeOf, type Choice, type Tendy } from "../../../../../../packages/view/src/index"
import { homeSettingsWords, machineWords, secretWords } from "../../../../../../packages/view/src/machines"
import { daemonFactsOf } from "../../../settings/daemon-row"
import { repositoryBackOf } from "../../../../../../packages/view/src/repository"
import { gardensOf } from "../../../settings/gardens"
import { mapRolesOf } from "../../../settings/fallbacks"
import { Reviewers } from "../../../settings/reviewers"
import { SettingsPage } from "./settings-page"
import { Reading, type Live } from "../../live"
import { usePresses } from "../../presses"
import { useSettingsPort, type SettingsPort } from "../../settings-port"
import { useWindowPorts } from "../../window"
import { drawn } from "../drawing"
import { openBubble } from "../tendy/tendy"

export const SETTINGS_ELSEWHERE = "Tend's settings open from Settings in the frame."

const NO_HOME = { words: "Settings appear once Home is here.", id: null }

const homeIn = (live: Live): Tendy | null => homeOf(live.data)

function Open({ title, port, home, live }: { readonly title: string; readonly port: Extract<SettingsPort, { readonly kind: "open" }>; readonly home: Tendy; readonly live: Live }) {
  const presses = usePresses()
  const { viewer, stashes } = useWindowPorts()
  const { data, now } = live
  const roles: readonly Choice<RoleId>[] = data.roles.filter((role) => role.pickable).map((role) => ({ value: role.id, label: role.name }))
  return (
    <SettingsPage
      title={title}
      first={port.opensOn}
      onShown={port.onShown}
      call={port.call}
      here={data.machines.find((one) => one.kind === "here")?.machine ?? null}
      home={home.id}
      gardens={gardensOf(data)}
      appearance={port.appearance}
      heard={homeSettingsWords(data, now)}
      secrets={secretWords(data)}
      machines={data.machines.map((one) => ({ value: one.machine, label: machineWords(one.machine) }))}
      daemons={new Map(data.machines.map((one) => [one.machine, daemonFactsOf(data, one.machine)]))}
      roles={roles}
      mapRoles={mapRolesOf(data.roles)}
      now={now}
      viewer={viewer}
      onHealth={() => void presses.send({ kind: "open", subject: { kind: "health" } })}
      onKit={() => void presses.send({ kind: "open", subject: { kind: "kit" } })}
      updates={port.updates}
      overlay={port.overlay}
      repositoryBack={(garden) => repositoryBackOf(data, garden)}
      reviewers={<Reviewers data={data} now={now} call={port.call} onOpen={(tendy) => {
            openBubble(stashes, tendy)
            void presses.send({ kind: "open", subject: { kind: "tendy", tendy } })
          }} />}
    />
  )
}

function Given({ title }: { readonly title: string }) {
  const port = useSettingsPort()
  if (port.kind === "none")
    return (
      <p data-settings-elsewhere="" className="m-0 text-meta text-muted">
        {SETTINGS_ELSEWHERE}
      </p>
    )
  return (
    <Reading find={homeIn} missing={NO_HOME}>
      {(home, live) => <Open title={title} port={port} home={home} live={live} />}
    </Reading>
  )
}

export const DrawnSettings = drawn(Settings, ({ props }) => <Given title={props.title} />)
