import {
  ArrowUpRight,
  Circle,
  Eraser,
  Pen,
  Square,
  Type,
  X,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  TendMutationError,
  type TendArtifactCanvasMarks,
  type TendArtifactComponent,
  type TendArtifactDocument,
  type TendArtifactJsonValue,
  type TendArtifactInteraction,
  type TendArtifactSummary,
  type TendArtifactView,
} from "./client"

const maximumRenderedComponents = 512

// The drawn checkbox, ported verbatim from the landing vignettes
// (site/index.html `.bp-item` figures): freehand cubic paths, no straight
// lines. The box varies by component so a column of them reads hand-authored.
const checkboxPaths = [
  "M4.2 4 C 9.5 4.4, 14 3.6, 18.3 4.2 C 18.1 8.5, 18.6 13.5, 18.2 17.8 C 13.5 17.6, 9 18.3, 4.5 17.9 C 4.4 13, 3.9 8.5, 4.2 4 Z",
  "M4 4.5 C 9 3.5, 14 4, 18.5 3.8 C 18.8 8, 18.4 13, 18.6 17.5 C 14 18.4, 8.5 17.8, 4.3 18.2 C 3.8 13.5, 4.2 9, 4 4.5 Z",
  "M4 4.2 C 8.8 3.8, 14.2 4.3, 18.4 4 C 18.7 8.8, 18.2 13.2, 18.5 17.6 C 13.8 18, 9 17.7, 4.4 18.1 C 4.1 13.4, 4.3 8.8, 4 4.2 Z",
  "M4.3 4.4 C 9 4, 13.8 4.5, 18.2 4.1 C 18.4 8.6, 18 13.4, 18.3 17.7 C 13.6 17.9, 9.2 17.5, 4.5 18 C 4.2 13.3, 4.5 8.9, 4.3 4.4 Z",
] as const
const tickPaths = [
  "M6.8 11.5 C 8.2 12.8, 9.2 14.2, 10.5 15.5 C 12.5 11.5, 15 7.8, 17.8 4.8",
  "M6.5 11 C 8 12.5, 9 14, 10.3 15.2 C 12.3 11.8, 14.6 8, 17.5 4.5",
] as const

// Freehand frames for interactive controls (buttons), same idiom as the
// sketch boxes: cubic wobble, no straight lines. Stretched to the button's
// box via preserveAspectRatio="none"; vector-effect keeps the ink width
// honest. The variant is picked per component so a row of buttons doesn't
// repeat the identical wobble.
const actionFramePaths = [
  "M7 7.5 C 45 5.5, 105 8.5, 153 6.5 C 155.5 15, 154.5 28, 153 37 C 108 39, 50 37, 7.5 38.5 C 5.5 29, 6.5 16, 7 7.5 Z",
  "M6.5 8 C 50 6.5, 100 5.5, 153.5 7.5 C 154.5 17, 155.5 27, 154 36.5 C 102 38.5, 52 39.5, 7 37.5 C 6 27, 5.5 17, 6.5 8 Z",
  "M7.5 7 C 52 8, 108 6, 152.5 7.5 C 154 16, 153.5 29, 154.5 37.5 C 104 36.5, 54 38.5, 6.5 37 C 7.5 27, 6 17, 7.5 7 Z",
] as const

const strokeVariant = (seed: string, length: number): number => {
  let hash = 0
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0
  }
  return hash % length
}

const ActionFrame = ({ seed }: { readonly seed: string }) => (
  <svg
    className="artifact-action__frame"
    viewBox="0 0 160 44"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <path
      d={actionFramePaths[strokeVariant(seed, actionFramePaths.length)]}
      vectorEffect="non-scaling-stroke"
    />
  </svg>
)

const stringProperty = (
  component: TendArtifactComponent,
  key: string,
): string | undefined => {
  const value = component.properties?.[key]
  return typeof value === "string" ? value : undefined
}

const numberProperty = (
  component: TendArtifactComponent,
  key: string,
): number | undefined => {
  const value = component.properties?.[key]
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined
}

/**
 * The dashed box a component degrades to. `reason` is Tend's own machine print
 * — it names the property that is missing or malformed so a board author can
 * read the fix off the screen instead of guessing at a blank frame. It never
 * echoes authored values, only property names.
 */
const componentFallback = (kind?: string, reason?: string) => (
  <div className="artifact-component-fallback" role="note">
    <span>
      {kind === undefined
        ? "This component could not be rendered."
        : `Unsupported component: ${kind}`}
    </span>
    {reason === undefined ? null : (
      <span className="artifact-component-fallback__reason">{reason}</span>
    )}
  </div>
)

// "checkbox: needs `label` and `binding`" — one voice for every degraded
// component.
const needs = (type: string, detail: string) => `${type}: needs ${detail}`

// ————— the canvas board —————
// The successor surface: the whole board is one shared drawing. Both parties
// mark the same space with the same element grammar; what a mark means is
// decided by whoever looks at it. The renderer draws agent and user elements
// identically on purpose.

type CanvasElementRecord = Readonly<Record<string, TendArtifactJsonValue>>

const asCanvasElements = (
  value: TendArtifactJsonValue | undefined,
): readonly CanvasElementRecord[] =>
  Array.isArray(value)
    ? value.filter(
        (element): element is CanvasElementRecord =>
          typeof element === "object" &&
          element !== null &&
          !Array.isArray(element),
      )
    : []

const canvasNumber = (value: TendArtifactJsonValue | undefined): number =>
  typeof value === "number" && Number.isFinite(value) ? value : 0

/**
 * The one canvas that IS this document, when the authored content is exactly
 * a single canvas — the shape the successor board writes. Legacy component
 * documents return undefined and take the component walk unchanged.
 */
const soleCanvasComponent = (
  document: TendArtifactDocument,
): TendArtifactComponent | undefined => {
  const byId = new Map(
    document.components.map((component) => [component.id, component]),
  )
  const root = byId.get(document.rootComponentId)
  if (root === undefined) return undefined
  if (root.type === "canvas") return root
  if (root.type !== "stack") return undefined
  const children = (root.children ?? [])
    .map((childId) => byId.get(childId))
    .filter((child): child is TendArtifactComponent => child !== undefined)
  return children.length === 1 && children[0]!.type === "canvas"
    ? children[0]
    : undefined
}

/**
 * The canvas bitmap is outside CSS reach, so the landing board language —
 * warm paper, dot grid, four inks — is read off the theme tokens at repaint
 * time. Elements keep their stored hex; the theme decides what that hex
 * looks like, so one board reads natively in both themes.
 */
export interface CanvasInkTheme {
  readonly paper: string
  readonly grid: string
  readonly inks: Readonly<Record<string, string>>
}

const canvasInkTokens = {
  "#1a1a1a": "--ink",
  "#b3372f": "--brick",
  "#2a5aa8": "--accent",
  "#2f7d44": "--green",
} as const

