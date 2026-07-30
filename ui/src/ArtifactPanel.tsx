import { X } from "lucide-react"
import { Fragment, useEffect, useRef, useState } from "react"

import {
  TendMutationError,
  type TendArtifactCanvasMarks,
  type TendArtifactComponent,
  type TendArtifactDocument,
  type TendArtifactJsonValue,
  type TendArtifactInteraction,
  type TendArtifactSummary,
  type TendArtifactView,
  type TendSessionRefView,
} from "./client"

const maximumRenderedComponents = 512

// Board hand-drawn idioms, ported verbatim from the landing vignettes
// (site/index.html `.bp-item` / `.ab-*` figures): freehand cubic paths, no
// straight lines. Boxes/ticks vary by index so a plan reads hand-authored.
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

const noteSizes = ["small", "regular", "large"] as const
const noteTints = ["ink", "green", "brick"] as const
const planStates = ["open", "done", "crossed"] as const
const sketchIdioms = ["boxes-arrows", "ring", "underline", "margin-arrow"] as const

const enumProperty = <T extends string>(
  component: TendArtifactComponent | undefined,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T => {
  const value = component === undefined ? undefined : component.properties?.[key]
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

const isActionIdentity = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 64 &&
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)

interface TendPlanItem {
  readonly text: string
  readonly state: (typeof planStates)[number]
  readonly why?: string
  // Agent-declared, never automatic: an item with an action id is one the user
  // may tick, and the tick rides that id back to whoever authored the board.
  readonly actionId?: string
}

const parsePlanItems = (
  value: TendArtifactJsonValue | undefined,
): readonly TendPlanItem[] | undefined => {
  if (!Array.isArray(value) || value.length === 0 || value.length > 64) {
    return undefined
  }
  const items: TendPlanItem[] = []
  for (const raw of value) {
    if (
      typeof raw !== "object" ||
      raw === null ||
      Array.isArray(raw) ||
      typeof raw.text !== "string" ||
      typeof raw.state !== "string" ||
      !(planStates as readonly string[]).includes(raw.state)
    ) {
      return undefined
    }
    const why = raw.why
    const actionId = raw.actionId
    items.push({
      text: raw.text,
      state: raw.state as (typeof planStates)[number],
      ...(typeof why === "string" ? { why } : {}),
      ...(isActionIdentity(actionId) ? { actionId } : {}),
    })
  }
  return items
}

const stringList = (
  value: TendArtifactJsonValue | undefined,
): readonly string[] =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : []

interface TendRefActionButton {
  readonly id: string
  readonly label: string
}

const parseAskActions = (
  value: TendArtifactJsonValue | undefined,
): readonly TendRefActionButton[] => {
  if (!Array.isArray(value)) return []
  const actions: TendRefActionButton[] = []
  for (const raw of value.slice(0, 4)) {
    if (
      typeof raw === "object" &&
      raw !== null &&
      !Array.isArray(raw) &&
      typeof raw.id === "string" &&
      typeof raw.label === "string" &&
      raw.id.length > 0 &&
      raw.id.length <= 64 &&
      /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw.id)
    ) {
      actions.push({ id: raw.id, label: raw.label })
    }
  }
  return actions
}

// Living-state stamp for a resolved session-ref chip, reusing the session-card
// stamp classes. Running / requires-attention earn a stamp; idle stays quiet
// print; starting/unknown show nothing (mirrors the session row).
const refActivityStamp = (
  view: TendSessionRefView,
): { readonly label: string; readonly modifier?: string } | undefined => {
  if (view.activity === "running") {
    return { label: "Running", modifier: "session-card__state--running" }
  }
  if (view.activity === "requires-attention") {
    return { label: "Needs you", modifier: "session-card__state--requires-attention" }
  }
  if (view.activity === "idle") return { label: "idle" }
  return undefined
}

const scalarText = (value: TendArtifactJsonValue | undefined): string | undefined =>
  typeof value === "string" ||
  typeof value === "number" ||
  typeof value === "boolean"
    ? String(value)
    : undefined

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

// "plan: needs `items`" — one voice for every degraded component.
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

