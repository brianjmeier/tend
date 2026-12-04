import { useCallback, useId, useMemo, useState, type ReactNode } from "react"

import type { Call } from "../../../../../../packages/client/src/index"
import { DIALING_MACHINE, placeWordsOf, SettingId, type BuildId, type From, type ListedSetting, type Picked, type RoleId, type TendyId } from "../../../../../../packages/protocol/src/index"
import { REVIEWER_ROLE, reviewerLadders } from "../../../../../../packages/view/src/safety-setup"
import type { Picks } from "../../../kit/route-picker"
import { HOME_NAME, type Choice } from "../../../../../../packages/view/src/index"
import type { SecretWords } from "../../../../../../packages/view/src/machines"
import { backWords } from "../../../../../../packages/view/src/repository"
import { outcomeOf, picksOf, recentsOf } from "../../../outcome"
import type { ViewerClock } from "../../../transcript/turn-time"
import { LastHeard } from "../../../kit/heard"
import { Icon } from "../../../kit/icons"
import { Press } from "../../../kit/primitives"
import { PressMenu, type MenuItem } from "../../../kit/menu"
import { TabsFace } from "../tabs/tabs"
import { PageHead } from "../head/head"
import { FieldRow } from "../fields"
import { Group, GroupHeading, SettingsCard } from "../../../settings/group"
import { PROGRAMS } from "../../../settings/programs"
import { MODELS_LADDERS } from "../../../settings/fallbacks"
import { accountCalls, AccountsSection, type AccountsWhere } from "./accounts"
import { APPEARANCE_SETTING, type Appearances } from "../../../settings/appearance"
import { OVERLAY_KEYS_SETTING, OVERLAY_ON_SETTING } from "../../../../../../packages/protocol/src/overlay"
import { AppearanceSection } from "./appearance-section"
import { DaemonRow, useBuildOn, type DaemonFacts } from "../../../settings/daemon-row"
import { MoveHome, type HomeIs } from "../../../settings/move-home"
import { DeclaredSettings, SECRETS_HERE, TENDS_OWN, type Place, type SecretsOn } from "../../../settings/declared"
import type { StartsRead } from "../../../settings/safety-row"
import { only, useDeclared, type WriteSetting } from "../../../settings/use-declared"
import type { Garden } from "../../../settings/gardens"
import { KeyboardSection } from "../../../settings/keyboard-section"
import { UpdateSettings } from "../../../updates/update-settings"
import type { UpdatesPort } from "../../../updates/updates"
import type { OverlaySwitch } from "../../../overlay/switch"
import type { ReadMachinePicks } from "../../../settings/machine-picks"
import { mcpProxyCalls, type McpProxyPlace } from "../../../settings/mcp-proxy"
import { MARK, ROW } from "../../../settings/row"
import { PHONE_SETTINGS, PhoneSection, phoneCalls } from "../../../settings/phone-section"
import { useWords } from "../../../transcript/markdown"
import { HandedFolder, yourFolderOn, type YourFolderPlace } from "../../../settings/your-folder"
import { hostsOf, programsOn } from "../../../use-set-up"
import { foldersOfGarden, foldersOnMachine, FOLDERS_NOWHERE, type FolderPlace } from "../../../kit/folder-picker"
import type { LinkingPlace } from "../../../settings/linked-machines"
import { useEvery } from "../../../kit/timers"
import { useMachineLinks, type MachineLinks } from "../../../use-machine-links"
import { ThisPhoneSection } from "../../../phone/this-phone"
import { useReach, type ThisPhone } from "../../../kit/offered"
import { machineSignInCalls } from "../../../reach/sign-in"
import type { FirstSection, NamedSection } from "../../settings-port"

export type { FirstSection } from "../../settings-port"

type TabKind = "appearance" | "keyboard" | "programs" | "machines" | "phone" | "updates" | "gardens"

const TAB_WORDS: Readonly<Record<TabKind, string>> = {
  appearance: "Appearance",
  keyboard: "Keyboard",
  programs: "Programs and accounts",
  machines: "Machines",
  phone: "Phone",
  updates: "Updates",
  gardens: "Home and gardens",
}

const TAB_OF: Readonly<Record<NamedSection, TabKind>> = { appearance: "appearance", keyboard: "keyboard", machine: "machines", programs: "programs", phone: "phone", updates: "updates", home: "gardens" }

