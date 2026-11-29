import { createElement } from "react"
import { createRoot } from "react-dom/client"

import { answered, fakeClient } from "../../../../packages/client/src/fake"
import { AskId, RegionId, TendyId, type LiveLine, type TranscriptRow } from "../../../../packages/protocol/src/index"
import type { Data } from "../../../../packages/view/src/index"
import { FIXTURE_NOW, fixture, fixtureBodies, type FixtureBody } from "../../../../packages/view/src/fake"
import { phoneWordsFor } from "../../../../packages/view/src/phone-line"
import { manualClock, seqIds } from "../../../../packages/world/src/fake"
import { GardenApp, HOME_OPENING } from "../../../../apps/app/src/garden-app"
import { openingOf, type Opening } from "../../../../apps/app/src/shell/tabs"
import { NO_ALERTS } from "../../../../apps/app/src/asks/alerts"
import { browserScroll, browserVisibility } from "../../../../apps/app/src/browser-window"
import { seenKey } from "../../../../apps/app/src/descriptions/seen-key"
import { revealInBrowser } from "../../../../apps/app/src/files/downloads"
import { relayReach, WINDOW_REACH, type GardenReach } from "../../../../apps/app/src/kit/offered"
import { screensOf, type ScreenWindow } from "../../../../apps/app/src/screen/screen"
import type { Face } from "../../../../apps/app/src/settings/appearance"
import { fakeStored } from "../../../../apps/app/src/stored/fake"
import { pickingNothing } from "../../../../apps/app/test-support/files"
import { answersBodies } from "../../../../apps/app/test-support/pages"
import { memoryNotes } from "../../../../apps/app/test-support/starts"

export type Sized = (width: number, height: number) => Promise<unknown>

export type Noted = (line: string) => void

export type Checked = { readonly rule: string; readonly seen: string; readonly found: readonly string[] }

type Named = { readonly name: string; readonly width: number; readonly height: number; readonly touch: boolean; readonly reach: GardenReach; readonly opens: "garden" | "list" }

const THROUGH_A_RELAY = relayReach({ name: "Fern's phone", relay: "https://relay.invalid", words: phoneWordsFor("phone"), forget: async () => {} })

const SIZES: readonly Named[] = [
  { name: "a 1440 by 900 window", width: 1440, height: 900, touch: false, reach: WINDOW_REACH, opens: "garden" },
  { name: "a 900 by 700 window", width: 900, height: 700, touch: false, reach: WINDOW_REACH, opens: "garden" },
  { name: "a 380 by 820 phone", width: 380, height: 820, touch: true, reach: THROUGH_A_RELAY, opens: "list" },
]

const FACES: readonly Face[] = ["light", "dark"]

const WAIT_MS = 4_000

const QUIET_MS = 120

const RENDERED_MS = 1_000

const STEPS = 6

const OUTLINE_PX = 4

const MARGIN_PX = 44

const LEEWAY_PX = 1

const MOSS = TendyId.spelled("t-moss")

const RULES = {
  inside: "the bubble and the Tendy lie inside the pane at every step of the bubble, folded, the composer alone, reading size and the whole pane",
  steps: "every press of the bubble's step changes its size",
  head: "the bubble's head and its composer are wholly in view at every step",
  ask: "an ask's card, alone on a canvas and with other cards, is as wide as the column's measure and never narrower than its words need",
  apart: "the zoom corner, the arrows, the Tendy and the open bubble do not overlap one another",
  outline: "a changed card's outline is its card's box",
  home: "Home's bubble stands below Home's head strip and its row of presses at every step",
  arrow: "a press on an arrow to a changed drawing or to a question lands its card inside the open part with the margin",
} as const

type Rule = keyof typeof RULES

