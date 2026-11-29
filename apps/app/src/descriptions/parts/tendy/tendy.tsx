import { useEffect, useId, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"

import { Tendy } from "../../../../../../packages/kit/src/parts/tendy/tendy"
import { faceOf, type AskWho, type Tendy as Planted } from "../../../../../../packages/view/src/index"
import { Sprite } from "../../../face/sprite"
import { cx, Icon } from "../../../kit/icons"
import { KeyHint } from "../../../shell/key-hint"
import { closesOnEscape, NOTHING_MORE } from "../../../kit/use-overlay-focus"
import { footOf, Reading, standingIn, tendyIn, useLive, whoIn, type Live } from "../../live"
import { useSeats, type Seat } from "../../seats"
import { useFrame } from "../../frame-state"
import { drawn } from "../drawing"
import { Opens } from "../more/more"
import { PressButton } from "../press/press"
import { FOOT_SPOT, NameInPlace } from "../../name-in-place"
import { useShellOver } from "../shell/shell"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const START = "Start a Tendy"

const PUT_AWAY = "Put away"

const ACTIONS = "Actions"

type Here = { readonly tendy: Planted; readonly who: AskWho }

const hereIn = (live: Live, foot: Planted["id"]): Here | null => {
  const tendy = tendyIn(live.data, foot)
  const who = tendy === null ? null : whoIn(live.data, tendy.id)
  return tendy === null || who === null ? null : { tendy, who }
}

function Talk({ here, talk, onAway }: { readonly here: Here; readonly talk: Seat; readonly onAway: () => void }) {
  const over = useShellOver()
  const name = useId()
  const panel = useRef<HTMLDivElement | null>(null)
  useEffect(() => (panel.current?.querySelector<HTMLElement>("textarea, input") ?? panel.current)?.focus(), [])
  const awayOnEscape = closesOnEscape(onAway, NOTHING_MORE)
  const drawnPanel = (
    <div
      ref={panel}
      role="dialog"
      aria-modal="false"
      aria-labelledby={name}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (!event.defaultPrevented) awayOnEscape(event)
      }}
      className={cx("flex min-h-0 max-w-[760px] flex-col gap-2 rounded-palette bg-card p-3 text-ink shadow-pop outline-none ring-1 ring-overlay-edge", over === null ? "max-h-[min(70vh,640px)] w-full" : "absolute right-2 bottom-2 left-2 max-h-[min(calc(var(--screen-height,100vh)*0.7),640px,calc(100%-16px))]")}
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <h2 id={name} className="m-0 text-row-title font-semibold text-ink">
          Talking to {here.tendy.name}
        </h2>
        <span data-talk-away="" className="contents">
          <PressButton look="ghost" glyph="x" word={PUT_AWAY} onPress={onAway}>
            <KeyHint command="out" />
          </PressButton>
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">{talk(here.tendy.id)}</div>
    </div>
  )
  return over === null
    ? drawnPanel
    : createPortal(
        <>
          <div data-talk-dim="" className="absolute inset-0 bg-scrim" onClick={onAway} />
          {drawnPanel}
        </>,
        over,
      )
}

