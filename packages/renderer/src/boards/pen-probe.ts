/**
 * The Pencil probe (BD-42): what Safari on an iPad gives the board, measured
 * in the page and summarised on screen for a screenshot. Chromium emulation
 * cannot say whether Safari caps pointermove and the animation frame at
 * 60 Hz on a ProMotion screen, whether `getCoalescedEvents` and
 * `getPredictedEvents` are there, whether a Pencil in the air arrives as a
 * pointermove with no button, how wide a fingertip and a palm read, whether
 * two taps make a dblclick, or whether the page's chrome pinches and
 * rubber-bands. The probe answers each from the events the window receives.
 *
 * The chrome's lines keep apart what the browser did from what the fingers
 * did: "pinched" is the visual viewport's own scale, so a two-finger pinch
 * the page cancels (the mobile page holds `gesturestart`, and its viewport
 * meta pins the scale) reads "no"; a WebKit `gesturechange` is printed on
 * its own line, zoomed or not. The viewport's fall is measured from its
 * height at the probe's mount, and only while unzoomed, so it reads the
 * keyboard and not a pinch; a viewport that grows past that height (a
 * keyboard open at the mount and then closed, a rotation, a desk window
 * widened) counts for nothing.
 *
 * Pure here: the samples a recording holds (one per pointer event, dblclick,
 * animation frame, visual-viewport change, scroll and WebKit gesture), the
 * fold over them, and the summary the fold yields. `PenProbe.tsx` gathers
 * the samples from the window and prints the summary; the probe is a
 * query-parameter mode (`?probe=pen`), off by default, and nothing it
 * gathers leaves the page.
 */

export type ProbeMode = "pen"

export const PROBE_QUERY = "probe"

/** `?probe=pen` turns the probe on; anything else is the board as it is. */
export const probeFromSearch = (search: string): ProbeMode | undefined =>
  new URLSearchParams(search).get(PROBE_QUERY) === "pen" ? "pen" : undefined

export type ProbePointerType = "pointerdown" | "pointermove" | "pointerup" | "pointercancel"

export type ProbeSample =
  | {
      readonly kind: "pointer"
      readonly type: ProbePointerType
      readonly pointerType: string
      readonly pointerId: number
      /** The event's timestamp, ms. */
      readonly t: number
      readonly buttons: number
      readonly pressure: number
      readonly tiltX: number
      readonly tiltY: number
      readonly width: number
      readonly height: number
      /** On a pointermove: how many events `getCoalescedEvents()` returned,
       *  null when the browser has no such method. Null on other types. */
      readonly coalesced: number | null
      /** On a pointermove: how many `getPredictedEvents()` returned, null
       *  when the browser has no such method. Null on other types. */
      readonly predicted: number | null
    }
  | { readonly kind: "dblclick"; readonly t: number }
  /** One animation frame, at its timestamp. */
  | { readonly kind: "frame"; readonly t: number }
  /** The visual viewport as `resize` or `scroll` reported it: its pinch scale and its size. */
  | { readonly kind: "viewport"; readonly t: number; readonly scale: number; readonly width: number; readonly height: number }
  /** The window or a scrolling element scrolled: where to, and how far past its edges (a rubber-band). */
  | { readonly kind: "scroll"; readonly t: number; readonly x: number; readonly y: number; readonly overX: number; readonly overY: number }
  /** A WebKit `gesturechange`: the pinch's scale. */
  | { readonly kind: "gesture"; readonly t: number; readonly scale: number }

export type Range = { readonly min: number; readonly max: number }
export type UnzoomedHeight = { readonly atMount: number; readonly lowest: number }
export type Contact = { readonly width: number; readonly height: number }
/** Whether an API was seen on a pointermove: present, absent, or no move has arrived yet. */
export type ApiPresence = "present" | "absent" | "unseen"

export type MoveRate = {
  /** The pointermoves counted. */
  readonly moves: number
  /** Events per second over the runs, from the intervals between them; null under two moves. */
  readonly plainHz: number | null
  /** The plain rate scaled by the coalesced events each move carried; null without the API. */
  readonly coalescedHz: number | null
}