type Box = { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

type Finding = { readonly rule: Rule; readonly said: string }

type Into = { readonly kind: "home" } | { readonly kind: "garden"; readonly tendy: TendyId }

type Scene = { readonly name: string; readonly into: Into; readonly data: Data; readonly bodies: readonly FixtureBody[]; readonly seen: readonly TendyId[] }

const TALKED: readonly TranscriptRow[] = Array.from({ length: 40 }, (_, n): TranscriptRow =>
  n % 2 === 0 ? { kind: "person", words: `Message ${n}: water the bed by the pond and say what you moved.`, id: null, files: [], how: { kind: "typed" } } : { kind: "agent", words: `I moved the seedlings in row ${n} to the shade, watered the bed and put the labels back in their order.`, ended: { kind: "whole" } },
)

const TALKING: LiveLine = { kind: "stand", epoch: "e-laid", n: TALKED.length, page: { rows: TALKED.map((row, n) => ({ n, at: "2026-11-11T11:30:00.000Z", row })), older: null, newer: null }, open: [], queued: [] }

const POND_NOTES = `# Pond notes\n\n${Array.from({ length: 60 }, (_, n) => `Bed ${n} by the pond wants water before noon.`).join("\n\n")}`

const bodiesWithTallNotes = (): readonly FixtureBody[] => fixtureBodies().map((one) => (one.tendy === MOSS ? { ...one, body: { kind: "markdown", markdown: POND_NOTES } } : one))

const mossWithCards = (): Data => {
  const given = fixture()
  const notes = fixtureBodies().find((one) => one.tendy === MOSS)!
  return {
    ...given,
    asks: [...given.asks, { ...given.asks[0]!, id: AskId.spelled("ask-moss"), from: MOSS }],
    drawn: [...given.drawn, { by: MOSS, region: RegionId.spelled("canvas"), view: { kind: "page", tendy: MOSS, page: notes.page }, made: { kind: "tendy", tendy: MOSS }, at: "2026-11-11T11:19:00.000Z" }],
  }
}

const mossAskingAlone = (): Data => {
  const given = fixture()
  return { ...given, asks: [{ ...given.asks[0]!, id: AskId.spelled("ask-moss"), from: MOSS }], drawn: given.drawn.filter((one) => one.by !== MOSS) }
}

const SCENES: readonly Scene[] = [
  { name: "Moss's garden, an ask beside a tall page and a plan", into: { kind: "garden", tendy: MOSS }, data: mossWithCards(), bodies: bodiesWithTallNotes(), seen: [MOSS] },
  { name: "Moss's garden, an ask alone on the canvas", into: { kind: "garden", tendy: MOSS }, data: mossAskingAlone(), bodies: fixtureBodies(), seen: [] },
  { name: "Home", into: { kind: "home" }, data: fixture(), bodies: fixtureBodies(), seen: [] },
]

const task = (): Promise<void> =>
  new Promise((resolve) => {
    const channel = new MessageChannel()
    channel.port1.onmessage = () => resolve()
    channel.port2.postMessage(null)
  })

const rendered = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, RENDERED_MS))

const until = async (done: () => boolean, ends: number): Promise<boolean> => {
  if (done()) return true
  if (performance.now() > ends) return false
  await task()
  return until(done, ends)
}

const quiet = async (read: () => string, last: string, since: number, ends: number): Promise<void> => {
  const now = performance.now()
  if (now - since >= QUIET_MS || now > ends) return
  await task()
  const next = read()
  return quiet(read, next, next === last ? since : performance.now(), ends)
}

const settledOn = (holder: HTMLElement): Promise<void> => {
  const read = (): string => [...holder.querySelectorAll<HTMLElement>("[data-bubble], [data-tendy-press], [data-compass], [data-card], [data-ask], [data-board-column]")].map((one) => JSON.stringify(boxOf(one))).join()
  return quiet(read, read(), performance.now(), performance.now() + WAIT_MS)
}

const boxOf = (element: Element): Box => {
  const rect = element.getBoundingClientRect()
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
}

const said = (box: Box): string => `${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)}`

const sizeOf = (box: Box): string => `${Math.round(box.right - box.left)}x${Math.round(box.bottom - box.top)}`

const within = (box: Box, edge: Box): boolean => box.left >= edge.left - LEEWAY_PX && box.top >= edge.top - LEEWAY_PX && box.right <= edge.right + LEEWAY_PX && box.bottom <= edge.bottom + LEEWAY_PX

const crossing = (one: Box, other: Box): boolean => Math.min(one.right, other.right) - Math.max(one.left, other.left) > LEEWAY_PX && Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > LEEWAY_PX

