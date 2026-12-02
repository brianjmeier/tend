import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { flushSync } from "react-dom"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { Outlet } from "../../../../../../packages/kit/src/parts/outlet/outlet"
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar"
import { Shell } from "../../../../../../packages/kit/src/parts/shell/shell"
import { cx } from "../../../kit/icons"
import { useScroll, type Box, type Glided, type Point } from "../../../transcript/scroll"
import { DRAGS, ROOM_DOWN, ROOM_START } from "../../../window-room"
import { useFrame, type FrameScreen, type Side } from "../../frame-state"
import { footOf, useLive } from "../../live"
import { drawn, drawnFrame, Nothing } from "../drawing"
import { useSeats } from "../../seats"

const COVERING: ReadonlySet<string> = new Set(["Overlay", "Sheet", "Confirm", "Menu", "Combobox", "Toast"])

const PLACED: ReadonlySet<string> = new Set([Sidebar.name, Bar.name])

const partOf = (child: unknown): string => placedIn(child)?.part ?? ""

const NARROW_AT_MOST = 720

const BAND_BESIDE_SIDE: Readonly<Record<FrameScreen, Readonly<Record<Side, string>>>> = {
  window: { "by width": "hidden @max-[720px]/shell:flex", turned: "hidden" },
  touch: { "by width": "hidden @max-[720px]/shell:flex", turned: "flex" },
}

const CRUMBS_AT: Readonly<Record<FrameScreen, Readonly<Record<Side, string>>>> = {
  window: { "by width": "", turned: "[&_[data-pane-top]]:ps-[max(14px,calc(var(--lights-across,0px)-(--spacing(1.5))))]" },
  touch: { "by width": "", turned: "" },
}

type Band = { readonly at: string; readonly bars: ReactNode }

type Body = { readonly flush: boolean; readonly drawn: ReactNode }

type Stood = { readonly pane: Box; readonly wide: number }

const STILL: Point = { x: 0, y: 0 }

const back = (point: Point): Point => ({ x: 0 - point.x, y: 0 - point.y })

const ShellUnfold = createContext<HTMLElement | null>(null)

export const useShellUnfold = (): HTMLElement | null => useContext(ShellUnfold)

