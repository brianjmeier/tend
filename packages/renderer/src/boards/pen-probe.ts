
export type ProbeMode = "pen"

export const PROBE_QUERY = "probe"

export const probeFromSearch = (search: string): ProbeMode | undefined =>
  new URLSearchParams(search).get(PROBE_QUERY) === "pen" ? "pen" : undefined

export type ProbePointerType = "pointerdown" | "pointermove" | "pointerup" | "pointercancel"

export type ProbeSample =
  | {
      readonly kind: "pointer"
      readonly type: ProbePointerType
      readonly pointerType: string
      readonly pointerId: number
      readonly t: number
      readonly buttons: number
      readonly pressure: number
      readonly tiltX: number
      readonly tiltY: number
      readonly width: number
      readonly height: number
      readonly coalesced: number | null
      readonly predicted: number | null
    }
  | { readonly kind: "dblclick"; readonly t: number }
  | { readonly kind: "frame"; readonly t: number }
  | { readonly kind: "viewport"; readonly t: number; readonly scale: number; readonly width: number; readonly height: number }
  | { readonly kind: "scroll"; readonly t: number; readonly x: number; readonly y: number; readonly overX: number; readonly overY: number }
  | { readonly kind: "gesture"; readonly t: number; readonly scale: number }

export type Range = { readonly min: number; readonly max: number }
export type UnzoomedHeight = { readonly atMount: number; readonly lowest: number }
export type Contact = { readonly width: number; readonly height: number }
export type ApiPresence = "present" | "absent" | "unseen"

export type MoveRate = {
  readonly moves: number
  readonly plainHz: number | null
  readonly coalescedHz: number | null
}

export type ProbeSummary = {
  readonly pointerTypes: readonly string[]
  readonly moves: Readonly<Record<string, MoveRate>>
  readonly coalescedApi: ApiPresence
  readonly predicted: { readonly api: ApiPresence; readonly moves: number; readonly most: number }
  readonly frameHz: number | null
  readonly pressure: Range | null
  readonly tilt: { readonly x: Range; readonly y: Range } | null
  readonly hover: MoveRate
  readonly contacts: number
  readonly fingertip: Contact | null
  readonly palm: Contact | null
  readonly taps: number
  readonly doubleClicks: number
  readonly chrome: {
    readonly pinched: boolean
    readonly maxScale: number
    readonly gesture: { readonly seen: boolean; readonly maxScale: number }
    readonly rubberBanded: boolean
    readonly maxOverscroll: number
    readonly scrolled: boolean
    readonly viewportShrank: number | null
  }
}

export const RUN_GAP_MS = 250
const FRAMES_KEPT = 121
const FRAME_STALL_MS = 100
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
  readonly rates: Readonly<Record<string, Rate>>
  readonly runs: Readonly<Record<number, Run>>
  readonly coalescedApi: ApiPresence
  readonly predictedApi: ApiPresence
  readonly predictedMoves: number
  readonly predictedMost: number
  readonly frames: readonly number[]
  readonly pressure: Range | null
  readonly tiltX: Range | null
  readonly tiltY: Range | null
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

const fell = (held: UnzoomedHeight | null, height: number): UnzoomedHeight =>
  held === null ? { atMount: height, lowest: height } : { ...held, lowest: Math.min(held.lowest, height) }

const area = (contact: Contact): number => contact.width * contact.height

const presence = (held: ApiPresence, seen: boolean): ApiPresence => (held === "present" || seen ? "present" : "absent")

const withoutKey = <K extends PropertyKey, V>(record: Readonly<Record<K, V>>, key: K): Readonly<Record<K, V>> => {
  const { [key]: _, ...rest } = record
  return rest as Readonly<Record<K, V>>
}

const penRanges = (state: ProbeState, sample: Extract<ProbeSample, { kind: "pointer" }>): ProbeState => ({
  ...state,
  pressure: widen(state.pressure, sample.pressure),
  tiltX: widen(state.tiltX, sample.tiltX),
  tiltY: widen(state.tiltY, sample.tiltY),
})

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
  const moved: ProbeState = {
    ...state,
    rates: { ...state.rates, [key]: rate },
    runs: { ...state.runs, [sample.pointerId]: { t: sample.t, down } },
    coalescedApi: presence(state.coalescedApi, sample.coalesced !== null),
    predictedApi: presence(state.predictedApi, sample.predicted !== null),
    predictedMoves: state.predictedMoves + ((sample.predicted ?? 0) > 0 ? 1 : 0),
    predictedMost: Math.max(state.predictedMost, sample.predicted ?? 0),
  }
  return sample.pointerType === "pen" && down ? penRanges(moved, sample) : moved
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
    case "pointerdown": {
      const tapped = { ...contacts, taps: contacts.taps + (sample.pointerType === "touch" ? 1 : 0) }
      return sample.pointerType === "pen" ? penRanges(tapped, sample) : tapped
    }
    case "pointerup":
    case "pointercancel":
      return sample.pointerId in contacts.runs ? { ...contacts, runs: withoutKey(contacts.runs, sample.pointerId) } : contacts
  }
}

export const probeStep = (state: ProbeState, sample: ProbeSample): ProbeState => {
  switch (sample.kind) {
    case "pointer":
      return pointerStep(state, sample)
    case "dblclick":
      return { ...state, doubleClicks: state.doubleClicks + 1 }
    case "frame":
      return { ...state, frames: state.frames.length < FRAMES_KEPT ? [...state.frames, sample.t] : [...state.frames.slice(1), sample.t] }
    case "viewport": {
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
      return { ...state, gestured: state.gestured || Math.abs(sample.scale - 1) > 0.001, gestureScale: Math.max(state.gestureScale, sample.scale) }
  }
}

const tenths = (n: number): number => Math.round(n * 10) / 10
const hundredths = (n: number): number => Math.round(n * 100) / 100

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
      maxScale: hundredths(state.maxScale),
      gesture: { seen: state.gestured, maxScale: hundredths(state.gestureScale) },
      rubberBanded: state.maxOverscroll > 0,
      maxOverscroll: Math.round(state.maxOverscroll),
      scrolled: state.scrolled,
      viewportShrank: state.viewportHeight === null ? null : Math.round(state.viewportHeight.atMount - state.viewportHeight.lowest),
    },
  }
}

export const summarizeProbe = (samples: readonly ProbeSample[]): ProbeSummary => probeSummary(samples.reduce(probeStep, PROBE_START))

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

export type Scroller = {
  readonly scrollLeft: number
  readonly scrollTop: number
  readonly scrollWidth: number
  readonly scrollHeight: number
  readonly clientWidth: number
  readonly clientHeight: number
}

const overscroll = (at: number, max: number): number => (at < 0 ? at : at > max ? at - max : 0)

export const scrollSample = (t: number, scroller: Scroller): ProbeSample => {
  const maxX = Math.max(0, scroller.scrollWidth - scroller.clientWidth)
  const maxY = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
  return { kind: "scroll", t, x: scroller.scrollLeft, y: scroller.scrollTop, overX: overscroll(scroller.scrollLeft, maxX), overY: overscroll(scroller.scrollTop, maxY) }
}

export const PROBE_SCRIPT: readonly string[] = [
  "Handwriting: write a line, slowly and then fast",
  "A resting palm: two seconds on the sheet, then lift",
  "A fingertip tap: tap a box",
  "Hover: the Pencil just above the sheet, moving",
  "A double-tap edit: on a box; do the editor and the keyboard appear?",
  "A pinch on the chrome: on the sidebar or the strip, then drag the page up and down",
]