export type ProbeSummary = {
  /** Every pointer type seen, sorted. */
  readonly pointerTypes: readonly string[]
  /** pointermove with a button down, by pointer type ("pen", "touch", "mouse"). */
  readonly moves: Readonly<Record<string, MoveRate>>
  readonly coalescedApi: ApiPresence
  readonly predicted: { readonly api: ApiPresence; readonly moves: number; readonly most: number }
  /** The animation frame's rate, from the median interval of the last frames; null under two. */
  readonly frameHz: number | null
  /** Over pen moves with a button down. */
  readonly pressure: Range | null
  readonly tilt: { readonly x: Range; readonly y: Range } | null
  /** Pen pointermoves with no button down: the Pencil in the air. */
  readonly hover: MoveRate
  /** Touch contacts that have lifted, and the smallest and the widest of them (by area). */
  readonly contacts: number
  readonly fingertip: Contact | null
  readonly palm: Contact | null
  /** Touch pointerdowns, and the dblclicks the browser made. */
  readonly taps: number
  readonly doubleClicks: number
  readonly chrome: {
    /** The visual viewport's scale left 1: the chrome itself zoomed. A
     *  two-finger pinch the page cancelled leaves this false. */
    readonly pinched: boolean
    /** The visual viewport's widest scale. */
    readonly maxScale: number
    /** A WebKit `gesturechange` arrived with a scale other than 1: a
     *  two-finger pinch, whether or not the chrome zoomed on it. */
    readonly gesture: { readonly seen: boolean; readonly maxScale: number }
    /** The window, or a scrolling element, scrolled past its edge. */
    readonly rubberBanded: boolean
    readonly maxOverscroll: number
    /** The window, or a scrolling element, scrolled at all. */
    readonly scrolled: boolean
    /** How far the visual viewport's height fell below its height at the
     *  probe's mount, px, counted only while unzoomed: the keyboard, when
     *  it is large. A height above the mount's is no fall, so a keyboard
     *  that was open at the mount and closed, a rotation or a window
     *  widened read 0. Null where the page has no visual viewport. */
    readonly viewportShrank: number | null
  }
}

/** A run of pointermoves breaks at a gap longer than this, so a pause between two strokes counts in no rate. */
export const RUN_GAP_MS = 250
/** Frames kept for the rate: the median interval of the last hundred and twenty. */
const FRAMES_KEPT = 121
/** A frame interval longer than this is a stall, not the screen's rate. */
const FRAME_STALL_MS = 100
/** A visual viewport whose scale is within this of 1 is unzoomed: its height then measures the keyboard, not a pinch. */
export const UNZOOMED_WITHIN = 0.01

type Rate = {
  readonly moves: number
  readonly intervals: number
  readonly span: number
  readonly coalesced: number
  readonly coalescedMoves: number
}
const NO_RATE: Rate = { moves: 0, intervals: 0, span: 0, coalesced: 0, coalescedMoves: 0 }

type Run = { readonly t: number; readonly down: boolean }

export type ProbeState = {
  readonly pointerTypes: readonly string[]
  /** By pointer type for moves with a button down; by `<type> hover` without. */
  readonly rates: Readonly<Record<string, Rate>>
  /** The last move of each pointer, by id. */
  readonly runs: Readonly<Record<number, Run>>
  readonly coalescedApi: ApiPresence
  readonly predictedApi: ApiPresence
  readonly predictedMoves: number
  readonly predictedMost: number
  readonly frames: readonly number[]
  readonly pressure: Range | null
  readonly tiltX: Range | null
  readonly tiltY: Range | null
  /** Touch contacts down now, by id: the widest each has read. */
  readonly open: Readonly<Record<number, Contact>>
  readonly contacts: number
  readonly smallest: Contact | null
  readonly widest: Contact | null
  readonly taps: number
  readonly doubleClicks: number
  readonly maxScale: number
  readonly gestured: boolean
  readonly gestureScale: number
  readonly maxOverscroll: number
  readonly scrolled: boolean
  /** The unzoomed visual viewport: its height at the mount (the first
   *  unzoomed sample, the baseline a keyboard is measured against) and the
   *  lowest unzoomed height since. Null until an unzoomed sample. */
  readonly viewportHeight: UnzoomedHeight | null
}