const areaOf = (box: Box): number => Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top)

const screenOf = (named: Named): ScreenWindow => ({
  measure: () => ({ width: innerWidth, height: innerHeight, touch: named.touch, settled: true, seen: { height: innerHeight, top: 0 } }),
  onChange: (changed) => {
    addEventListener("resize", changed)
    return () => removeEventListener("resize", changed)
  },
  reveal: () => {},
})

const openingInto = (into: Into): Opening => (into.kind === "garden" ? openingOf([{ kind: "tendy", tendy: into.tendy }], { kind: "tendy", tendy: into.tendy }) : HOME_OPENING)

const drawnOn = (scene: Scene, named: Named, face: Face) => {
  document.documentElement.dataset.appearance = face
  const holder = document.createElement("div")
  holder.id = "root"
  document.body.append(holder)
  const screens = screensOf(screenOf(named), document.documentElement)
  const stored = fakeStored()
  scene.seen.forEach((tendy) => void stored.write(seenKey(tendy), {}))
  const stashed = new Map<string, string>()
  const script = {
    "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
    "boards.page": answersBodies(scene.bodies),
    "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
  }
  const client = fakeClient({ live: [TALKING], reachable: true, stream: [scene.data], script })
  const thrown: string[] = []
  const root = createRoot(holder, { onUncaughtError: (error) => void thrown.push(String(error)), onCaughtError: (error) => void thrown.push(String(error)) })
  root.render(
    createElement(GardenApp, {
      stashes: (key) => ({ read: () => stashed.get(key) ?? null, write: (text) => void stashed.set(key, text) }),
      stored,
      starts: memoryNotes().notes,
      client,
      clock: manualClock(FIXTURE_NOW),
      every: () => () => {},
      opening: openingInto(scene.into),
      viewer: { timeZone: "UTC", locale: "en-US" },
      outside: { open: () => {}, copy: async () => {}, file: async () => ({ kind: "opened" as const }) },
      leaves: { random: () => 0, still: () => true },
      appearance: { chosen: () => face, face: () => face, choose: async () => null, watch: () => () => {} },
      ids: seqIds(),
      scroll: browserScroll,
      visibility: browserVisibility,
      files: pickingNothing,
      reveal: revealInBrowser,
      alerts: NO_ALERTS,
      updates: null,
      overlay: null,
      screens,
      reach: named.reach,
    }),
  )
  return {
    holder,
    thrown,
    remove: () => {
      root.unmount()
      screens.stop()
      holder.remove()
      delete document.documentElement.dataset.appearance
    },
  }
}

const paneOf = (holder: HTMLElement): HTMLElement | null => holder.querySelector<HTMLElement>("[data-tendy-press]")?.closest<HTMLElement>('[role="tabpanel"]') ?? null

const openPartOf = (pane: Box, covered: Box | null, foot: readonly Box[]): Box => {
  const under = covered === null ? null : { left: Math.max(pane.left, covered.left), top: Math.max(pane.top, covered.top), right: Math.min(pane.right, covered.right), bottom: Math.min(pane.bottom, covered.bottom) }
  const around: readonly Box[] =
    under === null || areaOf(under) === 0
      ? [pane]
      : [
          { ...pane, right: under.left },
          { ...pane, left: under.right },
          { ...pane, bottom: under.top },
          { ...pane, top: under.bottom },
        ]
  const open = around.reduce((best, one) => (areaOf(one) > areaOf(best) ? one : best))
  const bottom = foot.filter((box) => crossing(box, open)).reduce((least, box) => Math.min(least, box.top), open.bottom)
  return { ...open, bottom }
}

const brokenWords = (box: HTMLElement): readonly string[] => {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
  const broken: string[] = []
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const shown = node.parentElement !== null && node.parentElement.getBoundingClientRect().width > 1
    const text = node.textContent ?? ""
    for (const word of shown ? text.matchAll(/\S+/g) : []) {
      const range = document.createRange()
      range.setStart(node, word.index)
      range.setEnd(node, word.index + word[0].length)
      const lines = new Set([...range.getClientRects()].filter((rect) => rect.width > 0).map((rect) => Math.round(rect.top))).size
      if (lines > 1) broken.push(word[0])
    }
  }
  return broken
}

