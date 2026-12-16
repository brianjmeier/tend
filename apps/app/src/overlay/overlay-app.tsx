import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent } from "react"
import { namingIn, NO_NAMING } from "../comments/naming"
import type { Appearances } from "../settings/appearance"

import type { Client } from "../../../../packages/client/src/index"
import { homePoseOf } from "../../../../packages/view/src/fill"
import { homeOf, type Acts, type DrawnPage } from "../../../../packages/view/src/index"
import type { Thread, WaitingCall } from "../../../../packages/protocol/src/index"
import type { Clock, Ids } from "../../../../packages/world/src/index"
import type { FilePorts } from "../composer/attachments"
import { NOTHING_HELD, PointingTalk, type Held } from "../conversation/conversation"
import type { Boxes } from "../conversation/use-box-commands"
import { Sprite } from "../face/sprite"
import { WINDOW_REACH } from "../kit/offered"
import { useDrafting } from "../comments/book"
import type { StartNotes } from "../descriptions/starts"
import { windowOf, WindowGiven } from "../descriptions/window"
import { usePageBook } from "../pages/context"
import type { Notice } from "../kit/refusal"
import { everyOf } from "../kit/timers"
import { cx } from "../kit/icons"
import { outcomeOf } from "../outcome"
import { draftsKey, sendsKey, stashKey, type Stashes } from "../composer/stash"
import type { Outside } from "../transcript/markdown"
import type { Scroll } from "../transcript/scroll"
import type { Leaves } from "../transcript/tail-loader"
import type { ViewerClock } from "../transcript/turn-time"
import type { Visibility } from "../transcript/visibility"
import { dataOf, useDaemon } from "../use-daemon"
import { NOW_EVERY_MS, useNow } from "../use-now"
import { AT_REST, type TrayPort, type TrayShown } from "./tray"
import type { Platform } from "../shell/keys"
import { stopsOf } from "../conversation/stop"
import { showsOf } from "../descriptions/shows"
import type { Stored } from "../stored/stored"
import { readingKey } from "../transcript/reading"

const CARRY_SLOP = 4

const FROM_TEND = "This opens from Tend's own window."

const NO_DAEMON = "Tend's daemon is not answering"

const NO_HOME = "Home has not started yet"

const NO_BOXES: Boxes = { hold: () => () => {} }

const NO_WAITING: readonly WaitingCall[] = []

const NO_THREADS: readonly Thread[] = []

const NO_PAGES: readonly DrawnPage[] = []

export type OverlayProps = {
  readonly client: Client
  readonly clock: Clock
  readonly ids: Ids
  readonly viewer: ViewerClock
  readonly leaves: Leaves
  readonly scroll: Scroll
  readonly visibility: Visibility
  readonly starts: StartNotes
  readonly files: FilePorts
  readonly stashes: Stashes
  readonly stored: Stored
  readonly tray: TrayPort
  readonly appearance: Appearances
  readonly platform: Platform
}

const useTray = (tray: TrayPort): TrayShown => {
  const [shown, setShown] = useState<TrayShown>({ kind: "away", left: false, up: false })
  useEffect(() => tray.watch(setShown), [tray])
  return shown
}

const useCarry = (tray: TrayPort) => {
  const from = useRef<{ readonly x: number; readonly y: number } | null>(null)
  const carried = useRef(false)
  return {
    down: (event: PointerEvent<HTMLElement>) => {
      carried.current = false
      from.current = event.button === 0 ? { x: event.clientX, y: event.clientY } : null
    },
    move: (event: PointerEvent<HTMLElement>) => {
      const at = from.current
      if (at === null || carried.current || Math.hypot(event.clientX - at.x, event.clientY - at.y) < CARRY_SLOP) return
      carried.current = true
      from.current = null
      tray.drag()
    },
    pressed: () => {
      from.current = null
      if (carried.current) {
        carried.current = false
        return
      }
      tray.press()
    },
  }
}

const OUTSIDE_FROM_HERE = (notice: (notice: Notice) => void): Outside => ({
  open: () => notice({ words: FROM_TEND, tone: "info" }),
  copy: (text) => navigator.clipboard.writeText(text),
  file: async () => ({ kind: "refused", why: FROM_TEND }),
})

