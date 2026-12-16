import { useLayoutEffect, useRef, useState, type RefObject } from "react"

import type { Palette } from "../../../../../../packages/view/src/index"
import { millisecondsOf } from "../../../browser-window"
import { Sprite } from "../../../face/sprite"
import type { Spot, StartedFrom } from "../../arriving"
import { PEEK } from "../../../spawn/spawn"
import { rappelPoses, type Point } from "./rappel"

const STEPS = 48
const PEEK_SHARE = 0.34
const PEEK_SMALLEST = 88
const PEEK_INSET = 0.01
const PEEK_GRIP = 0.16
const PEEK_DUCK = 0.78
const HAND = { x: 21 / 120, y: 40 / 128 }
const TUCKED = 0.7
const VINE_WIDTH = 22
const LEAVES = `url("data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='22' height='56'><path d='M11 12Q3 12 1 22Q9 21 11 12ZM11 40Q19 40 21 50Q13 49 11 40Z'/></svg>")}")`
const SQUASH: Keyframe[] = [
  { scale: "1 1", transformOrigin: "50% 100%" },
  { scale: "1.1 0.88", transformOrigin: "50% 100%", offset: 0.28 },
  { scale: "0.96 1.05", transformOrigin: "50% 100%", offset: 0.62 },
  { scale: "1 1", transformOrigin: "50% 100%" },
]

const degrees = (radians: number): number => (radians * 180) / Math.PI

type Stage = "dropping" | "reeling"

const grownFrom = (from: Spot, to: DOMRect, round: string): Keyframe[] => [
  { translate: `${from.left + from.width - to.right}px ${from.top - to.top}px`, clipPath: `inset(0 0 ${Math.max(0, to.height - from.height)}px ${Math.max(0, to.width - from.width)}px round ${round})` },
  { translate: "0 0", clipPath: `inset(0 0 0 0 round ${round})` },
]

const rideAndDuck = (from: Spot, to: DOMRect, box: DOMRect, style: CSSStyleDeclaration): Keyframe[] => {
  const width = Math.min(from.width, Math.max(PEEK_SMALLEST, to.width * PEEK_SHARE))
  const height = (from.height / from.width) * width
  const scale = width / from.width
  const left = to.right - to.width * PEEK_INSET - width - box.left
  const top = to.top + height * PEEK_GRIP - height - box.top
  const at = (x: number, y: number, size: number): string => `translate(${x}px, ${y}px) scale(${size})`
  return [
    { transform: at(from.left - box.left, from.top - box.top, 1), easing: style.getPropertyValue("--ease-drawer") },
    { transform: at(left, top, scale), offset: 0.5, easing: style.getPropertyValue("--ease-in-out") },
    { transform: at(left, top + height * PEEK_DUCK, scale) },
  ]
}

const BEHIND: Keyframe[] = [
  { visibility: "visible", zIndex: 2 },
  { visibility: "visible", zIndex: 2, offset: 0.5 },
  { visibility: "visible", zIndex: 0, offset: 0.5 },
  { visibility: "hidden", zIndex: 0 },
]

const LIFTED: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }]

const SHOWN: Keyframe[] = [{ visibility: "visible" }, { visibility: "visible" }]

