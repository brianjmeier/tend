import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react"

import type { Call } from "../../../../../../packages/client/src/index"
import { DIALING_MACHINE, placeWordsOf, type BuildId, type From, type ListedSetting, type RoleId, type Setting, type TendyId } from "../../../../../../packages/protocol/src/index"
import { HOME_NAME, type Choice } from "../../../../../../packages/view/src/index"
import type { SecretWords } from "../../../../../../packages/view/src/machines"
import { noticeOf, recentsOf } from "../../../outcome"
import type { ViewerClock } from "../../../transcript/turn-time"
import { LastHeard } from "../../../kit/heard"
import { cx, Icon, type IconName } from "../../../kit/icons"
import { Press, pressClass } from "../../../kit/primitives"
import { PageHead } from "../head/head"
import { Group, GroupHeading, SettingsCard } from "../../../settings/group"
import { accountCalls, AccountsSection, type AccountsWhere } from "./accounts"
import { APPEARANCE_SETTING, type Appearances } from "../../../settings/appearance"
import { OVERLAY_KEYS_SETTING, OVERLAY_ON_SETTING } from "../../../../../../packages/protocol/src/overlay"
import { AppearanceSection } from "./appearance-section"
import { DaemonRow, useBuildOn, type DaemonFacts } from "../../../settings/daemon-row"
import { MoveHome, type HomeIs } from "../../../settings/move-home"
import { SECRETS_HERE, TENDS_OWN, type Place, type SecretsOn } from "../../../settings/declared"
import { only, useDeclared, type DeclaredState, type WriteSetting } from "../../../settings/use-declared"
import { useGardenSettings } from "../../../settings/readers"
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
import { foldersOnMachine, FOLDERS_NOWHERE, type FolderPlace } from "../../../kit/folder-picker"
import type { LinkingPlace } from "../../../settings/linked-machines"
import { useEvery } from "../../../kit/timers"
import { useMachineLinks, type MachineLinks } from "../../../use-machine-links"
import { ThisPhoneSection } from "../../../phone/this-phone"
import { useScroll, type Scroll } from "../../../transcript/scroll"
import { useReach, type ThisPhone } from "../../../kit/offered"
import { machineSignInCalls } from "../../../reach/sign-in"
import { useReadersAsking, type FirstSection, type NamedSection } from "../../settings-port"
import { askOf } from "../../acts"
import { answersOn } from "../../../answers"
import { GardenSettingsAt, SettingGroups } from "../gardensettings/gardensettings"
import type { SettingsAt } from "../settingrow/settingrow"
import { gardenPlaces, placeCallsOn } from "./places"

export type { FirstSection } from "../../settings-port"

type Section = { readonly words: string; readonly icon: IconName }

const SECTIONS: Readonly<Record<NamedSection, Section>> = {
  signins: { words: "Sign-ins", icon: "person" },
  secrets: { words: "Secrets", icon: "key" },
  gardens: { words: "Gardens", icon: "sprout" },
  machines: { words: "Machines", icon: "machine" },
  phone: { words: "Phone", icon: "phone" },
  look: { words: "Look and keys", icon: "keyboard" },
  updates: { words: "Updates", icon: "download" },
}

const ORDER: readonly NamedSection[] = ["signins", "secrets", "gardens", "machines", "phone", "look", "updates"]

const isNamed = (first: FirstSection): first is NamedSection => Object.hasOwn(SECTIONS, first)

const sectionOf = (first: FirstSection): NamedSection => (isNamed(first) ? first : "gardens")

const heldAtOpen = (first: FirstSection): NamedSection | null => (sectionOf(first) === ORDER[0] ? null : sectionOf(first))

const homeMachineOf = (home: HomeIs, here: string): string => {
  if (home.kind === "elsewhere") return home.on
  return home.kind === "moving" || home.kind === "took" ? home.from : here
}

const gardenOf = (first: FirstSection, home: TendyId): TendyId => (isNamed(first) ? home : first)

const shownOf = (section: NamedSection, garden: TendyId, home: TendyId): FirstSection => (section === "gardens" && garden !== home ? garden : section)

const sectionAt = (page: HTMLElement, section: NamedSection): HTMLElement | null => page.querySelector<HTMLElement>(`[data-settings-section="${section}"]`)

const HEADING_BAND_PX = 48

const namedOf = (section: HTMLElement | undefined): NamedSection | null => ORDER.find((kind) => kind === section?.dataset["settingsSection"]) ?? null

const inView = (scroll: Scroll, page: HTMLElement): NamedSection | null => {
  const drawn = [...page.querySelectorAll<HTMLElement>("[data-settings-section]")]
  const at = scroll.position(page)
  if (at >= scroll.end(page)) return namedOf(drawn.at(-1))
  return namedOf(drawn.filter((section) => scroll.box(section, page).y <= at + HEADING_BAND_PX).at(-1))
}

const ALWAYS = (): boolean => true

const isSecret = (listed: ListedSetting): boolean => listed.setting.control.kind === "secret"

