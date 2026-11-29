import { useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { Conversation } from "../../../../../../packages/kit/src/parts/conversation/conversation"
import type { TendyId } from "../../../../../../packages/protocol/src/index"
import { cx } from "../../../kit/icons"
import { useScroll } from "../../../transcript/scroll"
import { standingIn, tendyIn, useLive, whoIn } from "../../live"
import { faceOf } from "../../../../../../packages/view/src/index"
import { Sprite } from "../../../face/sprite"
import { useSeats } from "../../seats"
import { drawn, Nothing } from "../drawing"
import { EmptyPlace } from "../empty/empty"

export const BESIDE_NARROWEST = 720

const LEAST_TALL = 420

const UNDER = 40

const BARE = "Nothing is drawn on this board yet."

function Board({ held }: { readonly held: ReactNode }) {
  const drawnOn = useRef<HTMLDivElement | null>(null)
  const [bare, setBare] = useState(false)
  useLayoutEffect(() => {
    const element = drawnOn.current
    if (element === null) return
    const read = (): void => setBare(element.childElementCount === 0)
    read()
    const watching = new MutationObserver(read)
    watching.observe(element, { childList: true })
    return () => watching.disconnect()
  }, [])
  return (
    <div data-board-column="" className="flex min-w-0 flex-col gap-3">
      <div ref={drawnOn} className="contents">
        {held}
      </div>
      {bare ? <EmptyPlace title={BARE} says={null} /> : null}
    </div>
  )
}

function Standing({ tendy }: { readonly tendy: TendyId }) {
  const live = useLive()
  const planted = tendyIn(live.data, tendy)
  const who = whoIn(live.data, tendy)
  const stands = standingIn(live, tendy)
  if (planted === null || who === null || stands === null) return null
  const standing = stands.standing !== ""
  return (
    <div data-standing="" className="flex min-w-0 flex-none items-center gap-2 border-b border-line pb-2 text-meta text-muted">
      <Sprite palette={who.palette} size="small" pose={faceOf(planted.state).pose} ahead={null} />
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        {standing ? (
          <span data-stands="" className="min-w-0 [overflow-wrap:anywhere]">
            {stands.standing}
          </span>
        ) : null}
        <span data-state-words="" className={cx("min-w-0 [overflow-wrap:anywhere]", standing && "text-faint")}>
          {stands.state}
        </span>
      </span>
    </div>
  )
}

function Laid({ name, tendy, held }: { readonly name: string; readonly tendy: TendyId; readonly held: ReactNode }) {
  const scroll = useScroll()
  const { beside } = useSeats()
  const { talk, drawn: drawnBeside } = beside
  const box = useRef<HTMLDivElement | null>(null)
  const column = useRef<HTMLElement | null>(null)
  const [wide, setWide] = useState(false)
  const [room, setRoom] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = box.current
    if (element === null) return
    const read = (): void => setWide(scroll.size(element).width >= BESIDE_NARROWEST)
    read()
    const around = element.parentElement
    const stops = [scroll.resized(element, read), around === null ? () => {} : scroll.resized(around, read), scroll.under(element, (under) => setRoom(under === null ? null : Math.max(LEAST_TALL, under - UNDER)))]
    return () => stops.forEach((stop) => stop())
  }, [scroll])
  const shown = wide && talk !== null
  useLayoutEffect(() => (shown ? drawnBeside(tendy, () => column.current?.querySelector<HTMLElement>("textarea")?.focus()) : undefined), [shown, drawnBeside, tendy])
  return (
    <div ref={box} data-conversation="" className={cx("min-w-0", shown ? "grid grid-cols-[minmax(0,2fr)_1px_minmax(0,1fr)] items-start gap-6" : "flex flex-col")}>
      <Board held={held} />
      {shown ? <div role="separator" aria-orientation="vertical" className="w-px self-stretch bg-line" /> : null}
      {shown ? (
        <aside ref={column} aria-label={name} data-talk-column={tendy} style={room === null ? undefined : { height: room }} className="sticky top-7 flex h-[min(calc(var(--screen-height,100dvh)-220px),880px)] min-h-0 min-w-0 flex-col gap-2 overflow-hidden">
          <Standing tendy={tendy} />
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{talk(tendy)}</div>
        </aside>
      ) : null}
    </div>
  )
}

export const DrawnConversation = drawn(Conversation, ({ props, held }) => {
  const live = useLive()
  return <Laid name={props.name} tendy={live.here} held={held(props.children) ?? <Nothing />} />
})
