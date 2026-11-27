import { useCallback, useMemo, useState } from "react"

import type { Client } from "../../../../packages/client/src/index"
import type { From, ListedSetting, RoleId, TendyId } from "../../../../packages/protocol/src/index"
import { HOME_NAME, type Choice } from "../../../../packages/view/src/index"
import type { SecretWords } from "../../../../packages/view/src/machines"
import { picksOf, recentsOf } from "../outcome"
import type { ViewerClock } from "../transcript/turn-time"
import { LastHeard } from "../kit/heard"
import { cx, Icon } from "../kit/icons"
import { FOCUS_RING, Press } from "../kit/primitives"
import { accountCalls, AccountsSection } from "./accounts"
import { APPEARANCE_SETTING, type Appearances } from "./appearance"
import { OVERLAY_KEYS_SETTING, OVERLAY_ON_SETTING } from "../../../../packages/protocol/src/overlay"
import { AppearanceSection } from "./appearance-section"
import { DaemonRow, type DaemonFacts } from "./daemon-row"
import { DeclaredSettings, SECRETS_HERE, type Place, type SecretsOn } from "./declared"
import { useDeclared, type WriteSetting } from "./use-declared"
import type { Garden } from "./gardens"
import { KeyboardSection } from "./keyboard-section"
import { UpdateSettings } from "../updates/update-settings"
import type { UpdatesPort } from "../updates/updates"
import type { OverlaySwitch } from "../overlay/switch"
import type { ReadMachinePicks } from "./machine-picks"
import { mcpProxyCalls, type McpProxyPlace } from "./mcp-proxy"
import { ROW } from "./row"
import { PHONE_SETTINGS, PhoneSection, phoneCalls } from "./phone-section"
import { useWords } from "../transcript/markdown"
import { HandedFolder, yourFolderOn, type YourFolderPlace } from "./your-folder"
import { hostsOf, programsOn } from "../use-set-up"
import { foldersOfGarden, foldersOnMachine, FOLDERS_NOWHERE, type FolderPlace } from "./folder-picker"
import type { LinkingPlace } from "./linked-machines"
import { useEvery } from "../kit/timers"
import { useMachineLinks, type MachineLinks } from "../use-machine-links"
import { ThisPhoneSection } from "../phone/this-phone"
import { useReach, type ThisPhone } from "../kit/offered"

export type FirstSection = "appearance" | "keyboard" | "machine" | "home" | TendyId

type Section = { readonly kind: "appearance" } | { readonly kind: "keyboard" } | { readonly kind: "updates"; readonly port: UpdatesPort } | { readonly kind: "machine" } | { readonly kind: "linked"; readonly machine: Choice<string> } | { readonly kind: "home" } | { readonly kind: "garden"; readonly garden: Garden }

const SETTINGS_MEASURE_PX = 560

const ALWAYS = (): boolean => true

const keyOf = (section: Section): string => {
  if (section.kind === "garden") return section.garden.id
  return section.kind === "linked" ? `machine:${section.machine.value}` : section.kind
}

const nameOf = (section: Section): string => {
  if (section.kind === "appearance") return "Appearance"
  if (section.kind === "keyboard") return "Keyboard"
  if (section.kind === "updates") return "Updates"
  if (section.kind === "machine") return THIS_MACHINE
  if (section.kind === "home") return HOME_NAME
  if (section.kind === "linked") return section.machine.label
  return section.garden.name
}

const THIS_MACHINE = "This machine"

const UNHEARD: DaemonFacts = { entry: null, atWork: { continues: [], waits: [] } }

const MACHINE: From = { kind: "machine" }

type AskedOn = { readonly mcpProxy: McpProxyPlace; readonly yourFolder: YourFolderPlace; readonly folders: FolderPlace }

const ASKED_NOWHERE: AskedOn = { mcpProxy: { kind: "none" }, yourFolder: { kind: "none" }, folders: FOLDERS_NOWHERE }

const LINKING_NONE: LinkingPlace = { kind: "none" }

const chosenAt = (at: TendyId): From => ({ kind: "chosen", at })

const writtenAt =
  (client: Client, tendy: TendyId): WriteSetting =>
  (id, value) =>
    client.call("settings.write", { tendy, id, path: [], value })

