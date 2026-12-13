import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react"

import type { Part } from "../../../../../../packages/kit/src/index"
import { GardensSection } from "../../../../../../packages/kit/src/parts/gardenssection/gardenssection"
import { LookSection } from "../../../../../../packages/kit/src/parts/looksection/looksection"
import { MachinesSection } from "../../../../../../packages/kit/src/parts/machinessection/machinessection"
import { PhoneSection } from "../../../../../../packages/kit/src/parts/phonesection/phonesection"
import { SecretsSection } from "../../../../../../packages/kit/src/parts/secretssection/secretssection"
import { SettingsPage } from "../../../../../../packages/kit/src/parts/settingspage/settingspage"
import { SignInsSection } from "../../../../../../packages/kit/src/parts/signinssection/signinssection"
import { UpdatesSection } from "../../../../../../packages/kit/src/parts/updatessection/updatessection"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { cx, Icon, type IconName } from "../../../kit/icons"
import { useReach, type ThisPhone } from "../../../kit/offered"
import { NAV_GLYPH, navGround, navRowClass } from "../../../kit/primitives"
import { useShowsMore } from "../../../kit/shows-more"
import { ThisPhoneSection } from "../../../phone/this-phone"
import { Eyebrow, GROUP, GROUPS, SettingsCard } from "../../../settings/group"
import { useScroll, type RevealWay, type Scroll } from "../../../transcript/scroll"
import { isNamed, openedFor, useSettingsPort, type FirstSection, type NamedSection } from "../../settings-port"
import { drawn, type Given } from "../drawing"
import { FromLive } from "../settingrow/settingrow"
import { Elsewhere } from "../settings/opened"

type Section = { readonly part: Part; readonly kind: NamedSection; readonly words: string; readonly icon: IconName }

const SECTIONS: readonly Section[] = [
  { part: SignInsSection, kind: "signins", words: "Sign-ins", icon: "person" },
  { part: SecretsSection, kind: "secrets", words: "Secrets", icon: "key" },
  { part: GardensSection, kind: "gardens", words: "Gardens", icon: "sprout" },
  { part: MachinesSection, kind: "machines", words: "Machines", icon: "monitor" },
  { part: PhoneSection, kind: "phone", words: "Phone", icon: "phone" },
  { part: LookSection, kind: "look", words: "Look and keys", icon: "eye" },
  { part: UpdatesSection, kind: "updates", words: "Updates", icon: "download" },
]

const SECTION_KINDS: readonly NamedSection[] = SECTIONS.map((section) => section.kind)

const sectionNamed = (kind: NamedSection): Section => SECTIONS.find((section) => section.kind === kind)!

const SETTINGS_TITLE = "Settings"

const SETTINGS_SUB = "Tendies change these for you. Anything here you can also change by hand."

const sectionOf = (first: FirstSection): NamedSection => (isNamed(first) ? first : "gardens")

const heldAtOpen = (first: FirstSection): NamedSection | null => (sectionOf(first) === SECTION_KINDS[0] ? null : sectionOf(first))

const shownOf = (section: NamedSection, garden: TendyId, home: TendyId): FirstSection => (section === "gardens" && garden !== home ? garden : section)

const sectionAt = (page: HTMLElement, section: NamedSection): HTMLElement | null => page.querySelector<HTMLElement>(`[data-settings-section="${section}"]`)

const HEADING_BAND_PX = 96

const namedOf = (section: HTMLElement | undefined): NamedSection | null => SECTION_KINDS.find((kind) => kind === section?.dataset["settingsSection"]) ?? null

const inView = (scroll: Scroll, page: HTMLElement): NamedSection | null => {
  const drawn = [...page.querySelectorAll<HTMLElement>("[data-settings-section]")]
  const at = scroll.position(page)
  if (at >= scroll.end(page)) return namedOf(drawn.at(-1))
  return namedOf(drawn.filter((section) => scroll.box(section, page).y <= at + HEADING_BAND_PX).at(-1))
}

const LANDS = "scroll-mt-6 @max-[720px]/settings:scroll-mt-16 @max-[720px]/settings:touch:scroll-mt-19"

const RAIL_COLUMN = "contents @min-[720px]/settings:block @min-[720px]/settings:border-r @min-[720px]/settings:border-line @min-[720px]/settings:pr-2 [grid-area:rail]"

