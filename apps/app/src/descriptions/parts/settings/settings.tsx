import { Settings } from "../../../../../../packages/kit/src/parts/settings/settings"
import { homeSettingsWords } from "../../../../../../packages/view/src/machines"
import { daemonFactsOf } from "../../../settings/daemon-row"
import { Reviewers } from "../../../settings/reviewers"
import { SettingsPage } from "./settings-page"
import { useLive } from "../../live"
import { usePresses } from "../../presses"
import { useWindowPorts } from "../../window"
import { drawn } from "../drawing"
import { openBubble } from "../tendy/tendy"
import { InSettings, type Opened } from "./opened"

function Open({ title, port, at, here }: Opened & { readonly title: string }) {
  const presses = usePresses()
  const { stashes } = useWindowPorts()
  const { data, now } = useLive()
  return (
    <SettingsPage
      title={title}
      first={port.opensOn}
      onShown={port.onShown}
      call={port.call}
      here={here}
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

export const DrawnSettings = drawn(Settings, ({ props }) => <InSettings>{(opened) => <Open title={props.title} {...opened} />}</InSettings>)
