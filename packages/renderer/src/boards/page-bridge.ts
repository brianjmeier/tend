import type { BoardCommentBox, BoardCommentElement } from "../../../boards/src/board-comments"
import { PAGE_BRIDGE_SCRIPT } from "./page-bridge-script"
import { PAGE_LIVE_SCALE } from "./on-screen"
import { pictureScaleOf } from "./page-picture"

export { PAGE_BRIDGE_SCRIPT }

export type PagePoint = { readonly x: number; readonly y: number }

export type PageKeys = { readonly meta: boolean; readonly ctrl: boolean; readonly shift: boolean; readonly alt: boolean }

export type PagePointer = "mouse" | "pen" | "touch"

export type PageLinkAttributes = {
  readonly board: string | null
  readonly session: string | null
  readonly station: string | null
  readonly shape: string | null
}

export type PageLabelEdit = { readonly element: string; readonly before: string; readonly after: string }

export type PageRegion = { readonly element: string; readonly bounds: BoardCommentBox; readonly minimumLabel: number | null }
export type PageRegionView = { readonly phone: boolean; readonly screenScale: number; readonly wheelPage: number }
export type PageMeasuredBox = BoardCommentBox & ({ readonly region?: never } | { readonly region: { readonly origin: PagePoint; readonly scale: number; readonly clip: BoardCommentBox; readonly stored: PagePoint } })
export type PageBox = PageMeasuredBox & { readonly text: string }

type PageHitArea = ({ readonly kind: "box" | "ellipse" | "diamond"; readonly filled: boolean } & BoardCommentBox) | { readonly kind: "stroke"; readonly points: readonly PagePoint[]; readonly width: number }

export type PageHit = PageHitArea & ({ readonly clip?: never } | { readonly clip: BoardCommentBox })

export type PageAnchorPick = { readonly element: string; readonly text: string; readonly box: PageMeasuredBox }

export type PageSubmitField = { readonly name: string; readonly value: string }

