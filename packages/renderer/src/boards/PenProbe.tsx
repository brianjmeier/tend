
import { useEffect, useRef, useState } from "react"

import { pointerSample, PROBE_SCRIPT, PROBE_START, probeStep, probeSummary, scrollSample, type ApiPresence, type Contact, type MoveRate, type ProbeSample, type ProbeSummary, type Range } from "./pen-probe"

export type ProbeFrames = (onFrame: (t: number) => void) => () => void

export type ProbeViewport = Pick<VisualViewport, "scale" | "width" | "height" | "addEventListener" | "removeEventListener">

const animationFrames: ProbeFrames = (onFrame) => {
  let handle = 0
  const loop = (t: number): void => {
    onFrame(t)
    handle = requestAnimationFrame(loop)
  }
  handle = requestAnimationFrame(loop)
  return () => cancelAnimationFrame(handle)
}

const FRAMES_PER_PRINT = 15

const POINTER_TYPES = ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const

const hz = (value: number | null): string => (value === null ? "—" : `${value.toFixed(value >= 100 ? 0 : 1)} Hz`)
const range = (held: Range | null, digits: number): string => (held === null ? "—" : `${held.min.toFixed(digits)} … ${held.max.toFixed(digits)}`)
const contact = (held: Contact | null): string => (held === null ? "—" : `${held.width.toFixed(0)} × ${held.height.toFixed(0)} px`)
const api = (held: ApiPresence): string => (held === "present" ? "present" : held === "absent" ? "absent" : "no move yet")
const yesNo = (held: boolean): string => (held ? "yes" : "no")
const rate = (held: MoveRate): string => `${hz(held.plainHz)} · coalesced ${hz(held.coalescedHz)} · ${held.moves} moves`

type Line = { readonly key: string; readonly label: string; readonly value: string }

const linesOf = (summary: ProbeSummary): readonly Line[] => {
  const types = summary.pointerTypes.length === 0 ? "none yet" : summary.pointerTypes.join(", ")
  const moves = Object.entries(summary.moves).map(([type, held]): Line => ({ key: `moves-${type}`, label: `${type} moves`, value: rate(held) }))
  const tilt = summary.tilt === null ? "—" : `x ${range(summary.tilt.x, 0)}° · y ${range(summary.tilt.y, 0)}°`
  return [
    { key: "pointer-types", label: "pointers", value: types },
    ...(moves.length === 0 ? [{ key: "moves-none", label: "moves", value: "— (write with the Pencil)" }] : moves),
    { key: "frame-hz", label: "frames", value: hz(summary.frameHz) },
    { key: "coalesced", label: "getCoalescedEvents", value: api(summary.coalescedApi) },
    { key: "predicted", label: "getPredictedEvents", value: `${api(summary.predicted.api)}${summary.predicted.api === "present" ? ` · ${summary.predicted.moves} moves carried some, ${summary.predicted.most} at most` : ""}` },
    { key: "pressure", label: "pressure", value: range(summary.pressure, 2) },
    { key: "tilt", label: "tilt", value: tilt },
    { key: "hover", label: "hover", value: summary.hover.moves === 0 ? "not seen" : `yes · ${rate(summary.hover)}` },
    { key: "fingertip", label: "fingertip", value: contact(summary.fingertip) },
    { key: "palm", label: "palm", value: `${contact(summary.palm)} · ${summary.contacts} contact${summary.contacts === 1 ? "" : "s"}` },
    { key: "dblclick", label: "dblclick", value: `${yesNo(summary.doubleClicks > 0)} · ${summary.doubleClicks} dblclick${summary.doubleClicks === 1 ? "" : "s"} · ${summary.taps} touch tap${summary.taps === 1 ? "" : "s"}` },
    { key: "pinched", label: "pinched", value: `${yesNo(summary.chrome.pinched)} · scale ${summary.chrome.maxScale.toFixed(2)}` },
    { key: "gesture", label: "gesture", value: summary.chrome.gesture.seen ? `yes · scale ${summary.chrome.gesture.maxScale.toFixed(2)}` : "not seen" },
    { key: "rubber-band", label: "rubber-band", value: `${yesNo(summary.chrome.rubberBanded)} · ${summary.chrome.maxOverscroll} px${summary.chrome.scrolled ? " · scrolled" : ""}` },
    { key: "viewport", label: "viewport shrank", value: summary.chrome.viewportShrank === null ? "no visualViewport" : `${summary.chrome.viewportShrank} px` },
  ]
}

