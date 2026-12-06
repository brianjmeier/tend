import { useState } from "react"

import { GardensSection } from "../../../../../../packages/kit/src/parts/gardenssection/gardenssection"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { homeSettingsWords } from "../../../../../../packages/view/src/machines"
import { LastHeard } from "../../../kit/heard"
import { Group } from "../../../settings/group"
import { Reviewers } from "../../../settings/reviewers"
import { useLive } from "../../live"
import { usePresses } from "../../presses"
import { useWindowPorts } from "../../window"
import { drawn } from "../drawing"
import { GardenSettingsAt } from "../gardensettings/gardensettings"
import { InSettings, type Opened } from "../settings/opened"
import { openedGarden, SettingsSection } from "../settingspage/settingspage"
import { openBubble } from "../tendy/tendy"

function GardensOpened({ port, at }: Opened) {
  const { data, now } = useLive()
  const presses = usePresses()
  const { stashes } = useWindowPorts()
  const [opened] = useState(() => openedGarden(port.opensOn, at.facts.home))
  const onOpen = (tendy: TendyId): void => {
    openBubble(stashes, tendy)
    void presses.send({ kind: "open", subject: { kind: "tendy", tendy } })
  }
  const heard = homeSettingsWords(data, now)
  const garden = at.facts.gardens.find((one) => one.id === opened) ?? null
  return (
    <SettingsSection kind="gardens">
      <div className="flex min-w-0 flex-col gap-4">
        {heard === null ? null : (
          <p role="status" className="m-0">
            <LastHeard words={heard} className="" />
          </p>
        )}
        <GardenSettingsAt at={at} garden={at.facts.home} shows="all" />
        <Group name="Safety's reviewers">
          <Reviewers data={data} now={now} hosting={port.sections.hosting} onOpen={onOpen} />
        </Group>
      </div>
      {garden === null ? null : <GardenSettingsAt key={garden.id} at={at} garden={garden.id} shows="set here" />}
    </SettingsSection>
  )
}

export const DrawnGardensSection = drawn(GardensSection, () => <InSettings>{(opened) => <GardensOpened {...opened} />}</InSettings>)