const canvasInkFallback: CanvasInkTheme = {
  paper: "#fffdf8",
  grid: "rgb(93 90 86 / 14%)",
  inks: {
    "#1a1a1a": "#202022",
    "#b3372f": "#a2543f",
    "#2a5aa8": "#2653c5",
    "#2f7d44": "#386b34",
  },
}

const readCanvasInkTheme = (surface: HTMLElement): CanvasInkTheme => {
  const style = getComputedStyle(surface)
  const token = (name: string, fallback: string): string => {
    const value = style.getPropertyValue(name).trim()
    return value === "" ? fallback : value
  }
  const inks: Record<string, string> = {}
  for (const [stored, name] of Object.entries(canvasInkTokens)) {
    inks[stored] = token(name, canvasInkFallback.inks[stored]!)
  }
  return {
    paper: token("--canvas-paper", canvasInkFallback.paper),
    grid: token("--canvas-grid", canvasInkFallback.grid),
    inks,
  }
}

const hexLuminance = (color: string): number | undefined => {
  const match = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.exec(color)
  if (match === null) return undefined
  const raw = match[1]!
  const digits =
    raw.length === 3 ? [...raw].map((digit) => digit + digit).join("") : raw
  const channel = (offset: number): number => {
    const value = Number.parseInt(digits.slice(offset, offset + 2), 16) / 255
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}

// An element outside the palette keeps its authored color unless it would
// sink into the paper — near-invisible ink helps nobody, so it falls back
// to the theme ink rather than vanishing.
export const resolveCanvasInk = (
  theme: CanvasInkTheme,
  color: unknown,
): string => {
  const stored = typeof color === "string" ? color.toLowerCase() : "#1a1a1a"
  const themed = theme.inks[stored]
  if (themed !== undefined) return themed
  const paper = hexLuminance(theme.paper)
  const authored = hexLuminance(stored)
  if (paper === undefined || authored === undefined) return stored
  const contrast =
    (Math.max(paper, authored) + 0.05) / (Math.min(paper, authored) + 0.05)
  return contrast < 1.8 ? (theme.inks["#1a1a1a"] ?? stored) : stored
}

// Glance lines live in the DOM, where the theme tokens apply themselves;
// an authored color outside the palette falls back to the theme ink.
const canvasGlanceColor = (color: unknown): string => {
  const stored = typeof color === "string" ? color.toLowerCase() : "#1a1a1a"
  const token = (canvasInkTokens as Readonly<Record<string, string>>)[stored]
  return token === undefined ? "var(--ink)" : `var(${token})`
}

/**
 * Texture is authorship. Both hands hold the same tools and the same four
 * inks; what differs is the mark itself — the user's marks print (solid
 * line, upright type) and the agent's are sketched (wobbled double-pass
 * ink, handwriting). The daemon stamps `author` on merge and the surface
 * stamps local drafts, so a mark reads the same before and after it lands.
 */
export const canvasMarkVoice = (
  element: CanvasElementRecord,
): "print" | "sketch" => (element.author === "user" ? "print" : "sketch")

// The wobble must survive repaints unchanged — the surface repaints on every
// render, and jitter that reseeded would shimmer. Seeded per element from
// its geometry; mulberry32 underneath.
const sketchRandom = (seed: string): (() => number) => {
  let state = 0
  for (let index = 0; index < seed.length; index += 1) {
    state = (state * 31 + seed.charCodeAt(index)) >>> 0
  }
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const sketchSeed = (element: CanvasElementRecord): string =>
  [
    element.kind,
    canvasNumber(element.x ?? element.x1),
    canvasNumber(element.y ?? element.y1),
    canvasNumber(element.w ?? element.x2),
    canvasNumber(element.h ?? element.y2),
  ].join(":")

/**
 * Two pens, one landing-page hand. Shapes from either author are DRAWN —
 * bowed lines, corners that overshoot, ovals that close past a full turn —
 * but the agent holds charcoal (loose, doubled) and the user a fineliner
 * (one firm pass, a quieter waver), so authorship stays readable inside
 * the same idiom.
 */
interface SketchPen {
  readonly passes: readonly number[]
  readonly bow: number
  readonly jitter: number
  readonly overshoot: number
  readonly ellipseWobble: number
}

const sketchPenFor = (voice: "print" | "sketch"): SketchPen =>
  voice === "sketch"
    ? { passes: [0.95, 0.5], bow: 2.8, jitter: 1.5, overshoot: 5, ellipseWobble: 0.07 }
    : { passes: [1], bow: 1.2, jitter: 0.6, overshoot: 2.5, ellipseWobble: 0.03 }

// One hand-drawn line, the rough.js idea: the middle bows off-axis, the
// endpoints miss and overshoot a little, and every coordinate carries its
// own jitter — a drawn stroke, not a plotted one.
const sketchLine = (
  context: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  random: () => number,
  pen: SketchPen,
): void => {
  const dx = x2 - x1
  const dy = y2 - y1
  const length = Math.hypot(dx, dy) || 1
  const perpX = -dy / length
  const perpY = dx / length
  const bow = Math.min(pen.bow, length / 12) * (random() < 0.5 ? -1 : 1)
  const jitter = () => (random() - 0.5) * pen.jitter * 2
  const overshootT = (pen.overshoot * random()) / length
  const point = (t: number, bowWeight: number): readonly [number, number] => [
    x1 + dx * t + perpX * bow * bowWeight + jitter(),
    y1 + dy * t + perpY * bow * bowWeight + jitter(),
  ]
  const [startX, startY] = point(-overshootT * 0.4, 0)
  const [controlAx, controlAy] = point(0.35, 0.95)
  const [controlBx, controlBy] = point(0.72, 0.8)
  const [endX, endY] = point(1 + overshootT, 0)
  context.beginPath()
  context.moveTo(startX, startY)
  context.bezierCurveTo(controlAx, controlAy, controlBx, controlBy, endX, endY)
  context.stroke()
}

// A drawn oval: perturbed points around the ring, smoothed through their
// midpoints, running slightly past a full turn so the join overlaps the
// way a real pen closes a loop.
const sketchEllipseLoop = (
  context: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  random: () => number,
  pen: SketchPen,
): void => {
  const steps = 16
  const start = random() * Math.PI * 2
  const points: Array<readonly [number, number]> = []
  for (let step = 0; step <= steps; step += 1) {
    const angle = start + (step / steps) * Math.PI * 2 * 1.05
    const wobble = 1 + (random() - 0.5) * pen.ellipseWobble * 2
    points.push([
      centerX + Math.cos(angle) * radiusX * wobble,
      centerY + Math.sin(angle) * radiusY * wobble,
    ])
  }
  context.beginPath()
  context.moveTo(points[0]![0], points[0]![1])
  for (let index = 1; index < points.length - 1; index += 1) {
    const [pointX, pointY] = points[index]!
    const [nextX, nextY] = points[index + 1]!
    context.quadraticCurveTo(pointX, pointY, (pointX + nextX) / 2, (pointY + nextY) / 2)
  }
  context.stroke()
}

// Each pass re-misses the whole outline with its own alpha; the doubled
// line is what reads as charcoal, the single pass as fineliner.
const sketchPasses = (
  context: CanvasRenderingContext2D,
  pen: SketchPen,
  trace: () => void,
): void => {
  for (const alpha of pen.passes) {
    context.globalAlpha = alpha
    trace()
  }
  context.globalAlpha = 1
}

const drawCanvasElement = (
  context: CanvasRenderingContext2D,
  element: CanvasElementRecord,
  theme: CanvasInkTheme,
): void => {
  const color = resolveCanvasInk(theme, element.color)
  context.strokeStyle = color
  context.fillStyle = color
  context.lineJoin = "round"
  context.lineCap = "round"
  const sketch = canvasMarkVoice(element) === "sketch"
  const random = sketchRandom(sketchSeed(element))
  if (element.kind === "stroke" && Array.isArray(element.points)) {
    const points = element.points
    const width = canvasNumber(element.width) || 3
    const trace = (jitter: number) => {
      context.beginPath()
      for (const [index, point] of points.entries()) {
        if (!Array.isArray(point)) continue
        const x = canvasNumber(point[0]) + (random() - 0.5) * jitter
        const y = canvasNumber(point[1]) + (random() - 0.5) * jitter
        if (index === 0) context.moveTo(x, y)
        else context.lineTo(x, y)
      }
      context.stroke()
    }
    context.lineWidth = width
    trace(0)
    if (sketch) {
      // A faint echo a hair off the true path — pencil grain that never
      // moves the drawing itself.
      context.globalAlpha = 0.35
      context.lineWidth = width * 0.75
      trace(2.6)
      context.globalAlpha = 1
    }
  } else if (element.kind === "rect") {
    const x = canvasNumber(element.x)
    const y = canvasNumber(element.y)
    const w = canvasNumber(element.w)
    const h = canvasNumber(element.h)
    const pen = sketchPenFor(sketch ? "sketch" : "print")
    context.lineWidth = sketch ? 2.25 : 2.4
    sketchPasses(context, pen, () => {
      sketchLine(context, x, y, x + w, y, random, pen)
      sketchLine(context, x + w, y, x + w, y + h, random, pen)
      sketchLine(context, x + w, y + h, x, y + h, random, pen)
      sketchLine(context, x, y + h, x, y, random, pen)
    })
  } else if (element.kind === "ellipse") {
    const rx = canvasNumber(element.w) / 2
    const ry = canvasNumber(element.h) / 2
    const cx = canvasNumber(element.x) + rx
    const cy = canvasNumber(element.y) + ry
    const pen = sketchPenFor(sketch ? "sketch" : "print")
    context.lineWidth = sketch ? 2.25 : 2.4
    sketchPasses(context, pen, () =>
      sketchEllipseLoop(context, cx, cy, rx, ry, random, pen),
    )
  } else if (element.kind === "arrow") {
    const x1 = canvasNumber(element.x1)
    const y1 = canvasNumber(element.y1)
    const x2 = canvasNumber(element.x2)
    const y2 = canvasNumber(element.y2)
    const pen = sketchPenFor(sketch ? "sketch" : "print")
    context.lineWidth = sketch ? 2.25 : 2.4
    const angle = Math.atan2(y2 - y1, x2 - x1)
    const headLength = 13
    const headLeft = [
      x2 - headLength * Math.cos(angle - 0.42),
      y2 - headLength * Math.sin(angle - 0.42),
    ] as const
    const headRight = [
      x2 - headLength * Math.cos(angle + 0.5),
      y2 - headLength * Math.sin(angle + 0.5),
    ] as const
    sketchPasses(context, pen, () =>
      sketchLine(context, x1, y1, x2, y2, random, pen),
    )
    // The open V head is drawn once even in charcoal — a doubled head
    // clots into a smudge at this size.
    sketchLine(context, x2, y2, headLeft[0], headLeft[1], random, pen)
    sketchLine(context, x2, y2, headRight[0], headRight[1], random, pen)
  } else if (element.kind === "text" && typeof element.text === "string") {
    const size = canvasNumber(element.size) || 16
    // Three voices on one board: machine receipts print in mono, the agent
    // handwrites, the user types — so a glance tells whose note it is.
    context.font =
      element.mono === true
        ? `${size}px ui-monospace, "SF Mono", Menlo, monospace`
        : sketch
          ? `${size}px "Caveat", cursive, sans-serif`
          : `${size}px ui-sans-serif, -apple-system, "Segoe UI", sans-serif`
    context.textBaseline = "top"
    context.fillText(element.text, canvasNumber(element.x), canvasNumber(element.y))
  }
}

const canvasElementHit = (
  element: CanvasElementRecord,
  x: number,
  y: number,
): boolean => {
  const pad = 8
  if (element.kind === "stroke" && Array.isArray(element.points)) {
    return element.points.some(
      (point) =>
        Array.isArray(point) &&
        Math.hypot(canvasNumber(point[0]) - x, canvasNumber(point[1]) - y) <
          pad + (canvasNumber(element.width) || 3),
    )
  }
  if (element.kind === "text" && typeof element.text === "string") {
    const size = canvasNumber(element.size) || 16
    const width = (element.text.length * size) / 1.8
    return (
      x >= canvasNumber(element.x) - pad &&
      x <= canvasNumber(element.x) + width + pad &&
      y >= canvasNumber(element.y) - pad &&
      y <= canvasNumber(element.y) + size + pad
    )
  }
  if (element.kind === "arrow") {
    const x1 = canvasNumber(element.x1)
    const y1 = canvasNumber(element.y1)
    const x2 = canvasNumber(element.x2)
    const y2 = canvasNumber(element.y2)
    const length = Math.hypot(x2 - x1, y2 - y1) || 1
    const distance =
      Math.abs((y2 - y1) * x - (x2 - x1) * y + x2 * y1 - y2 * x1) / length
    return (
      distance < pad &&
      x >= Math.min(x1, x2) - pad &&
      x <= Math.max(x1, x2) + pad
    )
  }
  return (
    x >= canvasNumber(element.x) - pad &&
    x <= canvasNumber(element.x) + canvasNumber(element.w) + pad &&
    y >= canvasNumber(element.y) - pad &&
    y <= canvasNumber(element.y) + canvasNumber(element.h) + pad
  )
}

// Un-sent marks survive the renderer's remount-per-revision (the board surface
// is keyed on revision upstream) by parking here between mounts, keyed by the
// surface's identity. Cleared when a hand-back lands.
const canvasPendingCache = new Map<
  string,
  {
    readonly adds: readonly CanvasElementRecord[]
    readonly removed: ReadonlySet<number>
  }
>()

const canvasInkColors = ["#1a1a1a", "#b3372f", "#2a5aa8", "#2f7d44"] as const

// The user's toolset IS the agent's element grammar — every kind the agent
// can put on the board, the user can draw by hand, plus erase. Accessible
// names stay the plain kind words; the icon is just the face.
const canvasToolset = [
  { id: "pen", hint: "Draw", key: "p", Icon: Pen },
  { id: "rect", hint: "Rectangle", key: "r", Icon: Square },
  { id: "ellipse", hint: "Ellipse", key: "o", Icon: Circle },
  { id: "arrow", hint: "Arrow", key: "a", Icon: ArrowUpRight },
  { id: "text", hint: "Note", key: "t", Icon: Type },
  { id: "erase", hint: "Erase", key: "e", Icon: Eraser },
] as const

type CanvasToolId = (typeof canvasToolset)[number]["id"]

const canvasToolForKey = new Map<string, CanvasToolId>(
  canvasToolset.map((tool) => [tool.key, tool.id]),
)

const canvasInkNames: Readonly<Record<string, string>> = {
  "#1a1a1a": "ink",
  "#b3372f": "brick",
  "#2a5aa8": "cobalt",
  "#2f7d44": "green",
}

function CanvasBoardSurface({
  component,
  interactive,
  pendingKey,
  onHandBack,
}: {
  readonly component: TendArtifactComponent
  readonly interactive: boolean
  readonly pendingKey: string
  readonly onHandBack?: (
    add: readonly CanvasElementRecord[],
    removeIndexes: readonly number[],
  ) => Promise<void>
}) {
  const width = canvasNumber(component.properties?.width) || 800
  const height = canvasNumber(component.properties?.height) || 500
  const documentElements = asCanvasElements(component.properties?.elements)
  const surfaceRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const draftRef = useRef<CanvasElementRecord | undefined>(undefined)
  // Where a shape drag started; the draft's x/y move as the drag crosses
  // its own anchor, so the press point has to live outside the draft.
  const shapeAnchorRef = useRef<readonly [number, number] | undefined>(undefined)
  const [tool, setTool] = useState<CanvasToolId>("pen")
  const [ink, setInk] = useState<string>(canvasInkColors[0])
  const [pickerOpen, setPickerOpen] = useState(false)
  // The side island is the tall-board luxury. On a cramped board (the
  // sidebar's tile) a vertical overlay would blanket the paper's left edge
  // and eat presses, so the tools fall back to a compact row above the
  // drawing — in flow, covering nothing.
  const [toolsRow, setToolsRow] = useState(false)
  useEffect(() => {
    const wrap = wrapRef.current
    if (wrap === null || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => {
      setToolsRow(wrap.clientHeight < 280)
    })
    observer.observe(wrap)
    return () => observer.disconnect()
  }, [])
  const [pending, setPending] = useState<{
    readonly adds: readonly CanvasElementRecord[]
    readonly removed: ReadonlySet<number>
  }>(() => canvasPendingCache.get(pendingKey) ?? { adds: [], removed: new Set() })
  const [textEntry, setTextEntry] = useState<
    { readonly x: number; readonly y: number } | undefined
  >()
  const [textDraft, setTextDraft] = useState("")
  // Enter commits and unmounts the input, whose blur then fires commit again
  // before the state flush — this ref is what keeps one note one element.
  const textSettledRef = useRef(false)
  const [sending, setSending] = useState(false)
  const [note, setNote] = useState<
    { readonly kind: "sent" | "error"; readonly text: string } | undefined
  >()

  useEffect(() => {
    if (pending.adds.length === 0 && pending.removed.size === 0) {
      canvasPendingCache.delete(pendingKey)
    } else {
      canvasPendingCache.set(pendingKey, pending)
    }
  }, [pending, pendingKey])

  const repaint = () => {
    const surface = surfaceRef.current
    const context = surface?.getContext("2d")
    if (surface == null || context == null) return
    const theme = readCanvasInkTheme(surface)
    context.clearRect(0, 0, width, height)
    context.fillStyle = theme.paper
    context.fillRect(0, 0, width, height)
    // The landing board's dot grid, painted into the bitmap so exported
    // pixels carry the paper with them.
    context.fillStyle = theme.grid
    for (let gridY = 11; gridY < height; gridY += 22) {
      for (let gridX = 11; gridX < width; gridX += 22) {
        context.fillRect(gridX, gridY, 1.5, 1.5)
      }
    }
    documentElements.forEach((element, index) => {
      if (!pending.removed.has(index)) {
        drawCanvasElement(context, element, theme)
      }
    })
    for (const element of pending.adds) {
      drawCanvasElement(context, element, theme)
    }
    if (draftRef.current !== undefined) {
      drawCanvasElement(context, draftRef.current, theme)
    }
  }

  // Repaint follows the document and the local overlay; the draft repaints
  // inline during a drag without waiting for React.
  useEffect(repaint)

  const surfacePoint = (event: React.PointerEvent): readonly [number, number] => {
    const surface = surfaceRef.current!
    const box = surface.getBoundingClientRect()
    // A zero-size box (headless DOM, display: none) must still yield a real
    // coordinate — NaN here would poison an element and fail the hand-back.
    if (box.width <= 0 || box.height <= 0) return [0, 0]
    const x = Math.round(((event.clientX - box.left) / box.width) * width)
    const y = Math.round(((event.clientY - box.top) / box.height) * height)
    return [
      Math.min(width, Math.max(0, x)),
      Math.min(height, Math.max(0, y)),
    ]
  }

  // Hotkeys live on the board itself, never the window — the terminal
  // beside this surface owns the keyboard everywhere else. A press on the
  // canvas focuses the wrap, so the keys work the moment you start drawing.
  const handleKeyDown = (event: React.KeyboardEvent) => {
    if (!interactive) return
    if ((event.target as HTMLElement).tagName === "INPUT") return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const key = event.key.toLowerCase()
    if (key === "escape") {
      setPickerOpen(false)
      return
    }
    const toolForKey = canvasToolForKey.get(key)
    if (toolForKey !== undefined) {
      setTool(toolForKey)
      event.preventDefault()
      return
    }
    const inkIndex = Number.parseInt(key, 10) - 1
    if (inkIndex >= 0 && inkIndex < canvasInkColors.length) {
      setInk(canvasInkColors[inkIndex]!)
      event.preventDefault()
    }
  }

  const handlePointerDown = (event: React.PointerEvent) => {
    if (!interactive) return
    const [x, y] = surfacePoint(event)
    setNote(undefined)
    setPickerOpen(false)
    // Focus makes the hotkeys live — but never while a note entry is in
    // play: moving focus mid-press re-enters the blur/commit choreography
    // and the entry loses its keys (the mousedown-steal lesson, again).
    // When the text tool opens an entry, the entry's own autofocus keeps
    // the keyboard inside the wrap.
    if (textEntry === undefined && tool !== "text") {
      wrapRef.current?.focus({ preventScroll: true })
    }
    // Canvas presses keep the note entry's focus (mousedown's focus steal is
    // prevented on the surface), so the press itself is what settles an open
    // note — the job the browser's blur used to do.
    if (textEntry !== undefined) commitText()
    if (tool === "pen") {
      draftRef.current = {
        kind: "stroke",
        points: [[x, y]],
        width: 3,
        color: ink,
        author: "user",
      }
      surfaceRef.current?.setPointerCapture(event.pointerId)
    } else if (tool === "rect" || tool === "ellipse") {
      shapeAnchorRef.current = [x, y]
      draftRef.current = { kind: tool, x, y, w: 0, h: 0, color: ink, author: "user" }
      surfaceRef.current?.setPointerCapture(event.pointerId)
    } else if (tool === "arrow") {
      draftRef.current = {
        kind: "arrow",
        x1: x,
        y1: y,
        x2: x,
        y2: y,
        color: ink,
        author: "user",
      }
      surfaceRef.current?.setPointerCapture(event.pointerId)
    } else if (tool === "text") {
      textSettledRef.current = false
      setTextEntry({ x, y })
      setTextDraft("")
    } else {
      // Erase: a pending mark dies locally; a document element is erased by
      // index and travels with the next hand-back — erasing is speech.
      const pendingHit = [...pending.adds]
        .reverse()
        .findIndex((element) => canvasElementHit(element, x, y))
      if (pendingHit !== -1) {
        const at = pending.adds.length - 1 - pendingHit
        setPending((current) => ({
          adds: current.adds.filter((_, index) => index !== at),
          removed: current.removed,
        }))
        return
      }
      for (let index = documentElements.length - 1; index >= 0; index -= 1) {
        if (
          !pending.removed.has(index) &&
          canvasElementHit(documentElements[index]!, x, y)
        ) {
          setPending((current) => ({
            adds: current.adds,
            removed: new Set([...current.removed, index]),
          }))
          return
        }
      }
    }
  }

  const handlePointerMove = (event: React.PointerEvent) => {
    const draft = draftRef.current
    if (draft === undefined) return
    const [x, y] = surfacePoint(event)
    if (draft.kind === "stroke" && Array.isArray(draft.points)) {
      const points = draft.points as ReadonlyArray<readonly [number, number]>
      const last = points[points.length - 1]!
      if (Math.hypot(x - last[0], y - last[1]) < 3 || points.length >= 512) return
      draftRef.current = { ...draft, points: [...points, [x, y]] }
      repaint()
    } else if (draft.kind === "rect" || draft.kind === "ellipse") {
      const [anchorX, anchorY] = shapeAnchorRef.current ?? [
        canvasNumber(draft.x),
        canvasNumber(draft.y),
      ]
      draftRef.current = {
        ...draft,
        x: Math.min(anchorX, x),
        y: Math.min(anchorY, y),
        w: Math.abs(x - anchorX),
        h: Math.abs(y - anchorY),
      }
      repaint()
    } else if (draft.kind === "arrow") {
      draftRef.current = { ...draft, x2: x, y2: y }
      repaint()
    }
  }

  const handlePointerUp = () => {
    const draft = draftRef.current
    if (draft === undefined) return
    draftRef.current = undefined
    shapeAnchorRef.current = undefined
    // A press that never became a drag leaves nothing worth handing back —
    // a one-point stroke, a zero shape, an arrow going nowhere.
    const keep =
      draft.kind === "stroke"
        ? Array.isArray(draft.points) && draft.points.length >= 2
        : draft.kind === "rect" || draft.kind === "ellipse"
          ? Math.max(canvasNumber(draft.w), canvasNumber(draft.h)) >= 6
          : draft.kind === "arrow"
            ? Math.hypot(
                canvasNumber(draft.x2) - canvasNumber(draft.x1),
                canvasNumber(draft.y2) - canvasNumber(draft.y1),
              ) >= 6
            : false
    if (!keep) {
      repaint()
      return
    }
    setPending((current) => ({
      adds: [...current.adds, draft],
      removed: current.removed,
    }))
  }

  const commitText = () => {
    if (textSettledRef.current) return
    textSettledRef.current = true
    const trimmed = textDraft.trim()
    if (textEntry !== undefined && trimmed.length > 0) {
      setPending((current) => ({
        adds: [
          ...current.adds,
          {
            kind: "text",
            x: textEntry.x,
            y: textEntry.y,
            text: trimmed.slice(0, 300),
            size: 16,
            color: ink,
            author: "user",
          },
        ],
        removed: current.removed,
      }))
    }
    setTextEntry(undefined)
    setTextDraft("")
  }

  const pendingCount = pending.adds.length + pending.removed.size
  const handBack = () => {
    if (onHandBack === undefined || pendingCount === 0 || sending) return
    setSending(true)
    setNote(undefined)
    onHandBack(pending.adds, [...pending.removed])
      .then(() => {
        setPending({ adds: [], removed: new Set() })
        canvasPendingCache.delete(pendingKey)
        setNote({ kind: "sent", text: "Handed back." })
      })
      .catch((error) => {
        setNote({
          kind: "error",
          text:
            error instanceof TendMutationError
              ? error.message
              : "Tend could not hand these marks back. The board may have moved — it will refresh.",
        })
      })
      .finally(() => setSending(false))
  }

  const label = stringProperty(component, "label")

  // Landing-language strips: a glance is a handwritten line, not a bitmap.
  // A still canvas whose marks are all text renders them as text — and an
  // empty one renders nothing, so a session without a board shows no box.
  // The interactive board keeps its drawing surface either way.
  if (!interactive) {
    const textOnly = documentElements.every(
      (element) => element.kind === "text" && typeof element.text === "string",
    )
    if (textOnly) {
      if (documentElements.length === 0 && label === undefined) return null
      return (
        <div
          className="artifact-canvas artifact-canvas--glance"
          data-component-id={component.id}
        >
          {documentElements.map((element, index) => (
            <p
              key={index}
              className={`artifact-canvas__glance${
                element.mono === true ? " artifact-canvas__glance--mono" : ""
              }`}
              style={{ color: canvasGlanceColor(element.color) }}
            >
              {String(element.text)}
            </p>
          ))}
          {label === undefined ? null : (
            <p className="artifact-canvas__label">{label}</p>
          )}
        </div>
      )
    }
  }

  const handBackButton = !interactive ? null : (
    <button
      type="button"
      className="artifact-canvas__hand-back"
      disabled={pendingCount === 0 || sending}
      onClick={handBack}
    >
      {sending
        ? "handing back…"
        : pendingCount === 0
          ? "hand back"
          : `hand back (${pendingCount})`}
    </button>
  )

  const toolsIsland = !interactive ? null : (
    <div
      className={`artifact-canvas__tools${
        toolsRow ? " artifact-canvas__tools--row" : ""
      }`}
      role="toolbar"
      aria-orientation={toolsRow ? "horizontal" : "vertical"}
      aria-label="Board tools"
    >
      {canvasToolset.map(({ id, hint, key, Icon }) => (
        <button
          key={id}
          type="button"
          className={`artifact-canvas__tool${
            tool === id ? " artifact-canvas__tool--active" : ""
          }`}
          aria-label={id}
          title={`${hint} — ${key.toUpperCase()}`}
          aria-pressed={tool === id}
          onClick={() => setTool(id)}
        >
          <Icon size={15} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ))}
      <span className="artifact-canvas__divider" aria-hidden="true" />
      <button
        type="button"
        className="artifact-canvas__ink-toggle"
        aria-label="Ink color"
        title={`Ink — ${canvasInkNames[ink] ?? ink} (1–${canvasInkColors.length})`}
        aria-expanded={pickerOpen}
        onClick={() => setPickerOpen((open) => !open)}
      >
        <span
          // The stored hex is canonical; the face shows what that hex
          // draws as under the current theme.
          style={{
            backgroundColor: `var(${canvasInkTokens[ink as keyof typeof canvasInkTokens] ?? "--ink"})`,
          }}
          aria-hidden="true"
        />
      </button>
      {pickerOpen ? (
        <div className="artifact-canvas__palette" role="group" aria-label="Inks">
          {canvasInkColors.map((candidate, index) => (
            <button
              key={candidate}
              type="button"
              className={`artifact-canvas__swatch${
                ink === candidate ? " artifact-canvas__swatch--active" : ""
              }`}
              style={{ backgroundColor: `var(${canvasInkTokens[candidate]})` }}
              aria-label={`Ink ${candidate}`}
              title={`${canvasInkNames[candidate] ?? candidate} — ${index + 1}`}
              aria-pressed={ink === candidate}
              onClick={() => {
                setInk(candidate)
                setPickerOpen(false)
              }}
            />
          ))}
        </div>
      ) : null}
      {toolsRow ? handBackButton : null}
    </div>
  )

  return (
    <div className="artifact-canvas" data-component-id={component.id}>
      {toolsRow ? toolsIsland : null}
      <div
        className="artifact-canvas__wrap"
        ref={wrapRef}
        tabIndex={interactive ? 0 : undefined}
        onKeyDown={interactive ? handleKeyDown : undefined}
      >
        {toolsRow ? null : toolsIsland}
        {toolsRow ? null : handBackButton}
        <canvas
          ref={surfaceRef}
          className="artifact-canvas__surface"
          width={width}
          height={height}
          data-interactive={interactive ? "true" : undefined}
          // The compat mousedown that trails pointerdown would move focus to
          // the body, blurring the note entry the pointerdown just opened —
          // and blur unmounts it before a single key lands.
          onMouseDown={interactive ? (event) => event.preventDefault() : undefined}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
        />
        {textEntry === undefined ? null : (
          <input
            className="artifact-canvas__text-entry"
            style={{
              left: `${(textEntry.x / width) * 100}%`,
              top: `${(textEntry.y / height) * 100}%`,
            }}
            value={textDraft}
            autoFocus
            onInput={(event) => setTextDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") commitText()
              if (event.key === "Escape") {
                textSettledRef.current = true
                setTextEntry(undefined)
                setTextDraft("")
              }
            }}
            onBlur={commitText}
          />
        )}
      </div>
      {label === undefined ? null : (
        <p className="artifact-canvas__label">{label}</p>
      )}
      {note === undefined ? null : (
        <p
          className={`artifact-interaction-result artifact-interaction-result--${note.kind}`}
          role={note.kind === "error" ? "alert" : "status"}
        >
          {note.text}
        </p>
      )}
    </div>
  )
}

export function ArtifactRenderer({
  artifactId,
  artifactRevision,
  document,
  onInteract,
  onCanvasMarks,
  dispatchAction,
  onDataChange,
}: {
  readonly artifactId?: string
  readonly artifactRevision?: number
  readonly document: TendArtifactDocument
  readonly onInteract?: (interaction: TendArtifactInteraction) => Promise<void>
  // The hand-back rail for a canvas board: the user's drawn marks, merged into
  // the document daemon-side. Absent (context boards, fixtures) leaves every
  // canvas a still drawing.
  readonly onCanvasMarks?: (marks: TendArtifactCanvasMarks) => Promise<unknown>
  // Overrides where an action goes. Present for context boards and for a
  // context's inline region surface: the answer rides the context action rails
  // — `dispatchAction` takes the action id and the bound input values, ignoring
  // the artifact-interaction plumbing. Absent (session artifacts) leaves the
  // interaction path unchanged.
  readonly dispatchAction?: (
    actionId: string,
    data: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => Promise<void>
  // Reports every bound value in this surface whenever one changes, including
  // the defaults a `select` starts on. Present where the commit affordance is
  // Tend's own rather than a button in the author's document — the intake panel
  // at a context's door — so Move can send what the surface holds.
  readonly onDataChange?: (
    data: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => void
}) {
  const components = new Map(
    document.components.map((component) => [component.id, component]),
  )
  let renderedComponents = 0
  const [localData, setLocalData] = useState<
    Readonly<Record<string, TendArtifactJsonValue>>
  >(() => ({ ...document.data }))
  const [pendingComponentId, setPendingComponentId] = useState<string>()
  const [interactionResult, setInteractionResult] = useState<
    { readonly kind: "sent" | "error"; readonly text: string } | undefined
  >()

  const interactionEnabled =
    dispatchAction !== undefined ||
    (artifactId !== undefined &&
      artifactRevision !== undefined &&
      onInteract !== undefined)

  const dispatchInteraction = (
    componentId: string,
    actionId: string,
    data: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => {
    const send =
      dispatchAction !== undefined
        ? () => dispatchAction(actionId, data)
        : artifactId !== undefined &&
            artifactRevision !== undefined &&
            onInteract !== undefined
          ? () =>
              onInteract({
                artifactId,
                artifactRevision,
                componentId,
                actionId,
                data,
              })
          : undefined
    if (send === undefined) return
    setPendingComponentId(componentId)
    setInteractionResult(undefined)
    void send()
      .then(
        () => setInteractionResult({ kind: "sent", text: "Sent." }),
        (error) => {
          setInteractionResult({
            kind: "error",
            text:
              error instanceof TendMutationError
                ? error.message
                : "Tend could not send this action. Try again.",
          })
        },
      )
      .finally(() => setPendingComponentId(undefined))
  }

  const bindingFor = (component: TendArtifactComponent): string | undefined => {
    const binding = stringProperty(component, "binding")
    return binding !== undefined &&
      binding.length > 0 &&
      binding.length <= 128 &&
      binding.trim() === binding &&
      binding !== "__proto__"
      ? binding
      : undefined
  }

  const selectOptions = (
    component: TendArtifactComponent,
  ): readonly string[] | undefined => {
    const options = component.properties?.options
    // An empty option would collide with the empty value an unselected select
    // carries, so picking "no answer yet" would report the author's option
    // instead. The board compiler refuses that list; a session artifact reaches
    // this renderer without passing through it, so the check lives here too.
    return Array.isArray(options) &&
      options.length > 0 &&
      options.every((option) => typeof option === "string" && option !== "")
      ? (options as readonly string[])
      : undefined
  }

  const controlValue = (
    component: TendArtifactComponent,
    binding: string,
  ): TendArtifactJsonValue | undefined => {
    const current = localData[binding]
    if (component.type === "text-input") {
      return typeof current === "string" ? current : ""
    }
    if (component.type === "checkbox") return current === true
    if (component.type !== "select") return undefined
    const options = selectOptions(component)
    if (options === undefined) return undefined
    if (typeof current === "string") {
      // The blank choice is a real one: it takes an accidental pick back.
      return options.includes(current) ? current : undefined
    }
    // Untouched, so the author's `value` still stands — and where there is
    // none, the select holds nothing and answers nothing. A first option
    // nobody looked at used to ride out as the user's choice.
    const preselected = component.properties?.value
    return typeof preselected === "string" && options.includes(preselected)
      ? preselected
      : undefined
  }

  const updateLocalData = (
    binding: string,
    value: TendArtifactJsonValue,
  ) => {
    setInteractionResult(undefined)
    setLocalData((current) => ({ ...current, [binding]: value }))
  }

  const interactionData = (): Readonly<Record<string, TendArtifactJsonValue>> => {
    const data: Record<string, TendArtifactJsonValue> = {}
    for (const component of document.components) {
      if (!["text-input", "select", "checkbox"].includes(component.type)) {
        continue
      }
      const binding = bindingFor(component)
      if (binding !== undefined) {
        const value = controlValue(component, binding)
        if (value !== undefined) data[binding] = value
      }
    }
    return data
  }

  // Held in a ref so an inline callback cannot re-fire this on every render.
  const reportData = useRef(onDataChange)
  reportData.current = onDataChange
  useEffect(() => {
    reportData.current?.(interactionData())
    // The bound values are a function of these two and nothing else.
  }, [localData, document])

  const renderChildren = (
    component: TendArtifactComponent,
    path: ReadonlySet<string>,
  ) => {
    if (component.children === undefined) return null
    const isRow = component.type === "row"
    const children: React.ReactNode[] = []
    for (const [index, childId] of component.children.entries()) {
      if (renderedComponents >= maximumRenderedComponents) {
        children.push(
          <div className="artifact-component-child" key={`budget-${index}`}>
            {componentFallback(
              undefined,
              "Tend renders at most 512 components; the rest of this board was skipped.",
            )}
          </div>,
        )
        break
      }
      // Layout is composition: the document tree alone drives placement. The
      // one structured knob is a proportional weight on a row's own children.
      const child = components.get(childId)
      const weight =
        isRow && child !== undefined
          ? numberProperty(child, "weight")
          : undefined
      children.push(
        <div
          className="artifact-component-child"
          style={
            weight !== undefined && weight > 0
              ? { flexGrow: weight }
              : undefined
          }
          key={`${childId}-${index}`}
        >
          {renderComponent(childId, path)}
        </div>,
      )
    }
    return children
  }

  const renderComponent = (
    componentId: string,
    path: ReadonlySet<string>,
  ): React.ReactNode => {
    if (renderedComponents >= maximumRenderedComponents) {
      return componentFallback(
        undefined,
        "Tend renders at most 512 components; the rest of this board was skipped.",
      )
    }
    renderedComponents += 1
    if (path.has(componentId) || path.size >= 32) {
      return componentFallback(
        undefined,
        "This component nests itself, or nests deeper than 32 levels.",
      )
    }
    const component = components.get(componentId)
    if (component === undefined) {
      return componentFallback(
        undefined,
        "No component with this id is in the document.",
      )
    }
    const nextPath = new Set(path).add(componentId)
    const children = renderChildren(component, nextPath)

    if (component.type === "stack" || component.type === "row") {
      return (
        <div
          className={`artifact-${component.type}`}
          data-component-id={component.id}
        >
          {children}
        </div>
      )
    }

    if (component.type === "text-input") {
      const label = stringProperty(component, "label")
      const binding = bindingFor(component)
      if (label === undefined || binding === undefined) {
        return componentFallback(
          undefined,
          needs("text-input", "`label` and `binding`"),
        )
      }
      const value = controlValue(component, binding)
      return (
        <label className="artifact-field">
          <span>{label}</span>
          <input
            type="text"
            maxLength={512}
            disabled={pendingComponentId !== undefined}
            value={typeof value === "string" ? value : ""}
            onInput={(event) => updateLocalData(binding, event.currentTarget.value)}
          />
        </label>
      )
    }

    if (component.type === "select") {
      const label = stringProperty(component, "label")
      const binding = bindingFor(component)
      const options = selectOptions(component)
      if (label === undefined || binding === undefined || options === undefined) {
        return componentFallback(
          undefined,
          needs(
            "select",
            "`label`, `binding`, and an `options` list of non-empty strings",
          ),
        )
      }
      const value = controlValue(component, binding)
      return (
        <label className="artifact-field">
          <span>{label}</span>
          <select
            disabled={pendingComponentId !== undefined}
            // Empty until someone chooses. The blank stays in the list once they
            // have, so the choice is theirs to take back.
            value={typeof value === "string" ? value : ""}
            onChange={(event) => updateLocalData(binding, event.currentTarget.value)}
          >
            <option value="">Choose…</option>
            {options.map((option) => <option key={option} value={option}>{option}</option>)}
          </select>
        </label>
      )
    }

    if (component.type === "checkbox") {
      const label = stringProperty(component, "label")
      const binding = bindingFor(component)
      if (label === undefined || binding === undefined) {
        return componentFallback(undefined, needs("checkbox", "`label` and `binding`"))
      }
      const checked = localData[binding] === true
      const variant = strokeVariant(component.id, checkboxPaths.length)
      // The real input stays in the tree (focus, role, name); the drawn box is
      // freehand ink over it, so ticking one reads as the human writing rather
      // than filling in a form.
      return (
        <label className="artifact-checkbox">
          <input
            className="artifact-checkbox__input"
            type="checkbox"
            disabled={pendingComponentId !== undefined}
            checked={checked}
            onChange={(event) => updateLocalData(binding, event.currentTarget.checked)}
          />
          <svg
            className="artifact-checkbox__box"
            viewBox="0 0 22 22"
            aria-hidden="true"
          >
            <path d={checkboxPaths[variant]} />
            {checked ? (
              <path
                className="artifact-checkbox__tick"
                d={tickPaths[variant % tickPaths.length]}
              />
            ) : null}
          </svg>
          <span className="artifact-checkbox__label">{label}</span>
        </label>
      )
    }

    if (component.type === "button") {
      const label = stringProperty(component, "label")
      const actionId = stringProperty(component, "actionId")
      if (
        label === undefined ||
        actionId === undefined ||
        actionId.length > 64 ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(actionId)
      ) {
        return componentFallback(
          undefined,
          needs("button", "`label` and an `actionId` of [A-Za-z0-9][A-Za-z0-9._-]*"),
        )
      }
      return (
        <button
          className="artifact-action"
          type="button"
          disabled={!interactionEnabled || pendingComponentId !== undefined}
          onClick={() =>
            dispatchInteraction(component.id, actionId, interactionData())
          }
        >
          <ActionFrame seed={component.id} />
          <span className="artifact-action__label">
            {pendingComponentId === component.id ? "Sending…" : label}
          </span>
        </button>
      )
    }

    if (component.type === "canvas") {
      // A canvas inside a legacy component document renders as a still
      // drawing; only the sole-canvas board below is interactive.
      return (
        <CanvasBoardSurface
          component={component}
          interactive={false}
          pendingKey={`${artifactId ?? "inline"}:${component.id}:ro`}
        />
      )
    }

    return componentFallback(component.type)
  }

  // The board: a document whose authored content is exactly one canvas renders
  // as that canvas, full-bleed, with drawing tools when the hand-back rail is
  // present and the author declared an action to receive the marks. A document
  // stored before the canvas takes the walk below, where the retired component
  // types degrade to fallback boxes naming themselves — the next draw replaces
  // the document wholesale, which is the whole migration story.
  const soleCanvas = soleCanvasComponent(document)
  if (soleCanvas !== undefined) {
    const declaredAction = stringProperty(soleCanvas, "actionId")
    const interactive =
      onCanvasMarks !== undefined &&
      artifactId !== undefined &&
      artifactRevision !== undefined &&
      declaredAction !== undefined
    return (
      <div
        className="artifact-document artifact-document--canvas"
        data-artifact-version={document.version}
      >
        <CanvasBoardSurface
          component={soleCanvas}
          interactive={interactive}
          pendingKey={`${artifactId ?? "inline"}:${soleCanvas.id}`}
          {...(interactive
            ? {
                onHandBack: (add, removeIndexes) =>
                  onCanvasMarks({
                    artifactId,
                    artifactRevision,
                    componentId: soleCanvas.id,
                    actionId: declaredAction,
                    add,
                    removeIndexes,
                  }).then(() => undefined),
              }
            : {})}
        />
      </div>
    )
  }

  return (
    <div className="artifact-document" data-artifact-version={document.version}>
      {renderComponent(document.rootComponentId, new Set())}
      {interactionResult === undefined ? null : (
        <p
          className={`artifact-interaction-result artifact-interaction-result--${interactionResult.kind}`}
          role={interactionResult.kind === "error" ? "alert" : "status"}
        >
          {interactionResult.text}
        </p>
      )}
    </div>
  )
}

export function ArtifactPanel({
  artifact,
  error,
  loading,
  onClose,
  onInteract,
  onCanvasMarks,
  onSelect,
  dispatchAction,
  selectedArtifactId,
  sessionId,
  sessionTitle,
  summaries,
  eyebrow = "Session artifacts",
  heading,
}: {
  readonly artifact?: TendArtifactView
  readonly error?: string
  readonly loading: boolean
  readonly onClose: () => void
  readonly onInteract: (interaction: TendArtifactInteraction) => Promise<void>
  readonly onCanvasMarks?: (marks: TendArtifactCanvasMarks) => Promise<unknown>
  readonly onSelect: (artifactId: string) => void
  readonly dispatchAction?: (
    actionId: string,
    data: Readonly<Record<string, TendArtifactJsonValue>>,
  ) => Promise<void>
  readonly selectedArtifactId?: string
  readonly sessionId: string
  readonly sessionTitle: string
  readonly summaries: readonly TendArtifactSummary[]
  // The surface chrome is shared with context boards, which are not session
  // artifacts. These override the header voice; the defaults keep the session
  // artifact copy unchanged.
  readonly eyebrow?: string
  readonly heading?: string
}) {
  const titleId = `artifact-panel-title-${sessionId.replace(/[^A-Za-z0-9_-]/g, "-")}`
  const panelRef = useRef<HTMLElement>(null)
  useEffect(() => {
    panelRef.current?.focus()
  }, [])
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className="artifact-panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
    >
      <header className="artifact-panel__header">
        <div>
          <span>{eyebrow}</span>
          <h2 id={titleId}>{heading ?? `Artifacts for ${sessionTitle}`}</h2>
          {sessionTitle === sessionId ? null : <small>{sessionId}</small>}
        </div>
        <button
          className="quiet-icon-button"
          type="button"
          aria-label={`Close artifacts for ${sessionTitle}`}
          title="Close artifacts"
          onClick={onClose}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="artifact-panel__layout">
        <nav className="artifact-chooser" aria-label={`Choose an artifact from ${sessionTitle}`}>
          {summaries.map((summary) => (
            <button
              key={summary.artifactId}
              className={summary.artifactId === selectedArtifactId ? "artifact-choice artifact-choice--selected" : "artifact-choice"}
              type="button"
              aria-label={`Open ${summary.title}`}
              aria-current={summary.artifactId === selectedArtifactId ? "page" : undefined}
              onClick={() => onSelect(summary.artifactId)}
            >
              <strong>{summary.title}</strong>
              {summary.lifecycle === "archived" ? <span>archived</span> : null}
            </button>
          ))}
        </nav>
        <div className="artifact-panel__surface">
          {loading ? (
            <p className="artifact-panel__state" role="status">Opening artifact…</p>
          ) : error !== undefined ? (
            <p className="artifact-panel__state artifact-panel__state--error" role="alert">{error}</p>
          ) : artifact === undefined ? (
            <p className="artifact-panel__state">Choose an artifact to open.</p>
          ) : (
            <article aria-label={artifact.title}>
              <header className="artifact-surface__header">
                <h3>{artifact.title}</h3>
              </header>
              <ArtifactRenderer
                key={`${artifact.artifactId}:${artifact.revision}`}
                artifactId={artifact.artifactId}
                artifactRevision={artifact.revision}
                document={artifact.document}
                onInteract={onInteract}
                onCanvasMarks={onCanvasMarks}
                dispatchAction={dispatchAction}
              />
            </article>
          )}
        </div>
      </div>
    </section>
  )
}