const RAIL = cx(
  "sticky -top-6 z-[1] -mx-5 bg-ground px-5 py-1.5 [grid-area:rail]",
  "@min-[720px]/settings:top-0 @min-[720px]/settings:mx-0 @min-[720px]/settings:bg-transparent @min-[720px]/settings:p-0",
)

const RAIL_ROWS = "m-0 -mx-2 flex list-none gap-px overflow-x-auto scroll-px-8 px-0 py-0.5 shows-more-x [scrollbar-width:none] touch:-mx-3 @min-[720px]/settings:mx-0 @min-[720px]/settings:flex-col @min-[720px]/settings:overflow-visible @min-[720px]/settings:py-0"

const FRAMED = cx(
  "grid grid-cols-[minmax(0,1fr)] gap-y-4 [grid-template-areas:'head'_'rail'_'body']",
  "@min-[720px]/settings:grid-cols-[11rem_minmax(0,1fr)] @min-[720px]/settings:grid-rows-[auto_1fr] @min-[720px]/settings:gap-x-8 @min-[720px]/settings:[grid-template-areas:'rail_head'_'rail_body']",
)

const MEASURE = "min-w-0 @min-[780px]/settings:max-w-[780px]"

export function SettingsSection({ kind, named, note, children }: { readonly kind: NamedSection; readonly named: "seen" | "unseen"; readonly note: string | null; readonly children: ReactNode }) {
  const heading = useId()
  return (
    <section aria-labelledby={heading} data-settings-section={kind} className={cx("flex min-w-0 flex-col gap-1.5", LANDS)}>
      {named === "seen" ? (
        <Eyebrow level="h2" voice="eyebrow" id={heading} name={sectionNamed(kind).words} note={note} press={null} />
      ) : (
        <h2 id={heading} className="sr-only">
          {sectionNamed(kind).words}
        </h2>
      )}
      <div className={GROUPS}>{children}</div>
    </section>
  )
}

function Rail({ sections, current, onGo }: { readonly sections: readonly NamedSection[]; readonly current: NamedSection; readonly onGo: (kind: NamedSection) => void }) {
  const scroll = useScroll()
  const row = useShowsMore<HTMLUListElement>()
  useLayoutEffect(() => {
    const list = row.seen.current
    const press = list?.querySelector<HTMLElement>("[aria-current]") ?? null
    if (list !== null && press !== null) scroll.revealAcross(press, list)
  }, [current, scroll, row.seen])
  return (
    <div className={RAIL_COLUMN}>
    <nav aria-label="Settings sections" className={RAIL}>
      <ul ref={row.ref} className={RAIL_ROWS}>
        {sections.map((kind) => (
          <li key={kind} className="flex-none">
            <button type="button" aria-current={kind === current ? "location" : undefined} className={cx(navRowClass("page"), navGround("page", kind === current))} onClick={() => onGo(kind)}>
              <Icon name={sectionNamed(kind).icon} size={NAV_GLYPH} />
              {sectionNamed(kind).words}
            </button>
          </li>
        ))}
      </ul>
    </nav>
    </div>
  )
}

type Watch = { readonly page: Ref<HTMLDivElement>; readonly onScroll: () => void; readonly onTouched: () => void }

function SettingsHead({ title, sub }: { readonly title: string; readonly sub: string | null }) {
  return (
    <header className="flex min-w-0 flex-col gap-1">
      <h1 className="m-0 min-w-0 text-page-heading font-semibold text-ink [overflow-wrap:anywhere]">{title}</h1>
      {sub === null ? null : <p className="m-0 text-meta text-muted">{sub}</p>}
    </header>
  )
}

function SettingsFrame({ title, sub, rail, watch, children }: { readonly title: string; readonly sub: string | null; readonly rail: ReactNode; readonly watch: Watch | null; readonly children: ReactNode }) {
  const touched = watch?.onTouched
  return (
    <div ref={watch?.page} data-settings="" className="relative min-h-0 w-full flex-1 overflow-y-auto px-5 py-6 @container/settings" onScroll={watch?.onScroll} onWheel={touched} onTouchStart={touched} onPointerDown={touched} onKeyDown={touched}>
      <div data-settings-top="" className={cx("scroll-mt-6", rail === null ? "flex flex-col gap-4" : FRAMED)}>
        <div className={cx(MEASURE, "[grid-area:head]")}>
          <SettingsHead title={title} sub={sub} />
        </div>
        {rail}
        <div data-settings-measure="" className={cx(MEASURE, "flex flex-col gap-4 [grid-area:body]")}>
          {children}
        </div>
      </div>
    </div>
  )
}