export const PROBE_START: ProbeState = {
  pointerTypes: [],
  rates: {},
  runs: {},
  coalescedApi: "unseen",
  predictedApi: "unseen",
  predictedMoves: 0,
  predictedMost: 0,
  frames: [],
  pressure: null,
  tiltX: null,
  tiltY: null,
  open: {},
  contacts: 0,
  smallest: null,
  widest: null,
  taps: 0,
  doubleClicks: 0,
  maxScale: 1,
  gestured: false,
  gestureScale: 1,
  maxOverscroll: 0,
  scrolled: false,
  viewportHeight: null,
}

const widen = (range: Range | null, value: number): Range =>
  range === null ? { min: value, max: value } : { min: Math.min(range.min, value), max: Math.max(range.max, value) }

/** The first unzoomed height is the baseline; a later one counts only when it fell below the lowest so far. */
const fell = (held: UnzoomedHeight | null, height: number): UnzoomedHeight =>
  held === null ? { atMount: height, lowest: height } : { ...held, lowest: Math.min(held.lowest, height) }

const area = (contact: Contact): number => contact.width * contact.height

const presence = (held: ApiPresence, seen: boolean): ApiPresence => (held === "present" || seen ? "present" : "absent")

const withoutKey = <K extends PropertyKey, V>(record: Readonly<Record<K, V>>, key: K): Readonly<Record<K, V>> => {
  const { [key]: _, ...rest } = record
  return rest as Readonly<Record<K, V>>
}

const rateKey = (pointerType: string, down: boolean): string => (down ? pointerType : `${pointerType} hover`)

const moveStep = (state: ProbeState, sample: Extract<ProbeSample, { kind: "pointer" }>): ProbeState => {
  const down = sample.buttons > 0
  const key = rateKey(sample.pointerType, down)
  const held = state.rates[key] ?? NO_RATE
  const last = state.runs[sample.pointerId]
  const continues = last !== undefined && last.down === down && sample.t - last.t <= RUN_GAP_MS && sample.t >= last.t
  const carried = sample.coalesced ?? 0
  const rate: Rate = {
    moves: held.moves + 1,
    intervals: held.intervals + (continues ? 1 : 0),
    span: held.span + (continues ? sample.t - last.t : 0),
    coalesced: held.coalesced + carried,
    coalescedMoves: held.coalescedMoves + (sample.coalesced === null ? 0 : 1),
  }
  const pen = sample.pointerType === "pen" && down
  return {
    ...state,
    rates: { ...state.rates, [key]: rate },
    runs: { ...state.runs, [sample.pointerId]: { t: sample.t, down } },
    coalescedApi: presence(state.coalescedApi, sample.coalesced !== null),
    predictedApi: presence(state.predictedApi, sample.predicted !== null),
    predictedMoves: state.predictedMoves + ((sample.predicted ?? 0) > 0 ? 1 : 0),
    predictedMost: Math.max(state.predictedMost, sample.predicted ?? 0),
    pressure: pen ? widen(state.pressure, sample.pressure) : state.pressure,
    tiltX: pen ? widen(state.tiltX, sample.tiltX) : state.tiltX,
    tiltY: pen ? widen(state.tiltY, sample.tiltY) : state.tiltY,
  }
}

const contactStep = (state: ProbeState, sample: Extract<ProbeSample, { kind: "pointer" }>): ProbeState => {
  if (sample.pointerType !== "touch") return state
  const read: Contact = { width: sample.width, height: sample.height }
  const held = state.open[sample.pointerId]
  const widestRead: Contact = held === undefined || area(read) > area(held) ? read : held
  if (sample.type === "pointerup" || sample.type === "pointercancel") {
    if (held === undefined) return state
    return {
      ...state,
      open: withoutKey(state.open, sample.pointerId),
      contacts: state.contacts + 1,
      smallest: state.smallest === null || area(widestRead) < area(state.smallest) ? widestRead : state.smallest,
      widest: state.widest === null || area(widestRead) > area(state.widest) ? widestRead : state.widest,
    }
  }
  return { ...state, open: { ...state.open, [sample.pointerId]: widestRead } }
}

