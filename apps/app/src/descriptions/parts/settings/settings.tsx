import { Settings } from "../../../../../../packages/kit/src/parts/settings/settings"
import { homeSettingsWords } from "../../../../../../packages/view/src/machines"
import { daemonFactsOf } from "../../../settings/daemon-row"
import { Reviewers } from "../../../settings/reviewers"
import { SettingsPage } from "./settings-page"
import { useLive } from "../../live"
import { usePresses } from "../../presses"
import { useSettingsPort, type SettingsPort } from "../../settings-port"
import { useWindowPorts } from "../../window"
import { drawn } from "../drawing"
import { openBubble } from "../tendy/tendy"
import { FromLive, type SettingsAt } from "../settingrow/settingrow"

export const SETTINGS_ELSEWHERE = "Tend's settings open from Settings in the frame."

function Open({ title, port, at }: { readonly title: string; readonly port: Extract<SettingsPort, { readonly kind: "open" }>; readonly at: SettingsAt }) {
  const presses = usePresses()
  const { stashes } = useWindowPorts()
  const { data, now } = useLive()
  return (
    <SettingsPage
      title={title}
      first={port.opensOn}
      onShown={port.onShown}
      call={port.call}
      here={data.machines.find((one) => one.kind === "here")?.machine ?? null}
      at={at}
      appearance={port.appearance}
      heard={homeSettingsWords(data, now)}
      daemons={new Map(data.machines.map((one) => [one.machine, daemonFactsOf(data, one.machine)]))}
      onHealth={() => void presses.send({ kind: "open", subject: { kind: "health" } })}
      onKit={() => void presses.send({ kind: "open", subject: { kind: "kit" } })}
      updates={port.updates}
      overlay={port.overlay}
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
  return <FromLive>{(at) => <Open title={title} port={port} at={at} />}</FromLive>
}

export const DrawnSettings = drawn(Settings, ({ props }) => <Given title={props.title} />)