export function OverlayApp({ client, clock, ids, viewer, leaves, scroll, visibility, starts, files, stashes, stored, tray, appearance, platform }: OverlayProps) {
  const face = useSyncExternalStore(appearance.watch, appearance.face)
  const { daemon } = useDaemon(client, clock)
  const data = dataOf(daemon)
  const shown = useTray(tray)
  const carry = useCarry(tray)
  const every = useMemo(() => everyOf(clock), [clock])
  const now = useNow(clock, every, NOW_EVERY_MS)
  const [held, setHeld] = useState<Held>(NOTHING_HELD)
  const [stops] = useState(stopsOf)
  const [shows] = useState(showsOf)
  const [notice, setNotice] = useState<Notice | null>(null)
  const surface = useRef<HTMLDivElement>(null)
  const sprite = useRef<HTMLButtonElement>(null)
  const home = data === null ? null : homeOf(data)
  const talkable = data !== null && home !== null ? { data, home } : null
  const holds = talkable === null ? "line" : "talk"
  const talking = shown.kind === "open" ? talkable : null
  const lineShown = shown.kind === "open" && talkable === null
  const open = talking !== null
  const outside = useMemo(() => OUTSIDE_FROM_HERE(setNotice), [])
  const draftsAt = useMemo(() => stashes(draftsKey("overlay")), [stashes])
  const drafting = useDrafting(client.call, ids, data, draftsAt)
  const pages = usePageBook(client.call, WINDOW_REACH.pages, data === null ? NO_PAGES : data.pages)
  const windowPorts = windowOf({
    platform,
    granted: WINDOW_REACH,
    timers: clock,
    outside,
    notice: setNotice,
    comments: { drafting, threads: data === null ? NO_THREADS : data.threads, waiting: data === null ? NO_WAITING : data.waiting, whoOf: (hand) => hand.kind, naming: data === null ? NO_NAMING : namingIn(data), now },
    viewer,
    aims: { kind: "none" },
    downloads: null,
    scroll,
    visibility,
    pages,
    startNotes: starts,
    stashes,
    stored,
    face,
    stops,
    shows,
  })

  useEffect(() => tray.holds(holds), [tray, holds])

  useEffect(() => {
    if (open) surface.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')?.focus()
  }, [open])

  useEffect(() => {
    if (lineShown) sprite.current?.focus()
  }, [lineShown])

  const onAct: Acts = async (act) => {
    if (act.kind === "answer" || act.kind === "dismiss") {
      const called = act.kind === "answer" ? await client.call("asks.answer", { ask: act.ask, version: act.version, replies: act.replies }) : await client.call("asks.dismiss", { ask: act.ask })
      const outcome = outcomeOf(called)
      if (outcome.kind === "refused") throw new Error(outcome.why)
      if (act.kind === "answer" && outcome.kind === "answer") drafting.sendOn({ kind: "ask", ask: act.ask })
      return
    }
    setNotice({ words: FROM_TEND, tone: "info" })
  }

  const putAway = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.key !== "Escape" || event.defaultPrevented || event.currentTarget.querySelector("[data-menu]") !== null) return
    event.preventDefault()
    event.stopPropagation()
    tray.putAway()
  }

  return (
    <WindowGiven window={windowPorts}>
              <div data-overlay={shown.kind} className={cx("flex h-dvh w-dvw gap-2 bg-transparent", shown.up ? "flex-col-reverse" : "flex-col", shown.left ? "items-end" : "items-start")} onKeyDown={putAway}>
                <button
                  ref={sprite}
                  type="button"
                  aria-label="Talk to Home"
                  style={{ width: AT_REST.width, height: AT_REST.height }}
                  className="flex flex-none cursor-pointer touch-none items-center justify-center rounded-card border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
                  onPointerDown={carry.down}
                  onPointerMove={carry.move}
                  onClick={carry.pressed}
                >
                  <Sprite palette="home" size="big" pose={data === null ? "quiet" : homePoseOf(data)} ahead={0} />
                </button>
                {talking !== null ? (
                  <div ref={surface} data-overlay-tray="" className="flex min-h-0 w-full flex-1 flex-col gap-2 rounded-palette border border-line-strong bg-card px-3 py-3 shadow-pop">
                    <PointingTalk
                      platform={platform}
                      asked="shown"
                      transcript="shown"
                      client={client}
                      ids={ids}
                      data={talking.data}
                      tendy={talking.home}
                      now={now}
                      viewer={viewer}
                      outside={outside}
                      leaves={leaves}
                      notice={setNotice}
                      held={held}
                      onHeld={(change) => setHeld(change)}
                      onSettings={() => setNotice({ words: FROM_TEND, tone: "info" })}
                      stashAt={stashes(stashKey(talking.home.id))}
                      sendsAt={stashes(sendsKey(talking.home.id, "overlay"))}
                      readingAt={stashes(readingKey(talking.home.id))}
                      boxes={NO_BOXES}
                      stops={stops}
                      onAct={onAct}
                      files={files}
                    />
                    {notice === null ? null : (
                      <p role="status" className="m-0 text-meta text-muted">
                        {notice.words}
                      </p>
                    )}
                  </div>
                ) : null}
                {lineShown ? (
                  <p role="status" className="m-0 rounded-palette border border-line-strong bg-card px-3 py-2 text-ui text-ink shadow-pop">
                    {data === null ? NO_DAEMON : NO_HOME}
                  </p>
                ) : null}
              </div>
    </WindowGiven>
  )
}