const SECTION_OF: Readonly<Record<Exclude<TabKind, "gardens">, NamedSection>> = { appearance: "appearance", keyboard: "keyboard", machines: "machine", programs: "programs", phone: "phone", updates: "updates" }

const isNamed = (first: FirstSection): first is NamedSection => Object.hasOwn(TAB_OF, first)

const tabOf = (first: FirstSection): TabKind => (isNamed(first) ? TAB_OF[first] : "gardens")

const homeMachineOf = (home: HomeIs, here: string): string => {
  if (home.kind === "elsewhere") return home.on
  return home.kind === "moving" || home.kind === "took" ? home.from : here
}

const gardenOf = (first: FirstSection, home: TendyId): TendyId => (isNamed(first) ? home : first)

const gardenSection = (garden: TendyId, home: TendyId): FirstSection => (garden === home ? "home" : garden)

const sectionOf = (tab: TabKind, picked: TendyId, home: TendyId): FirstSection => (tab === "gardens" ? gardenSection(picked, home) : SECTION_OF[tab])

const SETTINGS_MEASURE_PX = 780

const ALWAYS = (): boolean => true

const RELEASE = SettingId.spelled("models.release")

const NOT_HERE: Picks = { kind: "refused", why: "Whether a reviewer can start is read on the machine you sit at, and this window is not on one." }

const HOMES_PROGRAMS: ReadonlySet<string> = new Set([PROGRAMS, MODELS_LADDERS, RELEASE])

const THIS_MACHINE = "This machine"


const movesHere = (home: HomeIs, here: string): boolean => home.kind === "elsewhere" || ((home.kind === "moving" || home.kind === "took") && home.to === here)

const UNHEARD: DaemonFacts = { entry: null, atWork: { continues: [], waits: [], judging: 0 }, home: { kind: "unheard" } }

const MACHINE: From = { kind: "machine" }

type AskedOn = { readonly mcpProxy: McpProxyPlace; readonly yourFolder: YourFolderPlace; readonly folders: FolderPlace }

const ASKED_NOWHERE: AskedOn = { mcpProxy: { kind: "none" }, yourFolder: { kind: "none" }, folders: FOLDERS_NOWHERE }

const LINKING_NONE: LinkingPlace = { kind: "none" }

const chosenAt = (at: TendyId): From => ({ kind: "chosen", at })

const MACHINES_PICK_NONE: ReadMachinePicks = async () => ({ kind: "refused", why: "a machine's own settings pick no model" })

const MACHINES_REVIEW_NONE: Place["reviewer"] = { served: async () => ({ kind: "refused", why: "a machine's own settings start no reviewer" }), keep: async () => {}, startsOn: async () => ({ kind: "unheard" }) }

const writtenAt =
  (call: Call, tendy: TendyId): WriteSetting =>
  (id, value, was) =>
    call("settings.change", { garden: tendy, changes: [{ id, value, was }] })

function GardenSettings({ call, garden, place }: { readonly call: Call; readonly garden: Garden; readonly place: Place }) {
  const read = useCallback(() => call("tendies.settings", { tendy: garden.id }), [call, garden.id])
  const write = useMemo(() => writtenAt(call, garden.id), [call, garden.id])
  return <DeclaredSettings settings={useDeclared(call, write, garden.name, read)} place={place} tendIs={TENDS_OWN} />
}

const KEYBOARDS_OWN: ReadonlySet<string> = new Set([OVERLAY_ON_SETTING, OVERLAY_KEYS_SETTING])

const shownApart = (one: ListedSetting): boolean => one.setting.id === APPEARANCE_SETTING || PHONE_SETTINGS.has(one.setting.id) || KEYBOARDS_OWN.has(one.setting.id)

const withoutShownApart = <T,>(listed: readonly ListedSetting[] | T): readonly ListedSetting[] | T => (Array.isArray(listed) ? listed.filter((one: ListedSetting) => !shownApart(one)) : listed)

function MachineSettings({ call, place }: { readonly call: Call; readonly place: Place }) {
  const read = useCallback(async () => withoutShownApart(await call("settings.listHere", {})), [call])
  const write = useCallback<WriteSetting>((id, value) => call("settings.writeHere", { id, path: [], value }), [call])
  const declared = useDeclared(call, write, THIS_MACHINE, read)
  const none = declared.listing.kind === "read" && declared.listing.listed.length === 0
  return (
    <>
      {none ? null : <DeclaredSettings settings={declared} place={place} tendIs={THIS_MACHINE} />}
      <HandedFolder place={place.yourFolder} />
    </>
  )
}