const pointerStep = (state: ProbeState, sample: Extract<ProbeSample, { kind: "pointer" }>): ProbeState => {
  const typed = state.pointerTypes.includes(sample.pointerType) ? state : { ...state, pointerTypes: [...state.pointerTypes, sample.pointerType].sort() }
  const contacts = contactStep(typed, sample)
  switch (sample.type) {
    case "pointermove":
      return moveStep(contacts, sample)
    case "pointerdown":
      return {
        ...contacts,
        taps: contacts.taps + (sample.pointerType === "touch" ? 1 : 0),
        pressure: sample.pointerType === "pen" ? widen(contacts.pressure, sample.pressure) : contacts.pressure,
        tiltX: sample.pointerType === "pen" ? widen(contacts.tiltX, sample.tiltX) : contacts.tiltX,
        tiltY: sample.pointerType === "pen" ? widen(contacts.tiltY, sample.tiltY) : contacts.tiltY,
      }
    case "pointerup":
    case "pointercancel":
      /* The next move starts a fresh run: a pen that lifts and lands
         again is a new stroke whatever the gap. */
      return sample.pointerId in contacts.runs ? { ...contacts, runs: withoutKey(contacts.runs, sample.pointerId) } : contacts
  }
}

/** The fold: one sample onto the state. */
export const probeStep = (state: ProbeState, sample: ProbeSample): ProbeState => {
  switch (sample.kind) {
    case "pointer":
      return pointerStep(state, sample)
    case "dblclick":
      return { ...state, doubleClicks: state.doubleClicks + 1 }
    case "frame":
      return { ...state, frames: state.frames.length < FRAMES_KEPT ? [...state.frames, sample.t] : [...state.frames.slice(1), sample.t] }
    case "viewport": {
      /* A pinch shrinks the visual viewport too (by 1/scale); only an
         unzoomed height says how much the keyboard took, and only a fall
         below the mount's height: a viewport that grew is no keyboard. */
      const unzoomed = Math.abs(sample.scale - 1) <= UNZOOMED_WITHIN
      return { ...state, maxScale: Math.max(state.maxScale, sample.scale), viewportHeight: unzoomed ? fell(state.viewportHeight, sample.height) : state.viewportHeight }
    }
    case "scroll": {
      const over = Math.max(Math.abs(sample.overX), Math.abs(sample.overY))
      return {
        ...state,
        scrolled: state.scrolled || sample.x !== 0 || sample.y !== 0,
        maxOverscroll: Math.max(state.maxOverscroll, over),
      }
    }
    case "gesture":
      /* The fingers' pinch, kept apart from the chrome's zoom: WebKit fires
         it for a pinch the page cancels too. */
      return { ...state, gestured: state.gestured || Math.abs(sample.scale - 1) > 0.001, gestureScale: Math.max(state.gestureScale, sample.scale) }
  }
}

const tenths = (n: number): number => Math.round(n * 10) / 10

const rateOf = (rate: Rate, api: ApiPresence): MoveRate => {
  const plainHz = rate.intervals === 0 || rate.span <= 0 ? null : (rate.intervals / rate.span) * 1000
  const coalescedHz = plainHz === null || api !== "present" || rate.coalescedMoves === 0 ? null : plainHz * (rate.coalesced / rate.coalescedMoves)
  return { moves: rate.moves, plainHz: plainHz === null ? null : tenths(plainHz), coalescedHz: coalescedHz === null ? null : tenths(coalescedHz) }
}

const frameHzOf = (frames: readonly number[]): number | null => {
  const intervals = frames
    .slice(1)
    .map((t, index) => t - frames[index]!)
    .filter((interval) => interval > 0 && interval <= FRAME_STALL_MS)
    .sort((a, b) => a - b)
  const median = intervals[Math.floor(intervals.length / 2)]
  return median === undefined ? null : tenths(1000 / median)
}