function Framed({ side, top, crumbs, body, foot, over, toast }: { readonly side: ReactNode; readonly top: Band; readonly crumbs: string; readonly body: Body; readonly foot: ReactNode | null; readonly over: ReactNode; readonly toast: ReactNode }) {
  const [unfold, setUnfold] = useState<HTMLElement | null>(null)
  const { side: shown, by, gliding, restSide, glides } = useFrame()
  const scroll = useScroll()
  const room = useRef<HTMLDivElement | null>(null)
  const column = useRef<HTMLDivElement | null>(null)
  const pane = useRef<HTMLDivElement | null>(null)
  const stood = useRef<Stood | null>(null)
  const reach = useRef<Point>(STILL)
  const measured = (): Stood | null => {
    const frame = room.current
    const paper = pane.current
    return frame === null || paper === null ? null : { pane: scroll.box(paper, frame), wide: scroll.size(frame).width }
  }
  useLayoutEffect(() => {
    const moving = column.current
    const now = measured()
    if (moving === null || now === null) return
    const settled = (how: Glided): void => {
      if (how === "cut") return
      flushSync(() => glides(false))
      scroll.still(moving)
    }
    if (gliding && by !== "press") {
      scroll.still(moving)
      glides(false)
      return
    }
    if (gliding) {
      void scroll.glide(moving, { from: STILL, to: shown === "turned" ? STILL : reach.current }).then(settled)
      return
    }
    const before = stood.current
    stood.current = now
    if (before === null || by !== "press" || before.wide !== now.wide) return
    const moved = { x: now.pane.x - before.pane.x, y: now.pane.y - before.pane.y }
    if (moved.x === 0 && moved.y === 0) return
    const opening = shown !== "turned"
    reach.current = opening ? moved : back(moved)
    glides(true)
    void scroll.glide(moving, opening ? { from: STILL, to: moved } : { from: back(moved), to: STILL }).then(settled)
  }, [scroll, shown, by])
  useLayoutEffect(() => {
    if (gliding) return
    stood.current = measured() ?? stood.current
  }, [gliding])
  useLayoutEffect(() => {
    const element = room.current
    if (element === null || shown !== "turned") return
    const wideNow = (): boolean => scroll.size(element).width > NARROW_AT_MOST
    const wide = wideNow()
    return scroll.resized(element, () => {
      if (wideNow() !== wide) restSide("width")
    })
  }, [scroll, shown, restSide])
  return (
    <div ref={room} className="@container/shell h-full min-w-0">
      <div data-shell="" className={cx("relative flex h-full min-w-0 bg-chrome text-chrome-ink", crumbs)}>
          <ShellUnfold.Provider value={unfold}>
            <div data-shell-side="" data-ground="chrome" className="flex min-h-0 min-w-0 flex-none">
              {side}
            </div>
          </ShellUnfold.Provider>
        <div ref={column} data-shell-column="" data-tauri-drag-region="" className="relative z-[1] flex min-h-0 min-w-0 flex-1 flex-col bg-chrome">
              <div data-shell-top="" data-ground="chrome" data-tauri-drag-region={DRAGS} className={cx("min-w-0 items-center gap-2 pr-1.5 @max-[720px]/shell:flex-wrap @max-[720px]/shell:gap-1.5", ROOM_DOWN, ROOM_START, top.at)}>
              <div ref={setUnfold} data-shell-unfold="" className="flex min-w-0 empty:hidden" />
              <div className="flex min-w-0 flex-1 flex-col gap-1 @max-[720px]/shell:contents">{top.bars}</div>
            </div>
            <div ref={pane} data-shell-pane="" className="relative mt-1.5 mr-1.5 mb-1.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-pane bg-paper text-ink outline-1 -outline-offset-1 outline-chrome-edge @max-[720px]/shell:ml-1.5">
            <div className="relative flex min-h-0 flex-1 flex-col">
              <main data-shell-body="" className={cx("min-h-0 flex-1 overflow-y-auto", !body.flush && "px-6 py-5 @max-[560px]/shell:px-4", body.flush && "flex flex-col")}>{body.drawn}</main>
              <div data-shell-toast="" className="pointer-events-none absolute inset-x-0 top-[60%] bottom-3 z-[4] flex flex-col items-center justify-end gap-2">
                {toast}
              </div>
            </div>
            {foot === null ? null : (
              <div data-shell-foot="" className="relative z-[2] flex min-w-0 flex-col gap-2 border-t border-line bg-surface px-4 py-2.5 @max-[560px]/shell:px-3">
                {foot}
              </div>
            )}
          </div>
        </div>
        {over}
      </div>
    </div>
  )
}

export const DrawnShell = drawnFrame(Shell, ({ props, held, kept }) => {
  const { laid, screen } = useFrame()
  const footed = footOf(useLive()) !== null
  const bars = kept(props.children, Bar)
  const sides = kept(props.children, Sidebar)
  const at = (place: "top" | "foot"): readonly ReactNode[] => bars.filter((bar) => bar.props.at === place).map((bar) => bar.drawn)
  const feet = at("foot")
  const inBody = props.children.filter((child) => !PLACED.has(partOf(child)) && !COVERING.has(partOf(child)))
  return (
    <Framed
      side={sides.map((side) => side.drawn)}
      top={{ at: sides.length === 0 ? "flex" : BAND_BESIDE_SIDE[screen][laid], bars: at("top") }}
      crumbs={sides.length === 0 ? "" : CRUMBS_AT[screen][laid]}
      body={{ flush: inBody.length > 0 && inBody.every((child) => partOf(child) === Outlet.name), drawn: held(inBody) ?? <Nothing /> }}
      foot={footed && feet.length > 0 ? feet : null}
      over={held(props.children.filter((child) => COVERING.has(partOf(child))))}
      toast={useSeats().toast()}
    />
  )
})
