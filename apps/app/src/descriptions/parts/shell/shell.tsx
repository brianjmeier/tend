import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { Outlet } from "../../../../../../packages/kit/src/parts/outlet/outlet"
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar"
import { Shell } from "../../../../../../packages/kit/src/parts/shell/shell"
import { cx } from "../../../kit/icons"
import { useScroll } from "../../../transcript/scroll"
import { useFrame, type Side } from "../../frame-state"
import { footOf, useLive } from "../../live"
import { drawn, Nothing } from "../drawing"
import { useSeats } from "../../seats"

const COVERING: ReadonlySet<string> = new Set(["Overlay", "Sheet", "Confirm", "Menu", "Combobox", "Toast"])

const PLACED: ReadonlySet<string> = new Set([Sidebar.name, Bar.name])

const partOf = (child: unknown): string => placedIn(child)?.part ?? ""

const NARROW_AT_MOST = 720

const BAND_BESIDE_SIDE: Readonly<Record<Side, string>> = { "by width": "hidden @max-[720px]/shell:flex", turned: "flex" }

type Band = { readonly at: string; readonly bars: ReactNode }

type Body = { readonly flush: boolean; readonly drawn: ReactNode }

const ShellOver = createContext<HTMLElement | null>(null)

const ShellUnfold = createContext<HTMLElement | null>(null)

export const useShellOver = (): HTMLElement | null => useContext(ShellOver)

export const useShellUnfold = (): HTMLElement | null => useContext(ShellUnfold)

function Framed({ side, top, body, foot, over, toast }: { readonly side: ReactNode; readonly top: Band; readonly body: Body; readonly foot: ReactNode | null; readonly over: ReactNode; readonly toast: ReactNode }) {
  const [dim, setDim] = useState<HTMLElement | null>(null)
  const [unfold, setUnfold] = useState<HTMLElement | null>(null)
  const { side: shown, restSide } = useFrame()
  const scroll = useScroll()
  const room = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    const element = room.current
    if (element === null || shown !== "turned") return
    const wideNow = (): boolean => scroll.size(element).width > NARROW_AT_MOST
    const wide = wideNow()
    return scroll.resized(element, () => {
      if (wideNow() !== wide) restSide()
    })
  }, [scroll, shown, restSide])
  return (
    <div ref={room} className="@container/shell h-full min-w-0">
      <div data-shell="" className="relative flex h-full min-w-0 bg-chrome text-chrome-ink">
          <ShellUnfold.Provider value={unfold}>
            <div data-shell-side="" data-ground="chrome" className="flex min-h-0 min-w-0 flex-none">
              {side}
            </div>
          </ShellUnfold.Provider>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div data-shell-top="" data-ground="chrome" className={cx("min-w-0 items-center gap-2 pt-1.5 pr-1.5 pl-1.5 @max-[720px]/shell:flex-wrap @max-[720px]/shell:gap-1.5", top.at)}>
              <div ref={setUnfold} data-shell-unfold="" className="flex min-w-0 empty:hidden" />
              <div className="flex min-w-0 flex-1 flex-col gap-1 @max-[720px]/shell:contents">{top.bars}</div>
            </div>
            <div className="relative mt-1.5 mr-1.5 mb-1.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-pane bg-paper text-ink @max-[720px]/shell:ml-1.5">
            <div className="relative flex min-h-0 flex-1 flex-col">
              <main data-shell-body="" className={cx("min-h-0 flex-1 overflow-y-auto", !body.flush && "px-6 py-5 @max-[560px]/shell:px-4", body.flush && "flex flex-col")}>{body.drawn}</main>
              <div ref={setDim} data-shell-over="" className="pointer-events-none absolute inset-0 z-[3] [&>*]:pointer-events-auto" />
              <div data-shell-toast="" className="pointer-events-none absolute inset-x-0 bottom-3 z-[4] flex flex-col items-center gap-2">
                {toast}
              </div>
            </div>
            <ShellOver.Provider value={dim}>
              {foot === null ? null : (
                <div data-shell-foot="" className="relative z-[2] flex min-w-0 flex-col gap-2 border-t border-line bg-surface px-4 py-2.5 @max-[560px]/shell:px-3">
                  {foot}
                </div>
              )}
            </ShellOver.Provider>
          </div>
        </div>
        {over}
      </div>
    </div>
  )
}

export const DrawnShell = drawn(Shell, ({ props, held, kept }) => {
  const { side: shown } = useFrame()
  const footed = footOf(useLive()) !== null
  const bars = kept(props.children, Bar)
  const sides = kept(props.children, Sidebar)
  const at = (place: "top" | "foot"): ReactNode => bars.filter((bar) => bar.props.at === place).map((bar) => bar.drawn)
  const inBody = props.children.filter((child) => !PLACED.has(partOf(child)) && !COVERING.has(partOf(child)))
  return (
    <Framed
      side={sides.map((side) => side.drawn)}
      top={{ at: sides.length === 0 ? "flex" : BAND_BESIDE_SIDE[shown], bars: at("top") }}
      body={{ flush: inBody.length > 0 && inBody.every((child) => partOf(child) === Outlet.name), drawn: held(inBody) ?? <Nothing /> }}
      foot={footed ? at("foot") : null}
      over={held(props.children.filter((child) => COVERING.has(partOf(child))))}
      toast={useSeats().toast()}
    />
  )
})