export const PenProbe = ({
  frames = animationFrames,
  viewport = window.visualViewport ?? null,
  onSample,
}: {
  readonly frames?: ProbeFrames
  readonly viewport?: ProbeViewport | null
  readonly onSample?: (sample: ProbeSample) => void
}) => {
  const state = useRef(PROBE_START)
  const [summary, setSummary] = useState(() => probeSummary(PROBE_START))

  useEffect(() => {
    const take = (sample: ProbeSample): void => {
      state.current = probeStep(state.current, sample)
      onSample?.(sample)
    }
    const print = (): void => setSummary(probeSummary(state.current))
    const onPointer = (event: Event): void => {
      take(pointerSample(event as PointerEvent))
      if (event.type !== "pointermove") print()
    }
    const onDoubleClick = (event: Event): void => {
      take({ kind: "dblclick", t: event.timeStamp })
      print()
    }
    const onScroll = (event: Event): void => {
      const target = event.target
      if (target instanceof Element) take(scrollSample(event.timeStamp, target))
      else {
        const scrolling = document.scrollingElement
        take(
          scrollSample(event.timeStamp, {
            scrollLeft: window.scrollX,
            scrollTop: window.scrollY,
            scrollWidth: scrolling?.scrollWidth ?? 0,
            scrollHeight: scrolling?.scrollHeight ?? 0,
            clientWidth: window.innerWidth,
            clientHeight: window.innerHeight,
          }),
        )
      }
      print()
    }
    const viewportSample = (t: number): ProbeSample | null => (viewport === null ? null : { kind: "viewport", t, scale: viewport.scale, width: viewport.width, height: viewport.height })
    const onViewport = (event: Event): void => {
      const sample = viewportSample(event.timeStamp)
      if (sample === null) return
      take(sample)
      print()
    }
    const onGesture = (event: Event): void => {
      take({ kind: "gesture", t: event.timeStamp, scale: Number((event as Event & { scale?: number }).scale ?? 1) })
      print()
    }
    const capture: AddEventListenerOptions = { capture: true, passive: true }
    for (const type of POINTER_TYPES) window.addEventListener(type, onPointer, capture)
    window.addEventListener("dblclick", onDoubleClick, capture)
    window.addEventListener("scroll", onScroll, capture)
    viewport?.addEventListener("resize", onViewport)
    viewport?.addEventListener("scroll", onViewport)
    window.addEventListener("gesturechange", onGesture, capture)
    const atMount = viewportSample(performance.now())
    if (atMount !== null) {
      take(atMount)
      print()
    }
    let counted = 0
    const stopFrames = frames((t) => {
      take({ kind: "frame", t })
      counted += 1
      if (counted % FRAMES_PER_PRINT === 0) print()
    })
    return () => {
      for (const type of POINTER_TYPES) window.removeEventListener(type, onPointer, capture)
      window.removeEventListener("dblclick", onDoubleClick, capture)
      window.removeEventListener("scroll", onScroll, capture)
      viewport?.removeEventListener("resize", onViewport)
      viewport?.removeEventListener("scroll", onViewport)
      window.removeEventListener("gesturechange", onGesture, capture)
      stopFrames()
    }
  }, [frames, viewport, onSample])

  return (
    <aside
      data-pen-probe=""
      aria-label="Pencil probe"
      className="pointer-events-none absolute right-[10px] top-[64px] z-[7] flex max-h-[calc(100%-148px)] w-[calc(100%-20px)] max-w-[960px] flex-col gap-2 overflow-hidden rounded-pane border border-line bg-card p-3 text-ink shadow-pop"
    >
      <header className="flex items-baseline justify-between gap-2">
        <span className="text-eyebrow uppercase text-muted">Pencil probe</span>
        <span className="type-mono-fact text-muted">?probe=pen · nothing leaves this page</span>
      </header>
      <dl className="m-0 flex flex-wrap gap-x-4 gap-y-0 font-mono text-meta leading-snug">
        {linesOf(summary).map((line) => (
          <div key={line.key} className="flex min-w-0 gap-x-2">
            <dt className="whitespace-nowrap text-muted">{line.label}</dt>
            <dd data-probe={line.key} className="m-0 min-w-0 break-words">
              {line.value}
            </dd>
          </div>
        ))}
      </dl>
      <ol className="m-0 flex list-none flex-wrap gap-x-4 gap-y-0 pl-0 text-meta leading-snug text-ink">
        {PROBE_SCRIPT.map((step, index) => (
          <li key={step}>
            <span className="text-muted">{index + 1}</span> {step}
          </li>
        ))}
      </ol>
    </aside>
  )
}