function Accounts({ call, machine, where, now, viewer }: { readonly call: Call; readonly machine: string; readonly where: AccountsWhere; readonly now: number; readonly viewer: ViewerClock }) {
  const calls = useMemo(() => accountCalls(call, machine), [call, machine])
  return <AccountsSection calls={calls} machine={machine} where={where} now={now} viewer={viewer} />
}

function Phone({ call, machine, now }: { readonly call: Call; readonly machine: string; readonly now: number }) {
  const { copy } = useWords()
  const calls = useMemo(() => phoneCalls(call, machine, copy), [call, machine, copy])
  return <PhoneSection calls={calls} machine={machine} now={now} />
}

function LinkedMachine({ call, links, ours, machine, place, facts }: { readonly call: Call; readonly links: MachineLinks; readonly ours: BuildId | null; readonly machine: Choice<string>; readonly place: Place; readonly facts: DaemonFacts }) {
  const read = useCallback(async () => withoutShownApart(await call("settings.listOn", { machine: machine.value })), [call, machine.value])
  const write = useCallback<WriteSetting>((id, value) => call("settings.writeOn", { machine: machine.value, id, path: [], value }), [call, machine.value])
  const settings = useDeclared(call, write, machine.label, read)
  const signsIn = useReach().offered.signInMachines
  return (
    <div data-machine-group={machine.value} className="flex min-w-0 flex-col gap-4">
    <Group name={machine.label}>
      <DaemonRow call={call} links={links} ours={ours} machine={machine.value} name={machine.label} entry={facts.entry} atWork={facts.atWork} now={place.now} viewer={place.viewer} signIn={signsIn ? machineSignInCalls(call, machine.value) : null} />
      <MoveHome call={call} machine={machine.value} name={placeWordsOf(machine.value)} home={facts.home} />
      {settings.listing.kind === "refused" ? (
        <div aria-label={machine.label} data-machine-waiting={machine.value}>
          <div className={ROW}>
            <span className="text-faint">
              <Icon name="circle" size={8} />
            </span>
            <span className="min-w-0 flex-1 break-words font-semibold">Its settings appear when it answers.</span>
            <span className={MARK} title={settings.listing.why}>
              waiting
            </span>
          </div>
        </div>
      ) : null}
    </Group>
    {settings.listing.kind === "refused" ? null : (
      <>
        <DeclaredSettings settings={settings} place={place} tendIs={`Settings on ${machine.label}`} />
        <HandedFolder place={place.yourFolder} />
      </>
    )}
    </div>
  )
}

