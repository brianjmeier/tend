import { useState, type ReactNode } from "react"

import type { Call } from "../../../../../../packages/client/src/index"
import type { Appearances } from "../../../settings/appearance"
import type { DaemonFacts } from "../../../settings/daemon-row"
import type { UpdatesPort } from "../../../updates/updates"
import type { OverlaySwitch } from "../../../overlay/switch"
import { useReach } from "../../../kit/offered"
import type { FirstSection } from "../../settings-port"
import { Gardens } from "../gardenssection/gardenssection"
import { Look } from "../looksection/looksection"
import { Phones } from "../phonesection/phonesection"
import { Secrets } from "../secretssection/secretssection"
import type { SettingsAt } from "../settingrow/settingrow"
import { openedGarden, OwnSettings, SECTION_KINDS, SectionedPage, SettingsSection } from "../settingspage/settingspage"
import { SignIns } from "../signinssection/signinssection"
import { Updates } from "../updatessection/updatessection"
import { MachinesSection } from "./machines"

export type { FirstSection } from "../../settings-port"

type SettingsProps = Parameters<typeof EverySetting>[0]

export function SettingsPage(props: SettingsProps) {
  const held = useReach().settings
  return held.kind === "every" ? <EverySetting {...props} /> : <OwnSettings title={props.title} phone={held.phone} />
}

function EverySetting({
  title,
  first,
  onShown,
  call,
  here,
  at,
  appearance,
  heard,
  daemons,
  onHealth,
  onKit,
  updates,
  overlay,
  reviewers,
}: {
  readonly title: string
  readonly first: FirstSection
  readonly onShown: (shown: FirstSection) => void
  readonly call: Call
  readonly here: string | null
  readonly at: SettingsAt
  readonly appearance: Appearances
  readonly heard: string | null
  readonly daemons: ReadonlyMap<string, DaemonFacts>
  readonly onHealth: (() => void) | null
  readonly onKit: (() => void) | null
  readonly updates: UpdatesPort | null
  readonly overlay: OverlaySwitch | null
  readonly reviewers: ReactNode
}) {
  const { home, secrets, machines, now, viewer } = at.facts
  const [opened] = useState(() => openedGarden(first, home))
  const kinds = SECTION_KINDS.filter((kind) => kind !== "updates" || updates !== null)
  return (
    <SectionedPage title={title} kinds={kinds} first={first} home={home} onShown={onShown}>
      <SettingsSection kind="signins">
        <SignIns call={call} here={here} machines={machines} now={now} viewer={viewer} />
      </SettingsSection>
      <SettingsSection kind="secrets">
        <Secrets call={call} at={at} />
      </SettingsSection>
      <SettingsSection kind="gardens">
        <Gardens at={at} opened={opened} heard={heard} reviewers={reviewers} />
      </SettingsSection>
      <SettingsSection kind="machines">
        <MachinesSection call={call} here={here} machines={machines} daemons={daemons} secrets={secrets} now={now} viewer={viewer} onHealth={onHealth} />
      </SettingsSection>
      <SettingsSection kind="phone">
        <Phones call={call} here={here} machines={machines} now={now} />
      </SettingsSection>
      <SettingsSection kind="look">
        <Look appearance={appearance} overlay={overlay} onKit={onKit} />
      </SettingsSection>
      {updates === null ? null : (
        <SettingsSection kind="updates">
          <Updates port={updates} />
        </SettingsSection>
      )}
    </SectionedPage>
  )
}
