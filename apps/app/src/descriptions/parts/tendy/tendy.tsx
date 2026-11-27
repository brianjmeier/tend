import { useEffect, useId, useRef } from "react"
import { createPortal } from "react-dom"

import { Tendy } from "../../../../../../packages/kit/src/parts/tendy/tendy"
import { faceOf, type AskWho, type Tendy as Planted } from "../../../../../../packages/view/src/index"
import { Sprite } from "../../../face/sprite"
import { cx, Icon } from "../../../kit/icons"
import { KeyHint } from "../../../shell/key-hint"
import { closesOnEscape, NOTHING_MORE } from "../../../kit/use-overlay-focus"
import { Reading, tendyIn, whoIn, type Live } from "../../live"
import { useSeats, type Seat } from "../../seats"
import { useFrame } from "../../frame-state"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"
import { FOOT_SPOT, NameInPlace } from "../../name-in-place"
import { useShellOver } from "../shell/shell"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

const START = "Start a Tendy"

const PUT_AWAY = "Put away"

type Here = { readonly tendy: Planted; readonly who: AskWho }

const hereIn = (live: Live): Here | null => {
  const tendy = tendyIn(live.data, live.here)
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

function Seated({ here, live, talk, start }: { readonly here: Here; readonly live: Live; readonly talk: boolean; readonly start: boolean }) {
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
  return (
    <div className="relative flex w-full min-w-0 flex-wrap items-center gap-3">
      {talking && seats.talk !== null ? <Talk here={here} talk={seats.talk} onAway={away} /> : null}
      <Sprite palette={here.who.palette} size="seated" pose={faceOf(here.tendy.state).pose} ahead={null} />
      <div className="flex min-w-0 flex-col @max-[720px]/shell:flex-1 @max-[720px]/shell:basis-32">
        <b className="text-row-title font-semibold text-ink [overflow-wrap:anywhere]">
          <NameInPlace tendy={here.tendy.id} name={here.tendy.name} spot={FOOT_SPOT} act={live.act}>
            {here.tendy.name}
          </NameInPlace>
        </b>
        <span className="text-meta text-muted">{here.who.role}</span>
      </div>
      {talk && !talking && seats.talk !== null ? (
        <button
          ref={field}
          type="button"
          data-talk-field=""
          aria-expanded={talking}
          onClick={() => setTalking(true)}
          className="flex min-h-9 min-w-[min(220px,100%)] max-w-[560px] flex-[1_1_220px] cursor-text @max-[720px]/shell:order-last @max-[720px]/shell:max-w-none @max-[720px]/shell:basis-full items-center gap-2 rounded-press border border-input-line bg-card px-3 text-left text-ui text-muted hover:border-line-strong focus-visible:outline-2 focus-visible:outline-focus"
        >
          <Icon name="comment" size={14} />
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">Say something to {here.tendy.name}</span>
          <KeyHint command="talk" />
        </button>
      ) : null}
      <span className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
        {start ? <StartPress parent={here.tendy.id} live={live} /> : null}
        {seats.stop === null ? null : (
          <span data-bar-stop="" className="contents">
            {seats.stop(here.tendy.id)}
          </span>
        )}
      </span>
    </div>
  )
}

function StartPress({ parent, live }: { readonly parent: Planted["id"]; readonly live: Live }) {
  return (
    <PressButton look="primary" glyph="sprout" word={START} onPress={() => void live.act({ kind: "spawn", parent })}>
      <KeyHint command="start" />
    </PressButton>
  )
}

function OnAPage({ live, start }: { readonly live: Live; readonly start: boolean }) {
  return <div className="flex w-full min-w-0 items-center justify-end gap-1.5">{start ? <StartPress parent={live.here} live={live} /> : null}</div>
}

export const DrawnTendy = drawn(Tendy, ({ props }) => (
  <Reading find={hereIn} missing={NOT_HERE}>
    {(here, live) => (live.inView.kind === "page" ? <OnAPage live={live} start={props.start === "on"} /> : <Seated key={here.tendy.id} here={here} live={live} talk={props.talk === "on"} start={props.start === "on"} />)}
  </Reading>
))