function GardenSettings({ client, garden, place }: { readonly client: Client; readonly garden: Garden; readonly place: Place }) {
  const read = useCallback(() => client.call("tendies.settings", { tendy: garden.id }), [client, garden.id])
  const write = useMemo(() => writtenAt(client, garden.id), [client, garden.id])
  return <DeclaredSettings settings={useDeclared(client, write, garden.name, read)} place={place} />
}

const KEYBOARDS_OWN: ReadonlySet<string> = new Set([OVERLAY_ON_SETTING, OVERLAY_KEYS_SETTING])

const shownApart = (one: ListedSetting): boolean => one.setting.id === APPEARANCE_SETTING || PHONE_SETTINGS.has(one.setting.id) || KEYBOARDS_OWN.has(one.setting.id)

const withoutShownApart = <T,>(listed: readonly ListedSetting[] | T): readonly ListedSetting[] | T => (Array.isArray(listed) ? listed.filter((one: ListedSetting) => !shownApart(one)) : listed)

function MachineSettings({ client, place }: { readonly client: Client; readonly place: Place }) {
  const read = useCallback(async () => withoutShownApart(await client.call("settings.listHere", {})), [client])
  const write = useCallback<WriteSetting>((id, value) => client.call("settings.writeHere", { id, path: [], value }), [client])
  return (
    <>
      <DeclaredSettings settings={useDeclared(client, write, THIS_MACHINE, read)} place={place} />
      <HandedFolder place={place.yourFolder} />
    </>
  )
}

function Accounts({ client, machine, now, viewer }: { readonly client: Client; readonly machine: string; readonly now: number; readonly viewer: ViewerClock }) {
  const calls = useMemo(() => accountCalls(client, machine), [client, machine])
  return (
    <div className="px-[10px]">
      <AccountsSection calls={calls} machine={machine} now={now} viewer={viewer} />
    </div>
  )
}

function Phone({ client, machine, now }: { readonly client: Client; readonly machine: string; readonly now: number }) {
  const { copy } = useWords()
  const calls = useMemo(() => phoneCalls(client, machine, copy), [client, machine, copy])
  return <PhoneSection calls={calls} machine={machine} now={now} />
}

function LinkedMachine({ client, links, machine, place, facts }: { readonly client: Client; readonly links: MachineLinks; readonly machine: Choice<string>; readonly place: Place; readonly facts: DaemonFacts }) {
  const read = useCallback(async () => withoutShownApart(await client.call("settings.listOn", { machine: machine.value })), [client, machine.value])
  const write = useCallback<WriteSetting>((id, value) => client.call("settings.writeOn", { machine: machine.value, id, path: [], value }), [client, machine.value])
  const settings = useDeclared(client, write, machine.label, read)
  const daemon = <DaemonRow client={client} links={links} machine={machine.value} name={machine.label} entry={facts.entry} atWork={facts.atWork} now={place.now} viewer={place.viewer} />
  if (settings.listing.kind === "refused")
    return (
      <>
      {daemon}
      <section aria-label={machine.label} data-machine-waiting={machine.value} className="px-[10px]">
        <div className={ROW}>
          <span className="text-faint">
            <Icon name="circle" size={8} />
          </span>
          <span className="min-w-0 flex-1 truncate font-mono font-medium">{machine.label}</span>
          <span className="font-mono text-fact text-muted" title={settings.listing.why}>
            waiting
          </span>
        </div>
        <p className="m-0 py-1 text-meta text-muted">Its settings appear when it answers.</p>
      </section>
      </>
    )
  return (
    <>
      {daemon}
      <DeclaredSettings settings={settings} place={place} />
      <HandedFolder place={place.yourFolder} />
      <Accounts client={client} machine={machine.value} now={place.now} viewer={place.viewer} />
      <Phone client={client} machine={machine.value} now={place.now} />
    </>
  )
}

type SettingsProps = Parameters<typeof EverySetting>[0]

export function SettingsPage(props: SettingsProps) {
  const held = useReach().settings
  return held.kind === "every" ? <EverySetting {...props} /> : <OwnSettings phone={held.phone} />
}