const outermostIn = (column: HTMLElement, inner: HTMLElement): HTMLElement => {
  const above = inner.parentElement
  if (above === null || above === column || getComputedStyle(above).display === "contents") return inner
  return outermostIn(column, above)
}

const askFound = (holder: HTMLElement, where: string): { readonly asks: number; readonly found: readonly Finding[] } => {
  const column = holder.querySelector<HTMLElement>("[data-board-column]")
  const asks = column === null ? [] : [...column.querySelectorAll<HTMLElement>("[data-ask]")]
  if (column === null || asks.length === 0) return { asks: 0, found: [{ rule: "ask", said: `${where}: no ask's card stood on the canvas` }] }
  const allowed = parseFloat(getComputedStyle(column).maxWidth)
  const measure = Number.isNaN(allowed) ? column.offsetWidth : allowed
  const found = asks.flatMap((ask) => {
    const wide = outermostIn(column, ask).offsetWidth
    const narrow = Math.abs(wide - measure) > LEEWAY_PX ? [{ rule: "ask" as const, said: `${where}: the ask's card is ${wide} px wide where the column's measure is ${Math.round(measure)} px` }] : []
    const broken = brokenWords(ask)
    const cut = broken.length === 0 ? [] : [{ rule: "ask" as const, said: `${where}: the ask's card is ${wide} px wide and breaks ${broken.length} words over lines, first ${JSON.stringify(broken.slice(0, 3))}` }]
    return [...narrow, ...cut]
  })
  return { asks: asks.length, found }
}

const outlineFound = (holder: HTMLElement, where: string): { readonly outlined: number; readonly found: readonly Finding[] } => {
  const column = holder.querySelector<HTMLElement>("[data-board-column]")
  const outlined = column === null ? [] : [...column.querySelectorAll<HTMLElement>("*")].filter((one) => getComputedStyle(one).outlineStyle !== "none" && parseFloat(getComputedStyle(one).outlineWidth) > 0)
  const found = outlined.flatMap((one) => {
    const box = boxOf(one)
    const inside = [...one.children].map(boxOf).filter((child) => areaOf(child) > 0)
    if (inside.length === 0) return []
    const hugged = { left: Math.min(...inside.map((child) => child.left)), top: Math.min(...inside.map((child) => child.top)), right: Math.max(...inside.map((child) => child.right)), bottom: Math.max(...inside.map((child) => child.bottom)) }
    return within(box, hugged) ? [] : [{ rule: "outline" as const, said: `${where}: an outline runs round ${sizeOf(box)} at ${said(box)} while its card is ${sizeOf(hugged)} at ${said(hugged)}` }]
  })
  return { outlined: outlined.length, found }
}

const apartFound = (holder: HTMLElement, where: string): readonly Finding[] => {
  const named = [
    ...[...holder.querySelectorAll<HTMLElement>("[data-zoom]")].map((one) => ({ name: "the zoom corner", box: boxOf(one) })),
    ...[...holder.querySelectorAll<HTMLElement>("[data-compass]")].map((one) => ({ name: `the ${one.dataset.compass} arrow`, box: boxOf(one) })),
    ...[...holder.querySelectorAll<HTMLElement>("[data-tendy-press]")].map((one) => ({ name: "the Tendy", box: boxOf(one) })),
    ...[...holder.querySelectorAll<HTMLElement>("[data-bubble]")].map((one) => ({ name: "the bubble", box: boxOf(one) })),
  ]
  return named.flatMap((one, at) => named.slice(at + 1).filter((other) => crossing(one.box, other.box)).map((other) => ({ rule: "apart" as const, said: `${where}: ${one.name} at ${said(one.box)} overlaps ${other.name} at ${said(other.box)}` })))
}