const drawCanvasElement = (
  context: CanvasRenderingContext2D,
  element: CanvasElementRecord,
): void => {
  const color = typeof element.color === "string" ? element.color : "#1a1a1a"
  context.strokeStyle = color
  context.fillStyle = color
  context.lineJoin = "round"
  context.lineCap = "round"
  if (element.kind === "stroke" && Array.isArray(element.points)) {
    context.lineWidth = canvasNumber(element.width) || 3
    context.beginPath()
    for (const [index, point] of element.points.entries()) {
      if (!Array.isArray(point)) continue
      const x = canvasNumber(point[0])
      const y = canvasNumber(point[1])
      if (index === 0) context.moveTo(x, y)
      else context.lineTo(x, y)
    }
    context.stroke()
  } else if (element.kind === "rect") {
    context.lineWidth = 2.5
    context.strokeRect(
      canvasNumber(element.x),
      canvasNumber(element.y),
      canvasNumber(element.w),
      canvasNumber(element.h),
    )
  } else if (element.kind === "ellipse") {
    context.lineWidth = 2.5
    context.beginPath()
    context.ellipse(
      canvasNumber(element.x) + canvasNumber(element.w) / 2,
      canvasNumber(element.y) + canvasNumber(element.h) / 2,
      canvasNumber(element.w) / 2,
      canvasNumber(element.h) / 2,
      0,
      0,
      Math.PI * 2,
    )
    context.stroke()
  } else if (element.kind === "arrow") {
    const x1 = canvasNumber(element.x1)
    const y1 = canvasNumber(element.y1)
    const x2 = canvasNumber(element.x2)
    const y2 = canvasNumber(element.y2)
    context.lineWidth = 2.5
    context.beginPath()
    context.moveTo(x1, y1)
    context.lineTo(x2, y2)
    context.stroke()
    const angle = Math.atan2(y2 - y1, x2 - x1)
    context.beginPath()
    context.moveTo(x2, y2)
    context.lineTo(
      x2 - 12 * Math.cos(angle - 0.45),
      y2 - 12 * Math.sin(angle - 0.45),
    )
    context.moveTo(x2, y2)
    context.lineTo(
      x2 - 12 * Math.cos(angle + 0.45),
      y2 - 12 * Math.sin(angle + 0.45),
    )
    context.stroke()
  } else if (element.kind === "text" && typeof element.text === "string") {
    const size = canvasNumber(element.size) || 16
    // Two voices on one board: machine receipts print, everything else is
    // handwritten. `mono` is the print voice.
    context.font =
      element.mono === true
        ? `${size}px ui-monospace, "SF Mono", Menlo, monospace`
        : `${size}px "Caveat", cursive, sans-serif`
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
  const [tool, setTool] = useState<"pen" | "text" | "erase">("pen")
  const [ink, setInk] = useState<string>(canvasInkColors[0])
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
    context.clearRect(0, 0, width, height)
    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, width, height)
    documentElements.forEach((element, index) => {
      if (!pending.removed.has(index)) drawCanvasElement(context, element)
    })
    for (const element of pending.adds) drawCanvasElement(context, element)
    if (draftRef.current !== undefined) {
      drawCanvasElement(context, draftRef.current)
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

  const handlePointerDown = (event: React.PointerEvent) => {
    if (!interactive) return
    const [x, y] = surfacePoint(event)
    setNote(undefined)
    if (tool === "pen") {
      draftRef.current = {
        kind: "stroke",
        points: [[x, y]],
        width: 3,
        color: ink,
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
    if (draft === undefined || !Array.isArray(draft.points)) return
    const [x, y] = surfacePoint(event)
    const points = draft.points as ReadonlyArray<readonly [number, number]>
    const last = points[points.length - 1]!
    if (Math.hypot(x - last[0], y - last[1]) < 3 || points.length >= 512) return
    draftRef.current = { ...draft, points: [...points, [x, y]] }
    repaint()
  }

  const handlePointerUp = () => {
    const draft = draftRef.current
    if (draft === undefined) return
    draftRef.current = undefined
    const points = Array.isArray(draft.points) ? draft.points : []
    if (points.length < 2) {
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

  return (
    <div className="artifact-canvas" data-component-id={component.id}>
      {interactive ? (
        <div className="artifact-canvas__tools">
          {(["pen", "text", "erase"] as const).map((candidate) => (
            <button
              key={candidate}
              type="button"
              className={`artifact-canvas__tool${
                tool === candidate ? " artifact-canvas__tool--active" : ""
              }`}
              aria-pressed={tool === candidate}
              onClick={() => setTool(candidate)}
            >
              {candidate}
            </button>
          ))}
          <span className="artifact-canvas__swatches">
            {canvasInkColors.map((candidate) => (
              <button
                key={candidate}
                type="button"
                className={`artifact-canvas__swatch${
                  ink === candidate ? " artifact-canvas__swatch--active" : ""
                }`}
                style={{ backgroundColor: candidate }}
                aria-label={`Ink ${candidate}`}
                aria-pressed={ink === candidate}
                onClick={() => setInk(candidate)}
              />
            ))}
          </span>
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
        </div>
      ) : null}
      <div className="artifact-canvas__wrap" ref={wrapRef}>
        <canvas
          ref={surfaceRef}
          className="artifact-canvas__surface"
          width={width}
          height={height}
          data-interactive={interactive ? "true" : undefined}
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
  onOpenSession,
  resolveSessionRef,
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
  readonly onOpenSession?: (sessionId: string) => void
  readonly resolveSessionRef?: (
    sessionId: string,
  ) => TendSessionRefView | undefined
  // Overrides where an action goes. Present for context boards and for a
  // context's inline region surface: the answer (or plan tick) rides the
  // context action rails — `dispatchAction` takes the action id and the bound
  // input values, ignoring the artifact-interaction plumbing. Absent (session
  // artifacts) leaves the interaction path unchanged.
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
  const [pendingActionId, setPendingActionId] = useState<string>()
  const [groupCollapse, setGroupCollapse] = useState<
    Readonly<Record<string, boolean>>
  >({})
  // The user's own ticks on plan items, keyed `${componentId}:${index}` and
  // remembered alongside the authored state they were made against.
  const [planTicks, setPlanTicks] = useState<
    Readonly<Record<string, { readonly checked: boolean; readonly authored: boolean }>>
  >({})
  const [interactionResult, setInteractionResult] = useState<
    { readonly kind: "sent" | "error"; readonly text: string } | undefined
  >()

  const interactionEnabled =
    dispatchAction !== undefined ||
    (artifactId !== undefined &&
      artifactRevision !== undefined &&
      onInteract !== undefined)

  // `onFailure` lets an optimistic control (a ticked plan item) put itself back
  // the way the document had it when the send does not land.
  const dispatchInteraction = (
    componentId: string,
    actionId: string,
    data: Readonly<Record<string, TendArtifactJsonValue>>,
    onFailure?: () => void,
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
    setPendingActionId(actionId)
    setInteractionResult(undefined)
    void send()
      .then(
        () => setInteractionResult({ kind: "sent", text: "Sent." }),
        (error) => {
          onFailure?.()
          setInteractionResult({
            kind: "error",
            text:
              error instanceof TendMutationError
                ? error.message
                : "Tend could not send this action. Try again.",
          })
        },
      )
      .finally(() => {
        setPendingComponentId(undefined)
        setPendingActionId(undefined)
      })
  }

  // The authored state of one plan item, straight from the document.
  const authoredPlanTick = (
    componentId: string,
    index: number,
  ): boolean | undefined => {
    const items = parsePlanItems(components.get(componentId)?.properties?.items)
    const item = items?.[index]
    return item === undefined ? undefined : item.state === "done"
  }

  // The document is the source of truth. When a revision moves an item the user
  // had ticked, that tick is spent: it is dropped, not merely outvoted, so a
  // later revision back to the state it was ticked from cannot resurrect it.
  useEffect(() => {
    setPlanTicks((current) => {
      let changed = false
      const next: Record<
        string,
        { readonly checked: boolean; readonly authored: boolean }
      > = {}
      for (const [key, tick] of Object.entries(current)) {
        const separator = key.lastIndexOf(":")
        const authored = authoredPlanTick(
          key.slice(0, separator),
          Number(key.slice(separator + 1)),
        )
        if (authored === tick.authored) next[key] = tick
        else changed = true
      }
      return changed ? next : current
    })
    // Only the document matters here: the helper reads it, nothing else.
  }, [document])

  // The human ticking a plan item the agent drew: the tick shows immediately,
  // then rides the item's own action id back to the author with which item
  // moved and where it landed, alongside whatever the surface's inputs hold.
  const tickPlanItem = (
    componentId: string,
    index: number,
    actionId: string,
    itemText: string,
    authored: boolean,
    checked: boolean,
  ) => {
    const key = `${componentId}:${index}`
    setPlanTicks((current) => ({ ...current, [key]: { checked, authored } }))
    dispatchInteraction(
      componentId,
      actionId,
      { ...interactionData(), item: itemText, checked },
      () =>
        setPlanTicks((current) => {
          const { [key]: _reverted, ...rest } = current
          return rest
        }),
    )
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

    if (component.type === "heading") {
      const text = stringProperty(component, "text")
      const level = numberProperty(component, "level") ?? 2
      if (text === undefined || !Number.isInteger(level) || level < 1 || level > 4) {
        return componentFallback(
          undefined,
          needs("heading", "`text`, and a `level` from 1 through 4 if given"),
        )
      }
      const Heading = `h${level}` as "h1" | "h2" | "h3" | "h4"
      return <Heading className="artifact-heading">{text}</Heading>
    }

    if (component.type === "prose" || component.type === "markdown") {
      const text = stringProperty(component, "text")
      return text === undefined ? componentFallback(
        undefined,
        needs(component.type, "`text`"),
      ) : (
        <div className="artifact-prose">
          {text.split(/\n{2,}/).map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
          {children}
        </div>
      )
    }

    if (component.type === "callout") {
      const title = stringProperty(component, "title")
      const text = stringProperty(component, "text")
      const tone = stringProperty(component, "tone") ?? "neutral"
      if (
        (title === undefined && text === undefined) ||
        !["neutral", "positive", "warning", "critical"].includes(tone)
      ) {
        return componentFallback(
          undefined,
          needs(
            "callout",
            "`title` or `text`, and a `tone` of neutral | positive | warning | critical",
          ),
        )
      }
      return (
        <aside className={`artifact-callout artifact-callout--${tone}`}>
          {title === undefined ? null : <strong>{title}</strong>}
          {text === undefined ? null : <p>{text}</p>}
          {children}
        </aside>
      )
    }

    if (component.type === "code") {
      const code = stringProperty(component, "code")
      if (code === undefined) {
        return componentFallback(undefined, needs("code", "`code`"))
      }
      const language = stringProperty(component, "language")
      return (
        <figure className="artifact-code">
          {language === undefined ? null : <figcaption>{language}</figcaption>}
          <pre><code>{code}</code></pre>
        </figure>
      )
    }

    if (component.type === "table") {
      const rawColumns = component.properties?.columns
      const rawRows = component.properties?.rows
      if (
        !Array.isArray(rawColumns) ||
        rawColumns.length === 0 ||
        !rawColumns.every((column) => typeof column === "string") ||
        !Array.isArray(rawRows) ||
        !rawRows.every(
          (row) =>
            Array.isArray(row) &&
            row.length === rawColumns.length &&
            row.every((cell) => scalarText(cell) !== undefined),
        )
      ) {
        return componentFallback(
          undefined,
          needs("table", "`columns`, and `rows` with one scalar per column"),
        )
      }
      return (
        <div className="artifact-table-wrap">
          <table className="artifact-table">
            <thead>
              <tr>{rawColumns.map((column) => <th key={column}>{column}</th>)}</tr>
            </thead>
            <tbody>
              {rawRows.map((row, rowIndex) => (
                <tr key={rowIndex}>
                  {row.map((cell: TendArtifactJsonValue, cellIndex: number) => (
                    <td key={cellIndex}>{scalarText(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }

    if (component.type === "list") {
      const items = component.properties?.items
      if (!Array.isArray(items) || !items.every((item) => scalarText(item) !== undefined)) {
        return componentFallback(undefined, needs("list", "`items` as a list of scalars"))
      }
      return (
        <ul className="artifact-list">
          {items.map((item, index) => <li key={index}>{scalarText(item)}</li>)}
        </ul>
      )
    }

    if (component.type === "metric") {
      const label = stringProperty(component, "label")
      const value = scalarText(component.properties?.value)
      return label === undefined || value === undefined
        ? componentFallback(undefined, needs("metric", "`label` and a scalar `value`"))
        : <div className="artifact-metric"><span>{label}</span><strong>{value}</strong></div>
    }

    if (component.type === "chart") {
      const items = component.properties?.items
      if (
        !Array.isArray(items) ||
        items.length === 0 ||
        !items.every(
          (item) =>
            typeof item === "object" &&
            item !== null &&
            !Array.isArray(item) &&
            typeof item.label === "string" &&
            typeof item.value === "number" &&
            Number.isFinite(item.value),
        )
      ) {
        return componentFallback(
          undefined,
          needs("chart", "`items` as a non-empty list of { label, value: number }"),
        )
      }
      const maximum = Math.max(...items.map((item) => Number(item.value)), 1)
      // No role="img": the row label/value text must stay readable by screen
      // readers; the bars themselves are decorative.
      return (
        <div className="artifact-chart">
          {items.map((item) => (
            <div className="artifact-chart__row" key={String(item.label)}>
              <span>{String(item.label)}</span>
              <i style={{ width: `${Math.max(2, Number(item.value) / maximum * 100)}%` }} />
              <strong>{String(item.value)}</strong>
            </div>
          ))}
        </div>
      )
    }

    if (component.type === "diagram") {
      const nodes = component.properties?.nodes
      if (!Array.isArray(nodes) || !nodes.every((node) => typeof node === "string")) {
        return componentFallback(
          undefined,
          needs("diagram", "`nodes` as a list of strings"),
        )
      }
      return (
        <div className="artifact-diagram" aria-label={stringProperty(component, "label") ?? "Artifact diagram"}>
          {nodes.map((node, index) => (
            <div className="artifact-diagram__step" key={index}>
              {index === 0 ? null : <span aria-hidden="true">→</span>}
              <strong>{node}</strong>
            </div>
          ))}
        </div>
      )
    }

    if (component.type === "image") {
      const source = stringProperty(component, "source")
      const alt = stringProperty(component, "alt")
      return source !== undefined &&
        alt !== undefined &&
        /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(source)
        ? <img className="artifact-image" src={source} alt={alt} />
        : componentFallback(
            undefined,
            needs(
              "image",
              "`alt`, and a data:image/(png|jpeg|webp|gif);base64 `source`",
            ),
          )
    }

    if (component.type === "divider") {
      return <hr className="artifact-divider" />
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
      // the same freehand checkbox the plan items use — ticking one is the
      // human writing on the board.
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

    // ————— Board vocabulary: hand-voiced, author-meant semantics —————

    if (component.type === "note") {
      const text = stringProperty(component, "text")
      if (text === undefined) {
        return componentFallback(undefined, needs("note", "`text`"))
      }
      const size = enumProperty(component, "size", noteSizes, "regular")
      const tint = enumProperty(component, "tint", noteTints, "ink")
      return (
        <div
          className={`artifact-note artifact-note--${size} artifact-note--${tint}`}
        >
          {text}
        </div>
      )
    }

    if (component.type === "plan") {
      const items = parsePlanItems(component.properties?.items)
      if (items === undefined) {
        return componentFallback(
          undefined,
          needs(
            "plan",
            "`items` as 1–64 entries of { text, state: open | done | crossed }",
          ),
        )
      }
      const title = stringProperty(component, "title")
      return (
        <div className="artifact-plan">
          {title === undefined ? null : (
            <div className="artifact-plan__title">{title}</div>
          )}
          <ul className="artifact-plan__items">
            {items.map((item, index) => {
              // Checkable only where the author said so, and never on an item
              // they struck out. Without a rail to answer on, the tick would go
              // nowhere, so it stays authored state.
              const actionId =
                item.state === "crossed" || !interactionEnabled
                  ? undefined
                  : item.actionId
              const authored = item.state === "done"
              const tick = planTicks[`${component.id}:${index}`]
              // The document is the source of truth: the user's tick shows at
              // once, but the moment the author revises that item's state the
              // optimistic value is stale and the authored one wins again.
              const checked =
                tick !== undefined && tick.authored === authored
                  ? tick.checked
                  : authored
              const box = (
                <svg
                  className="artifact-plan__box"
                  viewBox="0 0 22 22"
                  aria-hidden="true"
                >
                  <path d={checkboxPaths[index % checkboxPaths.length]} />
                  {checked ? (
                    <path
                      className="artifact-plan__tick"
                      d={tickPaths[index % tickPaths.length]}
                    />
                  ) : null}
                </svg>
              )
              const text = (
                <span className="artifact-plan__text">
                  {item.text}
                  {item.why === undefined ? null : (
                    <span className="artifact-plan__why">{item.why}</span>
                  )}
                </span>
              )
              return (
                <li
                  className={`artifact-plan__item artifact-plan__item--${item.state}${
                    actionId === undefined ? "" : " artifact-plan__item--checkable"
                  }`}
                  key={index}
                >
                  {actionId === undefined ? (
                    <>
                      {box}
                      {text}
                    </>
                  ) : (
                    <label className="artifact-plan__check">
                      <input
                        className="artifact-checkbox__input"
                        type="checkbox"
                        checked={checked}
                        disabled={pendingComponentId !== undefined}
                        onChange={(event) =>
                          tickPlanItem(
                            component.id,
                            index,
                            actionId,
                            item.text,
                            authored,
                            event.currentTarget.checked,
                          )
                        }
                      />
                      {box}
                      {text}
                    </label>
                  )}
                  {item.state === "crossed" ? (
                    <svg
                      className="artifact-plan__strike"
                      viewBox="0 0 200 12"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path d="M2 7 C 36 4, 110 9.5, 198 5" />
                    </svg>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </div>
      )
    }

    if (component.type === "pin") {
      const text = stringProperty(component, "text")
      if (text === undefined) {
        return componentFallback(undefined, needs("pin", "`text`"))
      }
      const title = stringProperty(component, "title")
      return (
        <figure className="artifact-pin">
          {title === undefined ? null : <figcaption>{title}</figcaption>}
          <pre>{text}</pre>
        </figure>
      )
    }

    if (component.type === "sketch") {
      const idiom = stringProperty(component, "idiom")
      if (idiom === undefined || !(sketchIdioms as readonly string[]).includes(idiom)) {
        return componentFallback(
          undefined,
          needs(
            "sketch",
            "an `idiom` of boxes-arrows | ring | underline | margin-arrow",
          ),
        )
      }
      const labels = stringList(component.properties?.labels)
      const primary = labels[0] ?? ""
      if (idiom === "boxes-arrows") {
        return (
          <div className="artifact-sketch artifact-sketch--boxes">
            {labels.map((label, index) => (
              <Fragment key={index}>
                {index === 0 ? null : (
                  <svg
                    className="artifact-sketch__arrow"
                    viewBox="0 0 34 24"
                    aria-hidden="true"
                  >
                    <path d="M2 12 C 12 10, 22 12, 30 11" />
                    <path d="M24 6 l 8 5 -8 5" />
                  </svg>
                )}
                <span className="artifact-sketch__box">
                  <svg
                    className="artifact-sketch__box-frame"
                    viewBox="0 0 120 56"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path d="M6 8 C 40 6, 80 9, 114 7 C 116 20, 115 38, 114 50 C 80 52, 40 49, 7 51 C 5 38, 6 22, 6 8 Z" />
                  </svg>
                  <span className="artifact-sketch__box-label">{label}</span>
                </span>
              </Fragment>
            ))}
          </div>
        )
      }
      if (idiom === "ring") {
        return (
          <span className="artifact-sketch artifact-sketch--ring">
            {primary}
            <svg
              className="artifact-sketch__ring"
              viewBox="0 0 200 42"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d="M14 21 C 12 8, 60 3, 108 4 C 160 5, 194 10, 193 21 C 192 34, 150 39, 98 38 C 50 38, 16 33, 14 24" />
            </svg>
          </span>
        )
      }
      if (idiom === "underline") {
        return (
          <span className="artifact-sketch artifact-sketch--underline">
            {primary}
            <svg
              className="artifact-sketch__underline"
              viewBox="0 0 224 12"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path d="M3 8 C 40 4, 96 9, 138 6 C 168 4, 198 7, 221 5" />
            </svg>
          </span>
        )
      }
      return (
        <div className="artifact-sketch artifact-sketch--margin">
          <span className="artifact-sketch__margin-label">{primary}</span>
          <svg
            className="artifact-sketch__margin-arrow"
            viewBox="0 0 66 42"
            aria-hidden="true"
          >
            <path d="M6 36 C 20 24, 40 12, 58 6" />
            <path d="M46 4 l 13 1 -3 12" />
          </svg>
        </div>
      )
    }

    if (component.type === "ask") {
      const question = stringProperty(component, "question")
      if (question === undefined) {
        return componentFallback(undefined, needs("ask", "`question`"))
      }
      const actions = parseAskActions(component.properties?.actions)
      return (
        <div className="artifact-ask">
          <span className="artifact-ask__stamp session-card__state session-card__state--requires-attention">
            Needs you
          </span>
          <p className="artifact-ask__question">{question}</p>
          {actions.length === 0 ? null : (
            <div className="artifact-ask__actions">
              {actions.map((action) => (
                <button
                  key={action.id}
                  className="artifact-action"
                  type="button"
                  disabled={
                    !interactionEnabled || pendingComponentId !== undefined
                  }
                  onClick={() =>
                    // An `ask` answers with whatever the surface holds: a
                    // free-text or select input bound beside the question makes
                    // this a question with a typed answer, not just a choice.
                    dispatchInteraction(
                      component.id,
                      action.id,
                      interactionData(),
                    )
                  }
                >
                  <ActionFrame seed={`${component.id}:${action.id}`} />
                  <span className="artifact-action__label">
                    {pendingComponentId === component.id &&
                    pendingActionId === action.id
                      ? "Sending…"
                      : action.label}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )
    }

    if (component.type === "session-ref") {
      const sessionId = stringProperty(component, "sessionId")
      if (sessionId === undefined) {
        return componentFallback(undefined, needs("session-ref", "`sessionId`"))
      }
      const label = stringProperty(component, "label")
      const note = stringProperty(component, "note")
      const view = resolveSessionRef?.(sessionId)
      const annotations = (
        <>
          {label === undefined ? null : (
            <span className="artifact-ref__label">{label}</span>
          )}
          {note === undefined ? null : (
            <span className="artifact-ref__note">{note}</span>
          )}
        </>
      )
      if (view === undefined || view.archived) {
        const ghost = view?.archived === true ? "archived" : "gone"
        return (
          <div className="artifact-ref artifact-ref--ghost">
            <span className="artifact-ref__chip artifact-ref__chip--ghost">
              <span className="artifact-ref__name">
                {view?.displayName ?? sessionId}
              </span>
              <span className="artifact-ref__ghost-state">{ghost}</span>
            </span>
            {annotations}
          </div>
        )
      }
      const stamp = refActivityStamp(view)
      const chipBody = (
        <>
          <span className="artifact-ref__name">
            {view.displayName ?? view.id}
          </span>
          {stamp === undefined ? null : (
            <span
              className={
                stamp.modifier === undefined
                  ? "session-card__state"
                  : `session-card__state ${stamp.modifier}`
              }
            >
              {stamp.label}
            </span>
          )}
        </>
      )
      return (
        <div className="artifact-ref">
          {onOpenSession === undefined ? (
            <span className="artifact-ref__chip">{chipBody}</span>
          ) : (
            <button
              className="artifact-ref__chip artifact-ref__chip--link"
              type="button"
              onClick={() => onOpenSession(sessionId)}
            >
              {chipBody}
            </button>
          )}
          {annotations}
        </div>
      )
    }

    if (component.type === "group") {
      const title = stringProperty(component, "title")
      const collapsed =
        groupCollapse[component.id] ?? component.properties?.collapsed === true
      return (
        <section className="artifact-group">
          <button
            className="artifact-group__header"
            type="button"
            aria-expanded={!collapsed}
            onClick={() =>
              setGroupCollapse((current) => ({
                ...current,
                [component.id]: !collapsed,
              }))
            }
          >
            <span className="artifact-group__caret" aria-hidden="true">
              {collapsed ? "▸" : "▾"}
            </span>
            {title === undefined ? null : (
              <span className="artifact-group__title">{title}</span>
            )}
          </button>
          {collapsed ? null : (
            <div className="artifact-group__body">{children}</div>
          )}
        </section>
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

  // The successor board: a document whose authored content is exactly one
  // canvas renders as that canvas, full-bleed, with drawing tools when the
  // hand-back rail is present and the author declared an action to receive
  // the marks. Legacy component documents take the walk below unchanged.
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
  onOpenSession,
  onSelect,
  resolveSessionRef,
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
  readonly onOpenSession?: (sessionId: string) => void
  readonly onSelect: (artifactId: string) => void
  readonly resolveSessionRef?: (
    sessionId: string,
  ) => TendSessionRefView | undefined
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
              <span>revision {summary.revision}{summary.lifecycle === "archived" ? " · archived" : ""}</span>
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
                <span>revision {artifact.revision}</span>
              </header>
              <ArtifactRenderer
                key={`${artifact.artifactId}:${artifact.revision}`}
                artifactId={artifact.artifactId}
                artifactRevision={artifact.revision}
                document={artifact.document}
                onInteract={onInteract}
                onCanvasMarks={onCanvasMarks}
                onOpenSession={onOpenSession}
                resolveSessionRef={resolveSessionRef}
                dispatchAction={dispatchAction}
              />
            </article>
          )}
        </div>
      </div>
    </section>
  )
}