/** What the state says, for the screen. */
export const probeSummary = (state: ProbeState): ProbeSummary => {
  const moves: Record<string, MoveRate> = {}
  for (const [key, rate] of Object.entries(state.rates)) {
    if (!key.endsWith(" hover")) moves[key] = rateOf(rate, state.coalescedApi)
  }
  return {
    pointerTypes: state.pointerTypes,
    moves,
    coalescedApi: state.coalescedApi,
    predicted: { api: state.predictedApi, moves: state.predictedMoves, most: state.predictedMost },
    frameHz: frameHzOf(state.frames),
    pressure: state.pressure,
    tilt: state.tiltX === null || state.tiltY === null ? null : { x: state.tiltX, y: state.tiltY },
    hover: rateOf(state.rates[rateKey("pen", false)] ?? NO_RATE, state.coalescedApi),
    contacts: state.contacts,
    fingertip: state.smallest,
    palm: state.widest,
    taps: state.taps,
    doubleClicks: state.doubleClicks,
    chrome: {
      pinched: state.maxScale > 1.001,
      maxScale: Math.round(state.maxScale * 100) / 100,
      gesture: { seen: state.gestured, maxScale: Math.round(state.gestureScale * 100) / 100 },
      rubberBanded: state.maxOverscroll > 0,
      maxOverscroll: Math.round(state.maxOverscroll),
      scrolled: state.scrolled,
      viewportShrank: state.viewportHeight === null ? null : Math.round(state.viewportHeight.atMount - state.viewportHeight.lowest),
    },
  }
}

/** The summary of a whole recording. */
export const summarizeProbe = (samples: readonly ProbeSample[]): ProbeSummary => probeSummary(samples.reduce(probeStep, PROBE_START))

/** A pointer event as a sample. The coalesced and predicted counts are
 *  read on a pointermove alone, where they mean something. */
export const pointerSample = (event: PointerEvent): ProbeSample => {
  const move = event.type === "pointermove"
  const coalesced = move && typeof event.getCoalescedEvents === "function" ? event.getCoalescedEvents().length : null
  const predicted = move && typeof event.getPredictedEvents === "function" ? event.getPredictedEvents().length : null
  return {
    kind: "pointer",
    type: event.type as ProbePointerType,
    pointerType: event.pointerType || "mouse",
    pointerId: event.pointerId,
    t: event.timeStamp,
    buttons: event.buttons,
    pressure: event.pressure,
    tiltX: event.tiltX,
    tiltY: event.tiltY,
    width: event.width,
    height: event.height,
    coalesced,
    predicted,
  }
}

/** What scrolls: the document (the window's offset against the scrolling
 *  element's size) or an element of the page, such as the mobile page's
 *  root, whose scroll events never reach the window without capture. */
export type Scroller = {
  readonly scrollLeft: number
  readonly scrollTop: number
  readonly scrollWidth: number
  readonly scrollHeight: number
  readonly clientWidth: number
  readonly clientHeight: number
}

const overscroll = (at: number, max: number): number => (at < 0 ? at : at > max ? at - max : 0)

/** A scroll as a sample: where the scroller is, and how far past its edges. */
export const scrollSample = (t: number, scroller: Scroller): ProbeSample => {
  const maxX = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
  const maxY = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
  return { kind: "scroll", t, x: scroller.scrollLeft, y: scroller.scrollTop, overX: overscroll(scroller.scrollLeft, maxX), overY: overscroll(scroller.scrollTop, maxY) }
}

/** The five-minute script BD-52 runs on the device, printed on the page in
 *  one line so the band stays short: each step, terse, headed by its name. */
export const PROBE_SCRIPT: readonly string[] = [
  "Handwriting: write a line, slowly and then fast",
  "A resting palm: two seconds on the sheet, then lift",
  "A fingertip tap: tap a box",
  "Hover: the Pencil just above the sheet, moving",
  "A double-tap edit: on a box; do the editor and the keyboard appear?",
  "A pinch on the chrome: on the sidebar or the strip, then drag the page up and down",
]