const placedFound = (holder: HTMLElement, where: string, pane: Box): readonly Finding[] => {
  const tendy = holder.querySelector<HTMLElement>("[data-tendy-press]")
  const bubble = holder.querySelector<HTMLElement>("[data-bubble]")
  const outside = [tendy === null ? null : { name: "the Tendy", box: boxOf(tendy) }, bubble === null ? null : { name: "the bubble", box: boxOf(bubble) }].flatMap((one) => (one === null || within(one.box, pane) ? [] : [{ rule: "inside" as const, said: `${where}: ${one.name} lies at ${said(one.box)}, outside its pane at ${said(pane)}` }]))
  const view = { left: 0, top: 0, right: innerWidth, bottom: innerHeight }
  const head = bubble?.firstElementChild ?? null
  const composer = bubble?.querySelector<HTMLElement>("[data-composer]") ?? null
  const shown =
    bubble === null
      ? []
      : [
          { name: "the bubble's head", part: head },
          { name: "the composer", part: composer },
        ].flatMap(({ name, part }) => {
          if (part === null) return [{ rule: "head" as const, said: `${where}: ${name} was not drawn` }]
          const box = boxOf(part)
          return within(box, view) && within(box, boxOf(bubble)) ? [] : [{ rule: "head" as const, said: `${where}: ${name} lies at ${said(box)}, not wholly in view in a ${innerWidth} by ${innerHeight} window inside the bubble at ${said(boxOf(bubble))}` }]
        })
  return [...outside, ...shown]
}

const homeFound = (holder: HTMLElement, where: string): readonly Finding[] => {
  const bubble = holder.querySelector<HTMLElement>("[data-bubble]")
  const strip = holder.querySelector<HTMLElement>("[data-garden-strip]")
  const presses = [...holder.querySelectorAll<HTMLElement>('[role="tabpanel"] [data-segmented]')].map(boxOf).sort((one, other) => one.top - other.top)[0]
  if (bubble === null || strip === null || presses === undefined) return [{ rule: "home", said: `${where}: Home drew ${bubble === null ? "no bubble" : "a bubble"}, ${strip === null ? "no head strip" : "a head strip"} and ${presses === undefined ? "no row of presses" : "a row of presses"}` }]
  const top = boxOf(bubble).top
  return [
    { name: "Home's head strip", box: boxOf(strip) },
    { name: "Home's row of presses", box: presses },
  ].flatMap((one) => (top >= one.box.bottom - LEEWAY_PX ? [] : [{ rule: "home" as const, said: `${where}: the bubble's top is at y ${Math.round(top)}, above the foot of ${one.name} at y ${Math.round(one.box.bottom)}` }]))
}

const cardsIn = (holder: HTMLElement): readonly { readonly key: string; readonly box: Box }[] =>
  [...holder.querySelectorAll<HTMLElement>("[data-board-column] [data-card]")].map((one) => ({ key: one.dataset.card ?? "", box: boxOf(one) }))

const openOn = (holder: HTMLElement): Box | null => {
  const ground = holder.querySelector<HTMLElement>("[data-conversation]")
  if (ground === null) return null
  const bubble = holder.querySelector<HTMLElement>("[data-bubble]")
  const foot = [...holder.querySelectorAll<HTMLElement>("[data-zoom], [data-tendy-press]")].map(boxOf)
  return openPartOf(boxOf(ground), bubble === null ? null : boxOf(bubble), foot)
}

const AIMED = /changed drawings? (above|below|to the left|to the right)|asks: go to the question|questions (above|below|to the left|to the right) wait on you/

const landsOn = (start: number, end: number, from: number, to: number): boolean => {
  const room = to - from
  const margin = Math.max(OUTLINE_PX, Math.min(MARGIN_PX, (room - (end - start)) / 2))
  const nearest = from + margin
  const farthest = to - margin - (end - start)
  return start >= Math.min(nearest, farthest) - LEEWAY_PX && start <= Math.max(nearest, farthest) + LEEWAY_PX
}

const landed = (box: Box, open: Box): boolean => landsOn(box.left, box.right, open.left, open.right) && landsOn(box.top, box.bottom, open.top, open.bottom)

const openSaid = (open: Box | null): string => (open === null ? ", for the canvas was not drawn" : ` at ${said(open)} with the margin`)

const leftSaid = (left: { readonly key: string; readonly box: Box } | undefined): string => (left === undefined ? "no card was left to bring in" : `${left.key} lies at ${said(left.box)}`)