const THIS_MACHINE = "This machine"


const movesHere = (home: HomeIs, here: string): boolean => home.kind === "elsewhere" || ((home.kind === "moving" || home.kind === "took") && home.to === here)

const UNHEARD: DaemonFacts = { entry: null, atWork: { continues: [], waits: [], judging: 0 }, home: { kind: "unheard" } }

const MACHINE: From = { kind: "machine" }

type AskedOn = { readonly mcpProxy: McpProxyPlace; readonly yourFolder: YourFolderPlace; readonly folders: FolderPlace }

const ASKED_NOWHERE: AskedOn = { mcpProxy: { kind: "none" }, yourFolder: { kind: "none" }, folders: FOLDERS_NOWHERE }

const MACHINES_PICK_NONE: ReadMachinePicks = async () => ({ kind: "refused", why: "a machine's own settings pick no model" })

const MACHINES_REVIEW_NONE: Place["reviewer"] = { served: async () => ({ kind: "refused", why: "a machine's own settings start no reviewer" }), keep: async () => {}, startsOn: async () => ({ kind: "unheard" }) }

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
      {none ? null : <SettingGroups settings={declared} place={place} tendIs={THIS_MACHINE} />}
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
        <SettingGroups settings={settings} place={place} tendIs={`Settings on ${machine.label}`} />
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
  const placeOf = (name: string, asked: AskedOn, words: SecretWords, secretsOn: SecretsOn, linking: LinkingPlace): Place => ({ here: MACHINE, name, marks: "machine", importsRules: false, nameOf: (at) => at, secrets: words, secretsOn, machines, roles: [], mapRoles: [], gardens: [], now, viewer, recents, readPicks: MACHINES_PICK_NONE, hosts, linking, programsOn: programsOnMachine, readCarried, readStarts, reviewer: MACHINES_REVIEW_NONE, ...asked })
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

type SettingsProps = Parameters<typeof EverySetting>[0]

export function SettingsPage(props: SettingsProps) {
  const held = useReach().settings
  return held.kind === "every" ? <EverySetting {...props} /> : <OwnSettings title={props.title} phone={held.phone} />
}

function OwnSettings({ title, phone }: { readonly title: string; readonly phone: ThisPhone }) {
  const heading = useId()
  return (
    <SettingsFrame title={title} rail={null} watch={null}>
      <div data-settings-section="phone" className="flex min-w-0 flex-col gap-2">
        <GroupHeading id={heading}>{phone.words.title}</GroupHeading>
        <SettingsCard>
          <ThisPhoneSection phone={phone} />
        </SettingsCard>
      </div>
    </SettingsFrame>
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
  readonly reviewers: ReactNode
}) {
  const [opened] = useState(() => gardenOf(first, home))
  const reported = useRef<FirstSection>(first)
  const scroll = useScroll()
  const pageRef = useRef<HTMLDivElement | null>(null)
  const report = (shown: FirstSection): void => {
    if (reported.current === shown) return
    reported.current = shown
    onShown(shown)
  }
  const linked = machines.filter((machine) => machine.value !== here)
  const sections = ORDER.filter((kind) => kind !== "updates" || updates !== null)
  const garden = gardens.find((one) => one.id === opened) ?? null
  const readers = useReadersAsking(useMemo(() => askOf(answersOn(call)), [call]))
  const calls = useMemo(() => placeCallsOn(call, here), [call, here])
  const homeHere = (here === null ? UNHEARD : (daemons.get(here) ?? UNHEARD)).home
  const homeOn = placeWordsOf(homeMachineOf(homeHere, here ?? DIALING_MACHINE))
  const thisMachine = machines.find((machine) => machine.value === here) ?? null
  const everyMachine = thisMachine === null ? linked : [thisMachine, ...linked]
  const places = gardenPlaces(calls, { home, homeOn, gardens, secrets, machines, roles, mapRoles, now, viewer }, readers)
  const settingsAt: SettingsAt = { readers, places, moved: call, here: null }
  const homeAt = places.atOf(home)
  const homeSettings = useGardenSettings(readers, homeAt, call)
  const giveSecret = async (setting: Setting, value: string | null): Promise<boolean> => {
    readers.note(home, setting.id, null)
    const why = noticeOf(await call("settings.secret", { id: setting.id, value }))
    if (why !== null) readers.note(home, setting.id, { words: why, tone: "error" })
    await readers.read(homeAt)
    return why === null
  }
  const drawnOf = (kind: NamedSection): ReactNode => {
    if (kind === "signins")
      return everyMachine.map((machine) => (
        <Group key={machine.value} name={`Accounts on ${machine.label}`}>
          <Accounts call={call} machine={machine.value} where={machine.value === here ? { kind: "here" } : { kind: "away", name: machine.label }} now={now} viewer={viewer} />
        </Group>
      ))
    if (kind === "secrets") return <Secrets settings={{ ...only(homeSettings, isSecret), giveSecret }} place={places.placeOf(home)} />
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
    if (kind === "look")
      return (
        <>
          <SettingsCard>
            <AppearanceSection appearance={appearance} />
          </SettingsCard>
          <KeyboardSection overlay={overlay} />
          {onKit === null ? null : (
            <p className="m-0">
              <Press kind="quiet" icon="shapes" onClick={onKit}>
                Every part of the kit
              </Press>
            </p>
          )}
        </>
      )
    if (kind === "updates") return updates === null ? null : <SettingsCard><UpdateSettings port={updates} /></SettingsCard>
    return (
      <>
        <div className="flex min-w-0 flex-col gap-4">
          {heard === null ? null : (
            <p role="status" className="m-0">
              <LastHeard words={heard} className="" />
            </p>
          )}
          <GardenSettingsAt at={settingsAt} garden={home} shows="all" />
          <Group name="Safety's reviewers">{reviewers}</Group>
        </div>
        {garden === null ? null : <GardenSettingsAt key={garden.id} at={settingsAt} garden={garden.id} shows="set here" />}
      </>
    )
  }
  const held = useRef<NamedSection | null>(heldAtOpen(first))
  const reveal = useCallback((): void => {
    const page = pageRef.current
    const section = page === null || held.current === null ? null : sectionAt(page, held.current)
    if (section !== null) scroll.reveal(section)
  }, [scroll])
  useLayoutEffect(() => {
    const measure = pageRef.current?.querySelector<HTMLElement>("[data-settings-measure]") ?? null
    reveal()
    return measure === null ? undefined : scroll.resized(measure, reveal)
  }, [reveal, scroll])
  const goTo = (kind: NamedSection): void => {
    held.current = kind
    reveal()
    report(shownOf(kind, opened, home))
  }
  const scrolled = (): void => {
    const page = pageRef.current
    const kind = page === null ? null : inView(scroll, page)
    if (kind !== null) report(shownOf(kind, opened, home))
  }
  const watch: Watch = { page: pageRef, onScroll: scrolled, onTouched: () => void (held.current = null) }
  return (
    <SettingsFrame title={title} rail={<Rail sections={sections} onGo={goTo} />} watch={watch}>
      <div className="flex min-w-0 flex-col gap-8">
        {sections.map((kind) => (
          <SettingsSection key={kind} kind={kind}>
            {drawnOf(kind)}
          </SettingsSection>
        ))}
      </div>
    </SettingsFrame>
  )
}