export function Rappelling({ palette, from, press, bubble, veil, onDown, onLanded }: {
  readonly palette: Palette
  readonly from: StartedFrom | null
  readonly press: RefObject<HTMLButtonElement | null>
  readonly bubble: RefObject<HTMLDivElement | null>
  readonly veil: RefObject<HTMLSpanElement | null>
  readonly onDown: () => void
  readonly onLanded: () => void
}) {
  const vine = useRef<HTMLSpanElement | null>(null)
  const rider = useRef<HTMLSpanElement | null>(null)
  const peek = useRef<HTMLImageElement | null>(null)
  const [stage, setStage] = useState<Stage>("dropping")
  const [hand, setHand] = useState<Point | null>(null)
  const told = useRef({ onDown, onLanded })
  told.current = { onDown, onLanded }
  useLayoutEffect(() => {
    const onDown = () => told.current.onDown()
    const onLanded = () => told.current.onLanded()
    const at = press.current
    const sprite = at?.querySelector<HTMLElement>("[data-sprite]")
    const over = bubble.current
    if (at === null || at === undefined || sprite === null || sprite === undefined || over === null || vine.current === null || rider.current === null) return onLanded()
    const style = getComputedStyle(at)
    const rise = millisecondsOf(style.getPropertyValue("--duration-rise"))
    const drop = millisecondsOf(style.getPropertyValue("--duration-rappel"))
    const reel = millisecondsOf(style.getPropertyValue("--duration-reel"))
    if (!(drop > 0)) {
      onDown()
      return onLanded()
    }
    const box = at.getBoundingClientRect()
    const seen = sprite.getBoundingClientRect()
    const shown = over.getBoundingClientRect()
    const grip = { x: seen.width * HAND.x, y: seen.height * HAND.y }
    const landed = { x: seen.left - box.left + grip.x, y: seen.top - box.top + grip.y }
    const knot = { x: landed.x, y: shown.bottom - box.top }
    const poses = rappelPoses({ knot, landed, above: seen.height * TUCKED, way: 1 }, STEPS, drop)
    setHand(grip)
    const round = getComputedStyle(over).borderRadius
    const growing = from === null ? null : over.animate(grownFrom(from.card, shown, round), { duration: rise, easing: style.getPropertyValue("--ease-drawer") })
    const carried = from === null || peek.current === null ? null : peek.current.animate(rideAndDuck(from.peek, shown, box, style), { duration: rise * 2, fill: "forwards" })
    const ducking = from === null || peek.current === null ? null : peek.current.animate(BEHIND, { duration: rise * 2, fill: "forwards" })
    const lifting = from === null || veil.current === null ? null : veil.current.animate(LIFTED, { duration: rise, fill: "forwards", easing: style.getPropertyValue("--ease-out") })
    const settling = new ResizeObserver(() => {
      if (from === null) return
      const now = new DOMRect(shown.left, shown.bottom - over.offsetHeight, shown.width, over.offsetHeight)
      if (growing?.effect instanceof KeyframeEffect) growing.effect.setKeyframes(grownFrom(from.card, now, round))
      if (carried?.effect instanceof KeyframeEffect) carried.effect.setKeyframes(rideAndDuck(from.peek, now, box, style))
    })
    settling.observe(over)
    const timing: KeyframeAnimationOptions = { duration: drop, delay: from === null ? 0 : rise * 1.5, fill: "both" }
    const riding = rider.current.animate(poses.map((pose) => ({ transform: `translate(${pose.hand.x - grip.x}px, ${pose.hand.y - grip.y}px) rotate(${pose.tilt}deg)` })), timing)
    const seenRiding = rider.current.animate(SHOWN, { ...timing, fill: "forwards" })
    const hanging = vine.current.animate(poses.map((pose) => ({ transform: `translate(${knot.x - VINE_WIDTH / 2}px, ${knot.y}px) rotate(${-degrees(pose.angle)}deg)`, height: `${pose.length}px` })), timing)
    const reeled = vine.current
    const ended = poses.at(-1)!.length
    let gone = false
    Promise.all([riding.finished, hanging.finished])
      .then(() => {
        if (gone) return
        onDown()
        setStage("reeling")
        sprite.animate(SQUASH, { duration: reel, easing: style.getPropertyValue("--ease-out") })
        return reeled.animate([{ height: `${ended}px` }, { height: "0px" }], { duration: reel, easing: style.getPropertyValue("--ease-in-out"), fill: "forwards" }).finished
      })
      .then(() => {
        if (!gone) onLanded()
      })
      .catch(() => {
        if (!gone) onLanded()
      })
    return () => {
      gone = true
      growing?.cancel()
      settling.disconnect()
      lifting?.cancel()
      carried?.cancel()
      ducking?.cancel()
      riding.cancel()
      seenRiding.cancel()
      hanging.cancel()
    }
  }, [press, bubble, veil, from])
  return (
    <span aria-hidden="true" data-rappelling="" className="pointer-events-none absolute top-0 left-0">
      {from === null ? null : <img ref={peek} data-peek="" src={PEEK} alt="" draggable={false} className="invisible absolute top-0 left-0 block max-w-none select-none" style={{ width: from.peek.width, transformOrigin: "0 0" }} />}
      <span ref={vine} data-vine="" className="absolute top-0 left-0 block h-0 overflow-hidden" style={{ width: VINE_WIDTH, transformOrigin: `${VINE_WIDTH / 2}px 0` }}>
        <span className="absolute inset-y-0 left-1/2 w-[4.5px] -translate-x-1/2 rounded-full bg-vine" />
        <span className="absolute inset-0 bg-leaf" style={{ maskImage: LEAVES, maskRepeat: "repeat-y", maskSize: `${VINE_WIDTH}px 56px` }} />
      </span>
      {stage === "dropping" ? (
        <span ref={rider} data-rider="" className="invisible absolute top-0 left-0 block" style={hand === null ? undefined : { transformOrigin: `${hand.x}px ${hand.y}px` }}>
          <Sprite palette={palette} size="garden" pose="quiet" ahead={null} />
        </span>
      ) : null}
    </span>
  )
}