const arrowsFound = async (holder: HTMLElement, where: string): Promise<{ readonly pressed: number; readonly found: readonly Finding[] }> => {
  const found: Finding[] = []
  const words = [...holder.querySelectorAll<HTMLElement>("[data-compass]")].map((one) => one.getAttribute("aria-label") ?? "").filter((aim) => AIMED.test(aim))
  for (const aim of words) {
    const arrow = [...holder.querySelectorAll<HTMLElement>("[data-compass]")].find((one) => one.getAttribute("aria-label") === aim)
    const before = openOn(holder)
    const was = cardsIn(holder).filter((card) => before === null || !landed(card.box, before)).map((card) => card.key)
    arrow?.click()
    await settledOn(holder)
    const open = openOn(holder)
    const came = cardsIn(holder).filter((card) => was.includes(card.key) && open !== null && landed(card.box, open))
    const left = cardsIn(holder).find((card) => was.includes(card.key))
    if (arrow !== undefined && (open === null || came.length === 0)) found.push({ rule: "arrow", said: `${where}: a press on the arrow "${aim}" landed no card inside the open part${openSaid(open)}; ${leftSaid(left)}` })
  }
  return { pressed: words.length, found }
}

const stepPress = (holder: HTMLElement): HTMLElement | undefined => [...(holder.querySelector("[data-bubble]")?.querySelectorAll<HTMLElement>("button") ?? [])].find((one) => /^Make it (bigger|smaller)$/.test(one.getAttribute("aria-label") ?? ""))

type Seen = { readonly found: readonly Finding[]; readonly outlined: number; readonly pressed: number; readonly steps: number; readonly asks: number; readonly homes: number }

const walked = async (scene: Scene, named: Named, face: Face): Promise<Seen> => {
  const where = `${scene.name}, ${named.name}, ${face}`
  const drawn = drawnOn(scene, named, face)
  const holder = drawn.holder
  const found: Finding[] = []
  const garden = scene.into.kind === "garden"
  const line = scene.into.kind === "garden" && named.opens === "list" ? `[role="treeitem"][data-garden="${scene.into.tendy}"]` : null
  const home = await until(() => holder.querySelector("[data-tendy-press]") !== null && (line === null || holder.querySelector(line) !== null), performance.now() + WAIT_MS)
  if (line !== null) holder.querySelector<HTMLElement>(line)?.click()
  const ready = home && (await until(() => holder.querySelector("[data-tendy-press]") !== null && (!garden || holder.querySelector("[data-board-column] [data-ask]") !== null), performance.now() + WAIT_MS))
  await rendered()
  await settledOn(holder)
  const panel = paneOf(holder)
  if (!ready || panel === null) {
    drawn.remove()
    const threw = drawn.thrown.length === 0 ? "" : `, and it threw ${drawn.thrown.slice(0, 2).join("; ")}`
    return { found: [{ rule: "inside", said: `${where}: the page drew ${panel === null ? "no pane holding a Tendy" : "no ask's card on its canvas"}${threw}` }], outlined: 0, pressed: 0, steps: 0, asks: 0, homes: 0 }
  }
  const pane = boxOf(panel)
  found.push(...placedFound(holder, `${where}, folded`, pane), ...apartFound(holder, `${where}, folded`))
  const outline = garden ? outlineFound(holder, where) : { outlined: 0, found: [] }
  found.push(...outline.found)
  const asked = garden ? askFound(holder, where) : { asks: 0, found: [] }
  found.push(...asked.found)
  const folded = garden ? await arrowsFound(holder, `${where}, folded`) : { pressed: 0, found: [] }
  found.push(...folded.found)
  holder.querySelector<HTMLElement>("[data-tendy-press]")?.click()
  await until(() => holder.querySelector("[data-bubble] [data-composer]") !== null, performance.now() + WAIT_MS)
  await settledOn(holder)
  const sizes: string[] = []
  const talked = holder.querySelectorAll("[data-bubble] [data-entry-key]").length
  if (talked === 0) found.push({ rule: "inside", said: `${where}: the open bubble drew no conversation, so its size proves nothing` })
  let pressed = folded.pressed
  for (let step = 0; step < STEPS; step += 1) {
    const at = `${where}, step ${step}`
    const bubble = holder.querySelector<HTMLElement>("[data-bubble]")
    if (bubble === null) found.push({ rule: "inside", said: `${at}: the bubble did not open` })
    sizes.push(bubble === null ? "none" : sizeOf(boxOf(bubble)))
    found.push(...placedFound(holder, at, pane), ...apartFound(holder, at), ...(garden ? [] : homeFound(holder, at)))
    const arrows = garden ? await arrowsFound(holder, at) : { pressed: 0, found: [] }
    pressed += arrows.pressed
    found.push(...arrows.found)
    stepPress(holder)?.click()
    await settledOn(holder)
  }
  const repeated = sizes.filter((size, at) => at > 0 && size === sizes[at - 1])
  if (repeated.length > 0) found.push({ rule: "steps", said: `${where}: a step press left the bubble at the size it had, through ${sizes.join(", ")}` })
  drawn.remove()
  return { found, outlined: outline.outlined, pressed, steps: sizes.length, asks: asked.asks, homes: garden ? 0 : sizes.length }
}