function OwnSettings({ title, phone }: { readonly title: string; readonly phone: ThisPhone }) {
  const heading = useId()
  return (
    <SettingsFrame title={title} sub={null} rail={null} watch={null}>
      <div data-settings-section="phone" className={GROUP}>
        <Eyebrow level="h3" voice="sub" id={heading} name={phone.words.title} note={null} press={null} />
        <SettingsCard>
          <ThisPhoneSection phone={phone} />
        </SettingsCard>
      </div>
    </SettingsFrame>
  )
}

function SectionedPage({ title, kinds, first, home, onShown, children }: {
  readonly title: string
  readonly kinds: readonly NamedSection[]
  readonly first: FirstSection
  readonly home: TendyId
  readonly onShown: (shown: FirstSection) => void
  readonly children: ReactNode
}) {
  const [opened] = useState(() => openedFor(first) ?? home)
  const reported = useRef<FirstSection>(first)
  const scroll = useScroll()
  const pageRef = useRef<HTMLDivElement | null>(null)
  const report = (shown: FirstSection): void => {
    if (reported.current === shown) return
    reported.current = shown
    onShown(shown)
  }
  const held = useRef<NamedSection | null>(heldAtOpen(first))
  const top = kinds[0]
  const [current, setCurrent] = useState<NamedSection>(() => sectionOf(first))
  const reveal = useCallback(
    (way: RevealWay): void => {
      const page = pageRef.current
      const section = page === null || held.current === null ? null : held.current === top ? page.querySelector<HTMLElement>("[data-settings-top]") : sectionAt(page, held.current)
      if (section !== null) scroll.reveal(section, way)
    },
    [scroll, top],
  )
  useLayoutEffect(() => {
    const measure = pageRef.current?.querySelector<HTMLElement>("[data-settings-measure]") ?? null
    const hold = (): void => reveal("jump")
    hold()
    return measure === null ? undefined : scroll.resized(measure, hold)
  }, [reveal, scroll])
  const goTo = (kind: NamedSection): void => {
    held.current = kind
    setCurrent(kind)
    reveal("glide")
    report(shownOf(kind, opened, home))
  }
  const scrolled = (): void => {
    const page = pageRef.current
    const kind = page === null ? null : inView(scroll, page)
    if (kind === null) return
    if (held.current === null) setCurrent(kind)
    report(shownOf(kind, opened, home))
  }
  const watch: Watch = { page: pageRef, onScroll: scrolled, onTouched: () => void (held.current = null) }
  return (
    <SettingsFrame title={title} sub={SETTINGS_SUB} rail={<Rail sections={kinds} current={current} onGo={goTo} />} watch={watch}>
      <div className={GROUPS}>{children}</div>
    </SettingsFrame>
  )
}

function PageOf({ kinds, children }: { readonly kinds: readonly NamedSection[]; readonly children: ReactNode }) {
  const port = useSettingsPort()
  const reach = useReach().settings
  if (port.kind === "none") return <Elsewhere />
  if (reach.kind === "own") return <OwnSettings title={SETTINGS_TITLE} phone={reach.phone} />
  const shown = kinds.filter((kind) => kind !== "updates" || port.updates !== null)
  if (shown.length < 2)
    return (
      <SettingsFrame title={SETTINGS_TITLE} sub={SETTINGS_SUB} rail={null} watch={null}>
        {children}
      </SettingsFrame>
    )
  return (
    <FromLive>
      {(at) => (
        <SectionedPage title={SETTINGS_TITLE} kinds={shown} first={port.opensAt} home={at.facts.home} onShown={port.onShown}>
          {children}
        </SectionedPage>
      )}
    </FromLive>
  )
}

const kindsIn = (children: readonly unknown[], kept: Given<typeof SettingsPage.props>["kept"]): readonly NamedSection[] => [
  ...new Set(children.flatMap((child) => SECTIONS.filter((section) => kept([child], section.part).length > 0).map((section) => section.kind))),
]

export const DrawnSettingsPage = drawn(SettingsPage, ({ props, held, kept }) => <PageOf kinds={kindsIn(props.children, kept)}>{held(props.children)}</PageOf>)
