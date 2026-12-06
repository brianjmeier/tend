import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from "react"

import type { Call } from "../../../../../../packages/client/src/index"
import type { ListedSetting, TendyId } from "../../../../../../packages/protocol/src/index"
import type { ViewerClock } from "../../../transcript/turn-time"
import { LastHeard } from "../../../kit/heard"
import { cx, Icon, type IconName } from "../../../kit/icons"
import { Press, pressClass } from "../../../kit/primitives"
import { PageHead } from "../head/head"
import { Group, GroupHeading, SettingsCard } from "../../../settings/group"
import { accountCalls, AccountsSection, type AccountsWhere } from "./accounts"
import type { Appearances } from "../../../settings/appearance"
import { AppearanceSection } from "./appearance-section"
import type { DaemonFacts } from "../../../settings/daemon-row"
import { TENDS_OWN } from "../../../settings/declared"
import { only, secretKept, type DeclaredState } from "../../../settings/use-declared"
import { useGardenSettings } from "../../../settings/readers"
import type { RowAt } from "../../../settings/row-at"
import { KeyboardSection } from "../../../settings/keyboard-section"
import { UpdateSettings } from "../../../updates/update-settings"
import type { UpdatesPort } from "../../../updates/updates"
import type { OverlaySwitch } from "../../../overlay/switch"
import { PhoneSection, phoneCalls } from "../../../settings/phone-section"
import { useWords } from "../../../transcript/markdown"
import { ThisPhoneSection } from "../../../phone/this-phone"
import { useScroll, type Scroll } from "../../../transcript/scroll"
import { useReach, type ThisPhone } from "../../../kit/offered"
import type { FirstSection, NamedSection } from "../../settings-port"
import { GardenSettingsAt, plainIn, SettingGroups } from "../gardensettings/gardensettings"
import { MachinesSection } from "./machines"
import type { SettingsAt } from "../settingrow/settingrow"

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

const isSecret = (listed: ListedSetting): boolean => listed.setting.control.kind === "secret"

function Accounts({ call, machine, where, now, viewer }: { readonly call: Call; readonly machine: string; readonly where: AccountsWhere; readonly now: number; readonly viewer: ViewerClock }) {
  const calls = useMemo(() => accountCalls(call, machine), [call, machine])
  return <AccountsSection calls={calls} machine={machine} where={where} now={now} viewer={viewer} />
}

function Phone({ call, machine, now }: { readonly call: Call; readonly machine: string; readonly now: number }) {
  const { copy } = useWords()
  const calls = useMemo(() => phoneCalls(call, machine, copy), [call, machine, copy])
  return <PhoneSection calls={calls} machine={machine} now={now} />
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
  const { home, gardens, secrets, machines, now, viewer } = at.facts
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
  const thisMachine = machines.find((machine) => machine.value === here) ?? null
  const everyMachine = thisMachine === null ? linked : [thisMachine, ...linked]
  const homeSecrets = only(useGardenSettings(at.readers, at.places.atOf(home), at.moved, secretKept(call)), isSecret)
  const drawnOf = (kind: NamedSection): ReactNode => {
    if (kind === "signins")
      return everyMachine.map((machine) => (
        <Group key={machine.value} name={`Accounts on ${machine.label}`}>
          <Accounts call={call} machine={machine.value} where={machine.value === here ? { kind: "here" } : { kind: "away", name: machine.label }} now={now} viewer={viewer} />
        </Group>
      ))
    if (kind === "secrets") return <Secrets settings={homeSecrets} at={at.places.rowAtOf(home)} />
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
          <GardenSettingsAt at={at} garden={home} shows="all" />
          <Group name="Safety's reviewers">{reviewers}</Group>
        </div>
        {garden === null ? null : <GardenSettingsAt key={garden.id} at={at} garden={garden.id} shows="set here" />}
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

function Secrets({ settings, at }: { readonly settings: DeclaredState; readonly at: RowAt }) {
  if (settings.listing.kind === "read" && settings.listing.listed.length === 0)
    return (
      <p role="status" className="m-0 break-words text-meta text-muted">
        Nothing declares a secret.
      </p>
    )
  return <SettingGroups settings={settings} name={at.name} tendIs={TENDS_OWN} row={plainIn(settings, at)} />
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
