/**
 * The Pencil probe's face (BD-42): a card over the sheet's corner that
 * prints what the window has received since the page opened, and the
 * five-minute script that fills it in. It listens on the window in the
 * capture phase, passively, and takes no input of its own (`pointer-events:
 * none`), so the board beneath sees every event exactly as it would without
 * the probe; the fold and the summary are `pen-probe.ts`. It is shown only
 * under `?probe=pen`, and nothing it gathers leaves the page.
 *
 * The summary is reprinted on each discrete event (a press, a lift, a
 * dblclick, a viewport change) and every fifteenth animation frame while
 * moves stream in, never per move, so the printing does not distort the
 * rate it prints.
 */

import { useEffect, useRef, useState } from "react"

import { pointerSample, PROBE_SCRIPT, PROBE_START, probeStep, probeSummary, type ApiPresence, type Contact, type MoveRate, type ProbeSample, type ProbeSummary, type Range } from "./pen-probe"

/** Where the frames come from: the animation frame, unless a test plays them by hand. Returns the stop. */
export type ProbeFrames = (onFrame: (t: number) => void) => () => void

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
    { key: "rubber-band", label: "rubber-band", value: `${yesNo(summary.chrome.rubberBanded)} · ${summary.chrome.maxOverscroll} px${summary.chrome.scrolled ? " · scrolled" : ""}` },
    { key: "viewport", label: "viewport shrank", value: `${summary.chrome.viewportShrank} px` },
  ]
}

const overscroll = (at: number, max: number): number => (at < 0 ? at : at > max ? at - max : 0)

export const PenProbe = ({ frames = animationFrames }: { readonly frames?: ProbeFrames }) => {
  const state = useRef(PROBE_START)
  const [summary, setSummary] = useState(() => probeSummary(PROBE_START))

  useEffect(() => {
    const take = (sample: ProbeSample): void => {
      state.current = probeStep(state.current, sample)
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
      const scrolling = document.scrollingElement
      const maxX = Math.max(0, (scrolling?.scrollWidth ?? 0) - window.innerWidth)
      const maxY = Math.max(0, (scrolling?.scrollHeight ?? 0) - window.innerHeight)
      take({ kind: "scroll", t: event.timeStamp, x: window.scrollX, y: window.scrollY, overX: overscroll(window.scrollX, maxX), overY: overscroll(window.scrollY, maxY) })
      print()
    }
    const viewport = window.visualViewport
    const onViewport = (event: Event): void => {
      if (viewport === null || viewport === undefined) return
      take({ kind: "viewport", t: event.timeStamp, scale: viewport.scale, width: viewport.width, height: viewport.height })
      print()
    }
    const onGesture = (event: Event): void => {
      take({ kind: "gesture", t: event.timeStamp, scale: Number((event as Event & { scale?: number }).scale ?? 1) })
      print()
    }
    const capture: AddEventListenerOptions = { capture: true, passive: true }
    for (const type of POINTER_TYPES) window.addEventListener(type, onPointer, capture)
    window.addEventListener("dblclick", onDoubleClick, capture)
    window.addEventListener("scroll", onScroll, { passive: true })
    viewport?.addEventListener("resize", onViewport)
    viewport?.addEventListener("scroll", onViewport)
    /* WebKit's own pinch events, where they exist; nowhere else fires them. */
    window.addEventListener("gesturechange", onGesture, capture)
    let counted = 0
    const stopFrames = frames((t) => {
      take({ kind: "frame", t })
      counted += 1
      if (counted % FRAMES_PER_PRINT === 0) print()
    })
    return () => {
      for (const type of POINTER_TYPES) window.removeEventListener(type, onPointer, capture)
      window.removeEventListener("dblclick", onDoubleClick, capture)
      window.removeEventListener("scroll", onScroll)
      viewport?.removeEventListener("resize", onViewport)
      viewport?.removeEventListener("scroll", onViewport)
      window.removeEventListener("gesturechange", onGesture, capture)
      stopFrames()
    }
  }, [frames])

  return (
    <aside
      data-pen-probe=""
      aria-label="Pencil probe"
      className="pointer-events-none absolute right-[10px] top-[10px] z-[7] flex w-[440px] max-w-[calc(100%-20px)] flex-col gap-3 rounded-pane border border-line bg-card p-4 text-ink shadow-pop"
    >
      <header className="flex items-baseline justify-between gap-2">
        <span className="text-eyebrow uppercase text-muted">Pencil probe</span>
        <span className="type-mono-fact text-muted">?probe=pen · nothing leaves this page</span>
      </header>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 font-mono text-touch">
        {linesOf(summary).map((line) => (
          <div key={line.key} className="contents">
            <dt className="text-muted">{line.label}</dt>
            <dd data-probe={line.key} className="break-words">
              {line.value}
            </dd>
          </div>
        ))}
      </dl>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-ui text-ink">
        {PROBE_SCRIPT.map((line) => (
          <li key={line.step}>
            {line.step} <span className="text-muted">→ {line.shows}</span>
          </li>
        ))}
      </ol>
    </aside>
  )
}