function Seated({ here, live, talk, start, holds, children }: { readonly here: Here; readonly live: Live; readonly talk: boolean; readonly start: boolean; readonly holds: number; readonly children: ReactNode }) {
  const seats = useSeats()
  const { talking, talk: setTalking } = useFrame()
  const field = useRef<HTMLButtonElement | null>(null)
  const was = useRef(talking)
  useEffect(() => {
    const returning = was.current && !talking
    was.current = talking
    if (returning) field.current?.focus()
  }, [talking])
  const away = () => setTalking(false)
  const talks = seats.talk !== null && !seats.beside.shown(here.tendy.id)
  const [sheet, setSheet] = useState<HTMLElement | null>(null)
  const gathered = holds + (start ? 1 : 0) + (seats.stop === null ? 0 : 1) > 1
  const acts = (
    <>
      {children}
      {start ? <StartPress parent={here.tendy.id} live={live} /> : null}
      {seats.stop === null ? null : (
        <span data-bar-stop="" className="contents">
          {seats.stop(here.tendy.id)}
        </span>
      )}
    </>
  )
  return (
    <div className="relative flex w-full min-w-0 flex-wrap items-center gap-3">
      {talking && talks && seats.talk !== null ? <Talk here={here} talk={seats.talk} onAway={away} /> : null}
      <Sprite palette={here.who.palette} size="seated" pose={faceOf(here.tendy.state).pose} ahead={null} />
      <div className="flex min-w-0 flex-col @max-[720px]/shell:flex-1 @max-[720px]/shell:basis-32 @max-[560px]/shell:hidden">
        <b className="text-row-title font-semibold text-ink [overflow-wrap:anywhere]">
          <NameInPlace tendy={here.tendy.id} name={here.tendy.name} spot={FOOT_SPOT} act={live.act}>
            {here.tendy.name}
          </NameInPlace>
        </b>
        <span className="text-meta text-muted">{here.who.role}</span>
      </div>
      {talks ? <FootStanding live={live} tendy={here.tendy.id} /> : null}
      {talk && !talking && talks ? (
        <button
          ref={field}
          type="button"
          data-talk-field=""
          aria-expanded={talking}
          onClick={() => setTalking(true)}
          className="flex min-h-9 min-w-[min(220px,100%)] max-w-[560px] flex-[1_1_220px] cursor-text @max-[720px]/shell:order-last @max-[720px]/shell:max-w-none @max-[720px]/shell:basis-full @max-[560px]/shell:order-none @max-[560px]/shell:min-w-[min(140px,100%)] @max-[560px]/shell:basis-0 items-center gap-2 rounded-press border border-input-line bg-card px-3 text-left text-ui text-muted hover:border-line-strong focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Icon name="comment" size={14} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">Say something to {here.tendy.name}</span>
          <KeyHint command="talk" />
        </button>
      ) : null}
      <span className={cx("ml-auto flex flex-wrap items-center justify-end gap-1.5", gathered && "@max-[560px]/shell:hidden")}>{sheet === null ? acts : null}</span>
      {gathered ? (
        <span data-foot-more="" className="hidden flex-none @max-[560px]/shell:flex">
          <Opens
            word={ACTIONS}
            glyph="play"
            held={(putAway) => (
              <div ref={setSheet} className="flex flex-wrap items-center gap-1.5" onClick={putAway}>
                {acts}
              </div>
            )}
          />
        </span>
      ) : null}
    </div>
  )
}

function FootStanding({ live, tendy }: { readonly live: Live; readonly tendy: Planted["id"] }) {
  const stands = standingIn(live, tendy)
  if (stands === null) return null
  const words = stands.standing === "" ? stands.state : stands.standing
  return (
    <span data-standing="" className="order-last min-w-0 basis-full text-meta text-muted [overflow-wrap:anywhere]">
      {words}
    </span>
  )
}

function StartPress({ parent, live }: { readonly parent: Planted["id"]; readonly live: Live }) {
  return (
    <PressButton look="primary" glyph="sprout" word={START} onPress={() => void live.act({ kind: "spawn", parent })}>
      <KeyHint command="start" />
    </PressButton>
  )
}

export const DrawnTendy = drawn(Tendy, ({ props, held }) => {
  const foot = footOf(useLive())
  if (foot === null) return null
  return (
    <Reading find={(live) => hereIn(live, foot)} missing={NOT_HERE}>
      {(here, live) => (
        <Seated key={here.tendy.id} here={here} live={live} talk={props.talk === "on"} start={props.start === "on"} holds={props.children.length}>
          {held(props.children)}
        </Seated>
      )}
    </Reading>
  )
})