export type PageEvent =
  | { readonly kind: "submit"; readonly form: string; readonly fields: readonly PageSubmitField[] }
  | { readonly kind: "button"; readonly element: string }
  | ({ readonly kind: "edited"; readonly request: number } & PageLabelEdit)
  | { readonly kind: "editing"; readonly active: boolean }
  | { readonly kind: "edit-started"; readonly request: number; readonly started: boolean }
  | { readonly kind: "region-scrolled"; readonly request: number; readonly dx: number }
  | { readonly kind: "pointer"; readonly id: number; readonly type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel"; readonly at: PagePoint; readonly pointer: PagePointer; readonly keys: PageKeys }
  | { readonly kind: "anchor-pick"; readonly request: number; readonly pick: PageAnchorPick | null }
  | { readonly kind: "height"; readonly px: number }
  | { readonly kind: "boxes"; readonly boxes: ReadonlyMap<string, PageBox | null> }
  | { readonly kind: "links"; readonly links: readonly PageLinkAttributes[] }
  | { readonly kind: "diagrams"; readonly revision: number; readonly sources: readonly string[] }
  | { readonly kind: "wheel"; readonly dx: number; readonly dy: number; readonly mode: 0 | 1 | 2; readonly zoom: boolean; readonly at: PagePoint }
  | { readonly kind: "press"; readonly at: PagePoint; readonly pointer: PagePointer; readonly keys: PageKeys; readonly pick: BoardCommentElement | null; readonly link: number | null }
  | { readonly kind: "key"; readonly type: "keydown" | "keyup"; readonly key: string; readonly code: string; readonly repeat: boolean; readonly keys: PageKeys }
  | { readonly kind: "pinch"; readonly ratio: number; readonly at: PagePoint }
  | { readonly kind: "ready"; readonly nonce: string }
  | { readonly kind: "broken"; readonly reason: string }

export type PageLinkMark = { readonly title: string; readonly live: boolean; readonly word: string | null }

export type PageDrawn = { readonly svg: string } | { readonly reason: string }

export type PagePolicy = { readonly elements: readonly string[]; readonly attributes: readonly string[] }

export type PageOrder =
  | { readonly kind: "edit-at"; readonly request: number; readonly at: PagePoint }
  | { readonly kind: "edit-result"; readonly request: number; readonly committed: boolean }
  | { readonly kind: "regions"; readonly regions: readonly PageRegion[]; readonly view: PageRegionView }
  | { readonly kind: "region-scroll"; readonly request: number; readonly at: PagePoint; readonly dx: number }
  | { readonly kind: "drawings"; readonly hits: readonly PageHit[] }
  | { readonly kind: "page"; readonly revision: number; readonly html: string; readonly policy: PagePolicy; readonly tokens: Readonly<Record<string, string>>; readonly picking: boolean; readonly picked: string | null; readonly passwords: boolean }
  | { readonly kind: "tokens"; readonly tokens: Readonly<Record<string, string>> }
  | { readonly kind: "marks"; readonly picking: boolean; readonly picked: string | null }
  | { readonly kind: "link-marks"; readonly marks: readonly (PageLinkMark | null)[] }
  | { readonly kind: "diagrams"; readonly revision: number; readonly drawn: readonly PageDrawn[] }
  | { readonly kind: "watch"; readonly selectors: readonly string[] }
  | { readonly kind: "anchor-at"; readonly request: number; readonly at: PagePoint }
  | { readonly kind: "clear-selection" }

export type PageFrames = {
  readonly visible: (frame: HTMLIFrameElement) => boolean
  readonly open: (frame: HTMLIFrameElement, port: MessagePort) => void
  readonly now: () => number
  readonly nonce: () => string
  readonly wait: (ms: number, then: () => void) => () => void
  readonly paint: (picture: HTMLImageElement, canvas: HTMLCanvasElement, size: { readonly width: number; readonly height: number }) => boolean
}

export const PAGE_WATCH_MAX = 6000
export const PAGE_LINKS_MAX = 256
export const PAGE_DIAGRAMS_MAX = 32
export const PAGE_MESSAGES_PER_SECOND = 400
const SELECTOR_MAX_CHARS = 1024
const TEXT_MAX_CHARS = 300
const ATTRIBUTE_MAX_CHARS = 256
const DIAGRAM_MAX_CHARS = 64 * 1024
const KEY_MAX_CHARS = 32
const NONCE_MAX_CHARS = 64
export const PAGE_SUBMIT_FIELDS_MAX = 12
export const PAGE_SUBMIT_VALUE_MAX_CHARS = 64_000
const SUBMIT_NAME_MAX_CHARS = 80
const PINCH_RATIO_MAX = 10
const COORDINATE_MAX = 1_000_000
const DELTA_MAX = 100_000

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const exactly = (value: Record<string, unknown>, keys: string): boolean => Object.keys(value).sort().join(",") === keys

const finite = (value: unknown, limit: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= limit

const text = (value: unknown, limit: number): value is string => typeof value === "string" && value.length <= limit

const attribute = (value: unknown): string | null | undefined => {
  if (value === null) return null
  return text(value, ATTRIBUTE_MAX_CHARS) ? value : undefined
}

const pointOf = (value: Record<string, unknown>): PagePoint | null =>
  finite(value.x, COORDINATE_MAX) && finite(value.y, COORDINATE_MAX) ? { x: value.x, y: value.y } : null

const boxOf = (value: unknown): BoardCommentBox | null => {
  if (!record(value) || !finite(value.x, COORDINATE_MAX) || !finite(value.y, COORDINATE_MAX) || !finite(value.w, COORDINATE_MAX) || !finite(value.h, COORDINATE_MAX)) return null
  return { x: value.x, y: value.y, w: value.w, h: value.h }
}

const regionBoxOf = (value: unknown): PageMeasuredBox | null => {
  const box = boxOf(value)
  if (box === null || !record(value)) return null
  if (!Object.hasOwn(value, "region")) return box
  const region = value.region
  if (!record(region) || !exactly(region, "clip,origin,scale,stored") || !record(region.origin) || !exactly(region.origin, "x,y") || !record(region.stored) || !exactly(region.stored, "x,y") || !finite(region.scale, 1000) || region.scale <= 0) return null
  const origin = pointOf(region.origin)
  const stored = pointOf(region.stored)
  const clip = boxOf(region.clip)
  if (origin === null || stored === null || clip === null || !record(region.clip) || !exactly(region.clip, "h,w,x,y")) return null
  return { ...box, region: { origin, clip, scale: region.scale, stored } }
}

const keysOf = (value: unknown): PageKeys | null => {
  if (!record(value) || !exactly(value, "alt,ctrl,meta,shift")) return null
  const { meta, ctrl, shift, alt } = value
  if (typeof meta !== "boolean" || typeof ctrl !== "boolean" || typeof shift !== "boolean" || typeof alt !== "boolean") return null
  return { meta, ctrl, shift, alt }
}

const pickOf = (value: unknown): BoardCommentElement | null | undefined => {
  if (value === null) return null
  if (!record(value) || !exactly(value, "box,selector,text") || !text(value.selector, SELECTOR_MAX_CHARS) || value.selector.length === 0 || !text(value.text, TEXT_MAX_CHARS)) return undefined
  const box = boxOf(value.box)
  return box === null ? undefined : { selector: value.selector, text: value.text, box }
}

const POINTERS: ReadonlySet<unknown> = new Set(["mouse", "pen", "touch"])

const measuredOf = (value: unknown): PageBox | null | undefined => {
  if (value === null) return null
  const box = regionBoxOf(value)
  if (box === null || !record(value) || !text(value.text, TEXT_MAX_CHARS)) return undefined
  return { ...box, text: value.text }
}

const decodeBoxes = (value: unknown): PageEvent | null => {
  if (!Array.isArray(value) || value.length > PAGE_WATCH_MAX) return null
  const boxes = new Map<string, PageBox | null>()
  for (const entry of value) {
    if (!record(entry) || !exactly(entry, "box,selector") || !text(entry.selector, SELECTOR_MAX_CHARS)) return null
    const measured = measuredOf(entry.box)
    if (measured === undefined) return null
    boxes.set(entry.selector, measured)
  }
  return { kind: "boxes", boxes }
}

const decodeLinks = (value: unknown): PageEvent | null => {
  if (!Array.isArray(value) || value.length > PAGE_LINKS_MAX) return null
  const links: PageLinkAttributes[] = []
  for (const entry of value) {
    if (!record(entry) || !exactly(entry, "board,session,shape,station")) return null
    const board = attribute(entry.board)
    const session = attribute(entry.session)
    const station = attribute(entry.station)
    const shape = attribute(entry.shape)
    if (board === undefined || session === undefined || station === undefined || shape === undefined) return null
    links.push({ board, session, station, shape })
  }
  return { kind: "links", links }
}

const decodeSubmit = (value: Record<string, unknown>): PageEvent | null => {
  const { form, fields } = value
  if (!exactly(value, "fields,form,kind") || !text(form, SUBMIT_NAME_MAX_CHARS) || form.length === 0) return null
  if (!Array.isArray(fields) || fields.length > PAGE_SUBMIT_FIELDS_MAX) return null
  const decoded: PageSubmitField[] = []
  for (const field of fields) {
    if (!record(field) || !exactly(field, "name,value") || !text(field.name, SUBMIT_NAME_MAX_CHARS) || field.name.length === 0 || !text(field.value, PAGE_SUBMIT_VALUE_MAX_CHARS)) return null
    decoded.push({ name: field.name, value: field.value })
  }
  return { kind: "submit", form, fields: decoded }
}

const decodeButton = (value: Record<string, unknown>): PageEvent | null => {
  const { element } = value
  return exactly(value, "element,kind") && text(element, SUBMIT_NAME_MAX_CHARS) && element.length > 0 ? { kind: "button", element } : null
}

export const decodePageEvent = (value: unknown): PageEvent | null => {
  if (!record(value)) return null
  switch (value.kind) {
    case "button":
      return decodeButton(value)
    case "submit":
      return decodeSubmit(value)
    case "editing":
      return exactly(value, "active,kind") && typeof value.active === "boolean" ? { kind: "editing", active: value.active } : null
    case "edit-started": {
      const { request, started } = value
      if (!exactly(value, "kind,request,started") || typeof request !== "number" || !Number.isSafeInteger(request) || request < 0 || typeof started !== "boolean") return null
      return { kind: "edit-started", request, started }
    }
    case "edited": {
      const { request, element, before, after } = value
      if (!exactly(value, "after,before,element,kind,request") || typeof request !== "number" || !Number.isSafeInteger(request) || request < 0 || !text(element, SELECTOR_MAX_CHARS) || element.length === 0 || !text(before, 4000) || !text(after, 4000)) return null
      return { kind: "edited", request, element, before, after }
    }
    case "anchor-pick": {
      if (!exactly(value, "kind,pick,request") || !Number.isSafeInteger(value.request) || (value.request as number) < 0) return null
      if (value.pick === null) return { kind: "anchor-pick", request: value.request as number, pick: null }
      const pick = value.pick
      if (!record(pick) || !exactly(pick, "box,element,text") || !text(pick.element, SELECTOR_MAX_CHARS) || pick.element.length === 0 || !text(pick.text, TEXT_MAX_CHARS)) return null
      const box = regionBoxOf(pick.box)
      return box === null ? null : { kind: "anchor-pick", request: value.request as number, pick: { element: pick.element, text: pick.text, box } }
    }
    case "region-scrolled": {
      const { request, dx } = value
      if (!exactly(value, "dx,kind,request") || typeof request !== "number" || !Number.isSafeInteger(request) || request < 0 || !finite(dx, DELTA_MAX)) return null
      return { kind: "region-scrolled", request, dx }
    }
    case "height":
      return exactly(value, "kind,px") && finite(value.px, COORDINATE_MAX) && value.px >= 0 ? { kind: "height", px: value.px } : null
    case "boxes":
      return exactly(value, "boxes,kind") ? decodeBoxes(value.boxes) : null
    case "links":
      return exactly(value, "kind,links") ? decodeLinks(value.links) : null
    case "diagrams": {
      const { revision, sources } = value
      if (!exactly(value, "kind,revision,sources") || !Number.isSafeInteger(revision) || !Array.isArray(sources) || sources.length > PAGE_DIAGRAMS_MAX) return null
      if (!sources.every((source) => text(source, DIAGRAM_MAX_CHARS))) return null
      return { kind: "diagrams", revision: revision as number, sources: sources as string[] }
    }
    case "wheel": {
      const at = pointOf(value)
      const { dx, dy, mode, zoom } = value
      if (!exactly(value, "dx,dy,kind,mode,x,y,zoom") || at === null || !finite(dx, DELTA_MAX) || !finite(dy, DELTA_MAX) || typeof zoom !== "boolean") return null
      if (mode !== 0 && mode !== 1 && mode !== 2) return null
      return { kind: "wheel", dx, dy, mode, zoom, at }
    }
    case "pointer": {
      const at = pointOf(value)
      const keys = keysOf(value.keys)
      const { type, pointer, id } = value
      if (!exactly(value, "id,keys,kind,pointer,type,x,y") || at === null || keys === null || (pointer !== "mouse" && pointer !== "pen" && pointer !== "touch")) return null
      if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0 || id > 2147483647) return null
      if (type !== "pointerdown" && type !== "pointermove" && type !== "pointerup" && type !== "pointercancel") return null
      return { kind: "pointer", id, type, at, pointer, keys }
    }
    case "press": {
      const at = pointOf(value)
      const keys = keysOf(value.keys)
      const pick = pickOf(value.pick)
      const { link, pointer } = value
      if (!exactly(value, "keys,kind,link,pick,pointer,x,y") || at === null || keys === null || pick === undefined || !POINTERS.has(pointer)) return null
      if (link !== null && !(Number.isSafeInteger(link) && (link as number) >= 0 && (link as number) < PAGE_LINKS_MAX)) return null
      return { kind: "press", at, pointer: pointer as PagePointer, keys, pick, link: link as number | null }
    }
    case "key": {
      const keys = keysOf(value.keys)
      const { type, key, code, repeat } = value
      if (!exactly(value, "code,key,keys,kind,repeat,type") || keys === null || (type !== "keydown" && type !== "keyup")) return null
      if (!text(key, KEY_MAX_CHARS) || !text(code, KEY_MAX_CHARS) || typeof repeat !== "boolean") return null
      return { kind: "key", type, key, code, repeat, keys }
    }
    case "pinch": {
      const at = pointOf(value)
      const { ratio } = value
      if (!exactly(value, "kind,ratio,x,y") || at === null || !finite(ratio, PINCH_RATIO_MAX) || ratio < 1 / PINCH_RATIO_MAX) return null
      return { kind: "pinch", ratio, at }
    }
    case "ready":
      return exactly(value, "kind,nonce") && text(value.nonce, NONCE_MAX_CHARS) ? { kind: "ready", nonce: value.nonce } : null
    case "broken":
      return exactly(value, "kind,reason") && text(value.reason, TEXT_MAX_CHARS) ? { kind: "broken", reason: value.reason } : null
    default:
      return null
  }
}

export type PageBridge = {
  readonly send: (order: PageOrder) => void
  readonly close: () => void
}

export const PAGE_PORT_HANDOFF = { kind: "tend-page-port" } as const

export const browserPageFrames: PageFrames = {
  visible: frame => { const box = frame.getBoundingClientRect(); return box.width > 0 && box.height > 0 },
  open: (frame, port) => {
    const receiver = frame.contentWindow
    if (receiver === null) throw new Error("The page frame has no receiving window.")
    receiver.postMessage(PAGE_PORT_HANDOFF, "*", [port])
  },
  now: () => performance.now(),
  nonce: () => crypto.randomUUID(),
  wait: (ms, then) => {
    const timer = setTimeout(then, ms)
    return () => clearTimeout(timer)
  },
  paint: (picture, canvas, size) => {
    const pen = canvas.getContext("2d")
    if (pen === null) return false
    const scale = pictureScaleOf(size.width, size.height, PAGE_LIVE_SCALE * window.devicePixelRatio)
    canvas.width = Math.ceil(size.width * scale)
    canvas.height = Math.ceil(size.height * scale)
    pen.imageSmoothingQuality = "high"
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
    return true
  },
}

export const openPageBridge = (frame: HTMLIFrameElement, frames: Pick<PageFrames, "open" | "now">, onEvent: (event: PageEvent) => void): PageBridge => {
  if (frame.getAttribute("sandbox") !== "allow-scripts") throw new Error("A page frame must have an opaque origin.")
  const channel = new MessageChannel()
  let windowStart = frames.now()
  let inWindow = 0
  channel.port1.onmessage = (message: MessageEvent<unknown>) => {
    const now = frames.now()
    if (now - windowStart >= 1000) {
      windowStart = now
      inWindow = 0
    }
    inWindow += 1
    if (inWindow > PAGE_MESSAGES_PER_SECOND) return
    const event = decodePageEvent(message.data)
    if (event !== null) onEvent(event)
  }
  const close = () => {
    channel.port1.onmessage = null
    channel.port1.close()
    channel.port2.close()
  }
  try {
    frames.open(frame, channel.port2)
  } catch (error) {
    close()
    throw error
  }
  return { send: (order) => channel.port1.postMessage(order), close }
}