function Secrets({ settings, place }: { readonly settings: DeclaredState; readonly place: Place }) {
  if (settings.listing.kind === "read" && settings.listing.listed.length === 0)
    return (
      <p role="status" className="m-0 break-words text-meta text-muted">
        Nothing declares a secret.
      </p>
    )
  return <SettingGroups settings={settings} place={place} tendIs={TENDS_OWN} />
}

function SettingsSection({ kind, children }: { readonly kind: NamedSection; readonly children: ReactNode }) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} data-settings-section={kind} className="flex min-w-0 scroll-mt-2 flex-col gap-4">
      <h2 id={heading} className="m-0 text-eyebrow uppercase text-faint">
        {SECTIONS[kind].words}
      </h2>
      {children}
    </section>
  )
}

function Rail({ sections, onGo }: { readonly sections: readonly NamedSection[]; readonly onGo: (kind: NamedSection) => void }) {
  return (
    <nav aria-label="Settings sections" className="min-w-0 @min-[720px]/settings:sticky @min-[720px]/settings:top-0 @min-[720px]/settings:w-44 @min-[720px]/settings:flex-none">
      <ul className="m-0 flex list-none flex-wrap gap-1 p-0 @min-[720px]/settings:flex-col">
        {sections.map((kind) => (
          <li key={kind} className="min-w-0">
            <button type="button" className={cx(pressClass("ghost"), "@min-[720px]/settings:w-full")} onClick={() => onGo(kind)}>
              <Icon name={SECTIONS[kind].icon} size={14} />
              {SECTIONS[kind].words}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  )
}

type Watch = { readonly page: Ref<HTMLDivElement>; readonly onScroll: () => void; readonly onTouched: () => void }

export function SettingsFrame({ title, rail, watch, children }: { readonly title: string; readonly rail: ReactNode; readonly watch: Watch | null; readonly children: ReactNode }) {
  const touched = watch?.onTouched
  return (
    <div ref={watch?.page} data-settings="" className="relative min-h-0 w-full flex-1 overflow-y-auto px-5 py-6 @container/settings" onScroll={watch?.onScroll} onWheel={touched} onTouchStart={touched} onPointerDown={touched} onKeyDown={touched}>
      <div className="flex w-full flex-col gap-4 @min-[720px]/settings:flex-row @min-[720px]/settings:items-start @min-[720px]/settings:gap-8">
        {rail}
        <div data-settings-measure="" className="flex min-w-0 flex-1 flex-col gap-4 @min-[780px]/settings:max-w-[780px]">
          <PageHead title={title} />
          {children}
        </div>
      </div>
    </div>
  )
}