export function MachinesSection({ call, here, machines, daemons, secrets, now, viewer, onHealth }: {
  readonly call: Call
  readonly here: string | null
  readonly machines: readonly Choice<string>[]
  readonly daemons: ReadonlyMap<string, DaemonFacts>
  readonly secrets: SecretWords
  readonly now: number
  readonly viewer: ViewerClock
  readonly onHealth: (() => void) | null
}) {
  const recents = useMemo(() => recentsOf(call), [call])
  const hosts = useCallback(() => hostsOf(call), [call])
  const programsOnMachine = useCallback((machine: string) => programsOn(call, machine), [call])
  const readCarried = useCallback((garden: TendyId) => call("tendies.carried", { tendy: garden }), [call])
  const readStarts = useCallback((garden: TendyId) => call("tendies.starts", { tendy: garden }), [call])
  const entries = [...daemons.values()].flatMap((facts) => (facts.entry === null ? [] : [facts.entry]))
  const links = useMachineLinks(call, useEvery(), JSON.stringify(entries), ALWAYS)
  const ours = useBuildOn(call, here)
  const askedOn = useMemo(() => {
    const made = new Map<string, AskedOn>()
    return (machine: string | null): AskedOn => {
      if (machine === null) return ASKED_NOWHERE
      const asked = made.get(machine) ?? { mcpProxy: { kind: "here", calls: mcpProxyCalls(call, machine) }, yourFolder: yourFolderOn(call, machine), folders: foldersOnMachine(call, machine, machine === here ? "this machine" : machine) }
      made.set(machine, asked)
      return asked
    }
  }, [call, here])
  const placeOf = (name: string, asked: AskedOn, words: SecretWords, secretsOn: SecretsOn, linking: LinkingPlace): Place => ({ here: MACHINE, name, importsRules: false, repositoryBack: backWords(MACHINE), nameOf: (at) => at, secrets: words, secretsOn, machines, roles: [], mapRoles: [], gardens: [], now, viewer, recents, readPicks: MACHINES_PICK_NONE, hosts, linking, programsOn: programsOnMachine, readCarried, readStarts, reviewer: MACHINES_REVIEW_NONE, ...asked })
  const linkedPlace = (machine: Choice<string>): Place => placeOf(machine.label, askedOn(machine.value), { given: `given on ${machine.label}`, notGiven: `not given on ${machine.label}` }, { kind: "away", machine: machine.label }, { kind: "away", machine: machine.label })
  const homeHere = (here === null ? UNHEARD : (daemons.get(here) ?? UNHEARD)).home
  return (
    <>
      {onHealth === null ? null : (
        <p className="m-0">
          <Press kind="quiet" icon="health" onClick={onHealth}>
            Health of every machine
          </Press>
        </p>
      )}
      {here === null || !movesHere(homeHere, here) ? null : (
        <Group name={HOME_NAME}>
          <MoveHome call={call} machine={here} name={placeWordsOf(here)} home={homeHere} />
        </Group>
      )}
      <MachineSettings call={call} place={placeOf(THIS_MACHINE, askedOn(here), secrets, SECRETS_HERE, { kind: "here", links: links.links, entries })} />
      {machines.filter((machine) => machine.value !== here).map((machine) => (
        <LinkedMachine key={machine.value} call={call} links={links} ours={ours} machine={machine} place={linkedPlace(machine)} facts={daemons.get(machine.value) ?? UNHEARD} />
      ))}
    </>
  )
}

function HomesOwn({ heard, settings, place }: { readonly heard: string | null; readonly settings: Parameters<typeof DeclaredSettings>[0]["settings"]; readonly place: Place }) {
  return (
    <>
      {heard === null ? null : (
        <p role="status" className="m-0">
          <LastHeard words={heard} className="" />
        </p>
      )}
      <DeclaredSettings settings={settings} place={place} tendIs={TENDS_OWN} />
    </>
  )
}

type SettingsProps = Parameters<typeof EverySetting>[0]

export function SettingsPage(props: SettingsProps) {
  const held = useReach().settings
  return held.kind === "every" ? <EverySetting {...props} /> : <OwnSettings title={props.title} phone={held.phone} />
}

function OwnSettings({ title, phone }: { readonly title: string; readonly phone: ThisPhone }) {
  const heading = useId()
  return (
    <div data-settings="" className="min-h-0 w-full flex-1 overflow-y-auto px-5 py-6 @container/settings">
      <div className="flex w-full flex-col gap-4">
        <PageHead title={title} />
        <div data-settings-section="phone" className="flex min-w-0 flex-col gap-2">
          <GroupHeading id={heading}>{phone.words.title}</GroupHeading>
          <SettingsCard>
            <ThisPhoneSection phone={phone} />
          </SettingsCard>
        </div>
      </div>
    </div>
  )
}