function SettingsHeader({ shown }: { readonly shown: string }) {
  return (
    <div className="relative flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-page-header="">
      <div className="min-w-0">
        <div data-page-title="" className="truncate text-pane-title font-semibold text-ink">
          Settings
        </div>
        <div className="flex items-center gap-[6px] truncate text-meta text-muted">
          <span className="truncate">{shown}</span>
        </div>
      </div>
      <span className="flex-1" />
    </div>
  )
}

function OwnSettings({ phone }: { readonly phone: ThisPhone }) {
  return (
    <div className="min-h-0 w-full flex-1 overflow-y-auto px-2 py-3" data-settings-section="phone">
      <h2 className="m-0 flex h-7 items-center px-[10px] text-meta font-medium text-muted">{phone.words.title}</h2>
      <ThisPhoneSection phone={phone} />
    </div>
  )
}

function EverySetting({
  first,
  client,
  here,
  home,
  gardens,
  appearance,
  heard,
  secrets,
  machines,
  daemons,
  roles,
  now,
  onHealth,
  onKit,
  viewer,
  updates,
  overlay,
}: {
  readonly first: FirstSection
  readonly client: Client
  readonly here: string | null
  readonly home: TendyId
  readonly gardens: readonly Garden[]
  readonly appearance: Appearances
  readonly heard: string | null
  readonly secrets: SecretWords
  readonly machines: readonly Choice<string>[]
  readonly daemons: ReadonlyMap<string, DaemonFacts>
  readonly roles: readonly Choice<RoleId>[]
  readonly now: number
  readonly onHealth: () => void
  readonly onKit: () => void
  readonly viewer: ViewerClock
  readonly updates: UpdatesPort | null
  readonly overlay: OverlaySwitch | null
}) {
  const [chosen, setChosen] = useState<string>(first)
  const readHome = useCallback(() => client.call("settings.list", {}), [client])
  const writeHome = useMemo(() => writtenAt(client, home), [client, home])
  const homeSettings = useDeclared(client, writeHome, HOME_NAME, readHome)
  const linked = machines.filter((machine) => machine.value !== here).map((machine): Section => ({ kind: "linked", machine }))
  const updating: readonly Section[] = updates === null ? [] : [{ kind: "updates", port: updates }]
  const sections: readonly Section[] = [{ kind: "appearance" }, { kind: "keyboard" }, ...updating, { kind: "machine" }, ...linked, { kind: "home" }, ...gardens.map((garden): Section => ({ kind: "garden", garden }))]
  const section = sections.find((each) => keyOf(each) === chosen) ?? sections[0]!
  const placeName = (at: TendyId): string => (at === home ? HOME_NAME : (gardens.find((garden) => garden.id === at)?.name ?? at))
  const gardenChoices = [{ value: home, label: HOME_NAME }, ...gardens.map((garden) => ({ value: garden.id, label: garden.name }))]
  const recents = useMemo(() => recentsOf(client.call), [client])
  const hosts = useCallback(() => hostsOf(client), [client])
  const programsOnMachine = useCallback((machine: string) => programsOn(client, machine), [client])
  const readCarried = useCallback((garden: TendyId) => client.call("tendies.carried", { tendy: garden }), [client])
  const readStarts = useCallback((garden: TendyId) => client.call("tendies.starts", { tendy: garden }), [client])
  const readPicks = useCallback((garden: TendyId) => async (machine: string) => picksOf(await client.call("tendies.picks", { kind: "garden", garden, machine })), [client])
  const homePicks = useMemo(() => readPicks(home), [readPicks, home])
  const gardenPicks = useMemo(() => new Map(gardens.map((garden) => [garden.id, readPicks(garden.id)])), [readPicks, gardens])
  const askedOn = useMemo(() => {
    const made = new Map<string, AskedOn>()
    return (machine: string | null): AskedOn => {
      if (machine === null) return ASKED_NOWHERE
      const asked = made.get(machine) ?? { mcpProxy: { kind: "here", calls: mcpProxyCalls(client, machine) }, yourFolder: yourFolderOn(client, machine), folders: foldersOnMachine(client, machine, machine === here ? "this machine" : machine) }
      made.set(machine, asked)
      return asked
    }
  }, [client, here])
  const keptIn = (garden: TendyId, name: string): AskedOn => ({ ...ASKED_NOWHERE, folders: foldersOfGarden(client.call, garden, `${name}'s machine`) })
  const entries = [...daemons.values()].flatMap((facts) => (facts.entry === null ? [] : [facts.entry]))
  const every = useEvery()
  const links = useMachineLinks(client, every, JSON.stringify(entries), ALWAYS)
  const linkingHere: LinkingPlace = { kind: "here", links: links.links, entries }
  const placeOf = (from: From, name: string, picks: ReadMachinePicks, asked: AskedOn, secretsOn: SecretsOn, linking: LinkingPlace): Place => ({ here: from, name, nameOf: placeName, secrets, secretsOn, machines, roles, gardens: gardenChoices, now, viewer, recents, readPicks: picks, hosts, linking, programsOn: programsOnMachine, readCarried, readStarts, ...asked })
  const gardenPlace = (garden: Garden): Place => placeOf(chosenAt(garden.id), garden.name, gardenPicks.get(garden.id) ?? homePicks, keptIn(garden.id, garden.name), SECRETS_HERE, LINKING_NONE)
  const linkedPlace = (machine: Choice<string>): Place => ({
    ...placeOf(MACHINE, machine.label, homePicks, askedOn(machine.value), { kind: "away", machine: machine.label }, { kind: "away", machine: machine.label }),
    secrets: { given: `given on ${machine.label}`, notGiven: `not given on ${machine.label}` },
  })
  return (
    <>
      <SettingsHeader shown={nameOf(section)} />
      <div className="grid min-h-0 flex-1 grid-cols-[200px_1fr]">
        <nav aria-label="Settings sections" className="min-h-0 overflow-y-auto border-r border-line bg-paper p-2">
          {sections.map((each) => (
            <button
              key={keyOf(each)}
              type="button"
              aria-current={section === each ? "page" : undefined}
              className={cx(
                "flex h-7 w-full cursor-pointer items-center truncate rounded-press border-0 px-[10px] text-left text-ui",
                section === each ? "bg-selected text-ink" : "bg-transparent text-muted hover:bg-hover",
                FOCUS_RING,
              )}
              onClick={() => setChosen(keyOf(each))}
            >
              {nameOf(each)}
            </button>
          ))}
        </nav>
        <div className="min-h-0 overflow-y-auto px-2 py-3" data-settings-section={keyOf(section)}>
          <div className="w-full" style={{ maxWidth: SETTINGS_MEASURE_PX }} data-settings-measure="">
            {section.kind === "appearance" ? (
              <>
                <p className="m-0 px-[10px] pb-2">
                  <Press kind="quiet" icon="shapes" onClick={onKit}>
                    Every part of the kit
                  </Press>
                </p>
                <AppearanceSection appearance={appearance} />
              </>
            ) : null}
            {section.kind === "keyboard" ? <KeyboardSection overlay={overlay} /> : null}
            {section.kind === "updates" ? <UpdateSettings port={section.port} /> : null}
            {section.kind === "machine" ? (
              <>
                <p className="m-0 px-[10px] pb-2">
                  <Press kind="quiet" icon="health" onClick={onHealth}>
                    Health of every machine
                  </Press>
                </p>
                <MachineSettings client={client} place={placeOf(MACHINE, THIS_MACHINE, homePicks, askedOn(here), SECRETS_HERE, linkingHere)} />
                {here === null ? null : <Accounts client={client} machine={here} now={now} viewer={viewer} />}
                {here === null ? null : <Phone client={client} machine={here} now={now} />}
              </>
            ) : null}
            {section.kind === "linked" ? <LinkedMachine key={section.machine.value} client={client} links={links} machine={section.machine} place={linkedPlace(section.machine)} facts={daemons.get(section.machine.value) ?? UNHEARD} /> : null}
            {section.kind === "home" ? (
              <>
                {heard === null ? null : (
                  <p role="status" className="m-0 px-[10px] pb-2">
                    <LastHeard words={heard} className="" />
                  </p>
                )}
                <DeclaredSettings settings={homeSettings} place={placeOf(chosenAt(home), HOME_NAME, homePicks, keptIn(home, HOME_NAME), SECRETS_HERE, LINKING_NONE)} />
              </>
            ) : null}
            {section.kind === "garden" ? <GardenSettings key={section.garden.id} client={client} garden={section.garden} place={gardenPlace(section.garden)} /> : null}
          </div>
        </div>
      </div>
    </>
  )
}