const sizedTo = async (sized: Sized, named: Named): Promise<boolean> => {
  await sized(named.width, named.height)
  await rendered()
  await sized(named.width * 2 - innerWidth, named.height * 2 - innerHeight)
  return until(() => innerWidth === named.width && innerHeight === named.height, performance.now() + WAIT_MS)
}

export const measureLaidOut = async (sized: Sized, note: Noted): Promise<readonly Checked[]> => {
  const seen: Seen[] = []
  const unsized: string[] = []
  for (const named of SIZES) {
    const fits = await sizedTo(sized, named)
    if (!fits) unsized.push(`asked for ${named.name}, the window stayed ${innerWidth} by ${innerHeight}`)
    for (const face of fits ? FACES : []) {
      for (const scene of SCENES) {
        const began = performance.now()
        seen.push(await walked(scene, named, face))
        note(`${scene.name}, ${named.name}, ${face}: drawn and measured in ${((performance.now() - began) / 1000).toFixed(1)} s`)
      }
    }
  }
  const found = seen.flatMap((one) => one.found)
  const outlined = seen.reduce((count, one) => count + one.outlined, 0)
  const pressed = seen.reduce((count, one) => count + one.pressed, 0)
  const steps = seen.reduce((count, one) => count + one.steps, 0)
  const asks = seen.reduce((count, one) => count + one.asks, 0)
  const homes = seen.reduce((count, one) => count + one.homes, 0)
  const measuredBy: Readonly<Record<Rule, number>> = { inside: steps, steps, head: steps, ask: asks, apart: steps, outline: outlined, home: homes, arrow: pressed }
  const never: readonly Finding[] = (Object.keys(RULES) as Rule[]).filter((rule) => measuredBy[rule] === 0).map((rule) => ({ rule, said: "nothing was there to measure at any size, so the rule was never tried" }))
  const all = [...found, ...never, ...unsized.map((one) => ({ rule: "inside" as const, said: one }))]
  const drawnIn = `${seen.length} drawings of the page in ${SIZES.map((one) => one.name).join(", ")}, ${FACES.join(" and ")}`
  const seenBy: Readonly<Record<Rule, string>> = {
    inside: `${steps} bubble steps and ${seen.length} folded Tendies measured inside their panes in ${drawnIn}`,
    steps: `every step press changed the bubble's size in ${drawnIn}`,
    head: `the head and the composer measured whole in view at ${steps} steps`,
    ask: `${asks} ask cards measured as wide as the column's measure with no word broken`,
    apart: `the zoom corner, the arrows, the Tendy and the bubble measured apart at ${steps + seen.length} moments`,
    outline: `${outlined} outlines measured round their cards`,
    home: "Home's bubble measured below its head strip and its row of presses at every step",
    arrow: `${pressed} arrow presses each landed a card inside the open part with its margin`,
  }
  return (Object.keys(RULES) as Rule[]).map((rule) => ({ rule: RULES[rule], seen: seenBy[rule], found: all.filter((one) => one.rule === rule).map((one) => one.said) }))
}