function EverySetting({
  title,
  first,
  onShown,
  call,
  here,
  home,
  gardens,
  appearance,
  heard,
  secrets,
  machines,
  daemons,
  roles,
  mapRoles,
  now,
  onHealth,
  onKit,
  viewer,
  updates,
  overlay,
  repositoryBack,
  reviewers,
}: {
  readonly title: string
  readonly first: FirstSection
  readonly onShown: (shown: FirstSection) => void
  readonly call: Call
  readonly here: string | null
  readonly home: TendyId
  readonly gardens: readonly Garden[]
  readonly appearance: Appearances
  readonly heard: string | null
  readonly secrets: SecretWords
  readonly machines: readonly Choice<string>[]
  readonly daemons: ReadonlyMap<string, DaemonFacts>
  readonly roles: readonly Choice<RoleId>[]
  readonly mapRoles: readonly Choice<RoleId>[]
  readonly now: number
  readonly onHealth: (() => void) | null
  readonly onKit: (() => void) | null
  readonly viewer: ViewerClock
  readonly updates: UpdatesPort | null
  readonly overlay: OverlaySwitch | null
  readonly repositoryBack: (garden: TendyId) => string
  readonly reviewers: ReactNode
}) {
  const [tab, setTab] = useState<TabKind>(tabOf(first))
  const [picked, setPicked] = useState<TendyId>(gardenOf(first, home))
  const readHome = useCallback(() => call("settings.list", {}), [call])
  const writeHome = useMemo(() => writtenAt(call, home), [call, home])
  const homeSettings = useDeclared(call, writeHome, HOME_NAME, readHome)
  const linked = machines.filter((machine) => machine.value !== here)
  const tabs: readonly TabKind[] = ["appearance", "keyboard", "programs", "machines", "phone", ...(updates === null ? [] : ["updates" as const]), "gardens"]
  const garden = gardens.find((one) => one.id === picked) ?? null
  const placeName = (at: TendyId): string => (at === home ? HOME_NAME : (gardens.find((garden) => garden.id === at)?.name ?? at))
  const gardenChoices = [{ value: home, label: HOME_NAME }, ...gardens.map((garden) => ({ value: garden.id, label: garden.name }))]
  const recents = useMemo(() => recentsOf(call), [call])
  const hosts = useCallback(() => hostsOf(call), [call])
  const programsOnMachine = useCallback((machine: string) => programsOn(call, machine), [call])
  const readCarried = useCallback((garden: TendyId) => call("tendies.carried", { tendy: garden }), [call])
  const readStarts = useCallback((garden: TendyId) => call("tendies.starts", { tendy: garden }), [call])
  const readPicks = useCallback((garden: TendyId) => async (machine: string) => picksOf(await call("tendies.picks", { kind: "garden", garden, machine })), [call])
  const homePicks = useMemo(() => readPicks(home), [readPicks, home])
  const gardenPicks = useMemo(() => new Map(gardens.map((garden) => [garden.id, readPicks(garden.id)])), [readPicks, gardens])
  const keptIn = (garden: TendyId, machine: string): AskedOn => ({ ...ASKED_NOWHERE, folders: foldersOfGarden(call, garden, machine) })
  const served = useCallback(async (garden: TendyId): Promise<Picks> => (here === null ? NOT_HERE : picksOf(await call("tendies.picks", { kind: "start", parent: garden, role: REVIEWER_ROLE, machine: here }))), [call, here])
  const keepReviewer = async (picked: Picked): Promise<void> => {
    const ladders = homeSettings.listing.kind === "read" ? homeSettings.listing.listed.find((one) => one.setting.id === MODELS_LADDERS) : undefined
    if (ladders !== undefined) await homeSettings.save(ladders.setting, reviewerLadders(ladders.setting.value, picked))
  }
  const startsOn = useCallback(async (garden: TendyId, machine: string): Promise<StartsRead> => {
    const outcome = outcomeOf(await call("models.startsOn", { parent: garden, role: REVIEWER_ROLE, machine }))
    if (outcome.kind === "answer") return { kind: "read", starts: outcome.answer }
    return outcome.kind === "refused" && outcome.cause !== "unreachable" ? { kind: "refused", why: outcome.why } : { kind: "unheard" }
  }, [call])
  const reviewer = { served, keep: keepReviewer, startsOn }
  const placeOf = (from: From, name: string, picks: ReadMachinePicks, asked: AskedOn, secretsOn: SecretsOn, linking: LinkingPlace, importsRules: boolean): Place => ({ here: from, name, importsRules, repositoryBack: from.kind === "chosen" ? repositoryBack(from.at) : backWords(from), nameOf: placeName, secrets, secretsOn, machines, roles, mapRoles, gardens: gardenChoices, now, viewer, recents, readPicks: picks, hosts, linking, programsOn: programsOnMachine, readCarried, readStarts, reviewer, ...asked })
  const gardenPlace = (garden: Garden): Place => placeOf(chosenAt(garden.id), garden.name, gardenPicks.get(garden.id) ?? homePicks, keptIn(garden.id, garden.machine), SECRETS_HERE, LINKING_NONE, false)
  const homeHere = (here === null ? UNHEARD : (daemons.get(here) ?? UNHEARD)).home
  const homeOn = placeWordsOf(homeMachineOf(homeHere, here ?? DIALING_MACHINE))
  const thisMachine = machines.find((machine) => machine.value === here) ?? null
  const everyMachine = thisMachine === null ? linked : [thisMachine, ...linked]
  const drawnOf = (kind: TabKind): ReactNode => {
    if (kind === "appearance")
      return (
        <SettingsCard>
          <AppearanceSection appearance={appearance} />
          {onKit === null ? null : (
            <div className={ROW}>
              <Press kind="quiet" icon="shapes" onClick={onKit}>
                Every part of the kit
              </Press>
            </div>
          )}
        </SettingsCard>
      )
    if (kind === "keyboard") return <KeyboardSection overlay={overlay} />
    if (kind === "machines") return <MachinesSection call={call} here={here} machines={machines} daemons={daemons} secrets={secrets} now={now} viewer={viewer} onHealth={onHealth} />
    if (kind === "phone" && everyMachine.length === 0)
      return (
        <p role="status" className="m-0 break-words text-meta text-muted">
          The phone appears when this machine answers.
        </p>
      )
    if (kind === "phone")
      return everyMachine.map((machine) => (
        <Group key={machine.value} name={machine.label}>
          <Phone call={call} machine={machine.value} now={now} />
        </Group>
      ))
    if (kind === "updates") return updates === null ? null : <SettingsCard><UpdateSettings port={updates} /></SettingsCard>
    const homePlace = placeOf(chosenAt(home), HOME_NAME, homePicks, keptIn(home, homeOn), SECRETS_HERE, LINKING_NONE, true)
    if (kind === "programs")
      return (
        <>
          <DeclaredSettings settings={only(homeSettings, (id) => HOMES_PROGRAMS.has(id))} place={homePlace} tendIs="Programs and models" />
          {everyMachine.map((machine) => (
            <Group key={machine.value} name={`Accounts on ${machine.label}`}>
              <Accounts call={call} machine={machine.value} where={machine.value === here ? { kind: "here" } : { kind: "away", name: machine.label }} now={now} viewer={viewer} />
            </Group>
          ))}
        </>
      )
    return (
      <>
        <GardenPicker
          home={home}
          gardens={gardens}
          picked={picked}
          onPick={(garden) => {
            setPicked(garden)
            onShown(gardenSection(garden, home))
          }}
        />
        {garden === null ? (
          <>
            <HomesOwn heard={heard} settings={only(homeSettings, (id) => !HOMES_PROGRAMS.has(id))} place={homePlace} />
            <Group name="Safety's reviewers">{reviewers}</Group>
          </>
        ) : (
          <GardenSettings key={garden.id} call={call} garden={garden} place={gardenPlace(garden)} />
        )}
      </>
    )
  }
  const sectioned = (kind: TabKind): ReactNode => (
    <div key={kind} data-settings-section={kind} className="flex min-w-0 flex-col gap-4">
      {drawnOf(kind)}
    </div>
  )
  return (
    <SettingsFrame title={title}>
      <TabsFace
        name="Settings"
        panes={tabs.map((kind) => ({ name: TAB_WORDS[kind], drawn: sectioned(kind) }))}
        open={Math.max(0, tabs.indexOf(tab))}
        onOpen={(at) => {
          const opened = tabs[at] ?? "appearance"
          setTab(opened)
          onShown(sectionOf(opened, picked, home))
        }}
      />
    </SettingsFrame>
  )
}

export function SettingsFrame({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <div data-settings="" className="min-h-0 w-full flex-1 overflow-y-auto px-5 py-6 @container/settings">
      <div data-settings-measure="" className="flex w-full flex-col gap-4" style={{ maxWidth: SETTINGS_MEASURE_PX }}>
        <PageHead title={title} />
        {children}
      </div>
    </div>
  )
}

function GardenPicker({ home, gardens, picked, onPick }: { readonly home: TendyId; readonly gardens: readonly Garden[]; readonly picked: TendyId; readonly onPick: (garden: TendyId) => void }) {
  const every = [{ id: home, name: HOME_NAME }, ...gardens]
  const shown = every.find((one) => one.id === picked)?.name ?? HOME_NAME
  const items = every.map((one): MenuItem => (one.id === picked ? { kind: "glyph", label: one.name, icon: "check", onSelect: () => onPick(one.id) } : { kind: "item", label: one.name, onSelect: () => onPick(one.id) }))
  return (
    <div data-garden-picker="">
      <SettingsCard>
        <FieldRow name="Garden">
          <PressMenu kind="quiet" label="Garden" menuLabel="Garden" word={shown} glyph={<Icon name="chevron_d" size={14} />} width={240} items={items} />
        </FieldRow>
      </SettingsCard>
    </div>
  )
}
