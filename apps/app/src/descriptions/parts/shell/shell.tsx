import { createContext, useContext, useState, type ReactNode } from "react"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar"
import { Shell } from "../../../../../../packages/kit/src/parts/shell/shell"
import { drawn, Nothing } from "../drawing"
import { useSeats } from "../../seats"

const COVERING: ReadonlySet<string> = new Set(["Overlay", "Sheet", "Confirm", "Menu", "Combobox", "Toast"])

const PLACED: ReadonlySet<string> = new Set([Sidebar.name, Bar.name])

const partOf = (child: unknown): string => placedIn(child)?.part ?? ""

const ShellOver = createContext<HTMLElement | null>(null)

const ShellUnfold = createContext<HTMLElement | null>(null)

export const useShellOver = (): HTMLElement | null => useContext(ShellOver)

export const useShellUnfold = (): HTMLElement | null => useContext(ShellUnfold)

function Framed({ side, top, body, foot, over, toast }: { readonly side: ReactNode; readonly top: ReactNode; readonly body: ReactNode; readonly foot: ReactNode; readonly over: ReactNode; readonly toast: ReactNode }) {
  const [dim, setDim] = useState<HTMLElement | null>(null)
  const [unfold, setUnfold] = useState<HTMLElement | null>(null)
  return (
    <div className="@container/shell h-full min-w-0">
      <div data-shell="" className="relative flex h-full min-w-0 bg-chrome text-chrome-ink">
          <ShellUnfold.Provider value={unfold}>
            <div data-shell-side="" data-ground="chrome" className="flex min-h-0 min-w-0 flex-none">
              {side}
            </div>
          </ShellUnfold.Provider>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <div data-shell-top="" data-ground="chrome" className="flex min-w-0 items-start gap-2 px-3 py-2 @max-[720px]/shell:flex-wrap @max-[720px]/shell:items-center @max-[720px]/shell:gap-1.5 @max-[720px]/shell:px-1.5">
              <div ref={setUnfold} data-shell-unfold="" className="flex flex-none empty:hidden @max-[720px]/shell:order-[-3]" />
              <div className="flex min-w-0 flex-1 flex-col gap-1 @max-[720px]/shell:contents">{top}</div>
            </div>
            <div className="relative mr-1.5 mb-1.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-pane bg-paper text-ink @max-[720px]/shell:ml-1.5">
            <div className="relative flex min-h-0 flex-1 flex-col">
              <main data-shell-body="" className="min-h-0 flex-1 overflow-y-auto px-6 py-5 @max-[560px]/shell:px-4">{body}</main>
              <div ref={setDim} data-shell-over="" className="pointer-events-none absolute inset-0 z-[3] [&>*]:pointer-events-auto" />
              <div data-shell-toast="" className="pointer-events-none absolute inset-x-0 bottom-3 z-[4] flex flex-col items-center gap-2">
                {toast}
              </div>
            </div>
            <ShellOver.Provider value={dim}>
              <div data-shell-foot="" className="relative z-[2] flex min-w-0 flex-col gap-2 border-t border-line bg-surface px-4 py-2.5 @max-[560px]/shell:px-3">
                {foot}
              </div>
            </ShellOver.Provider>
          </div>
        </div>
        {over}
      </div>
    </div>
  )
}

export const DrawnShell = drawn(Shell, ({ props, held, kept }) => {
  const bars = kept(props.children, Bar)
  const at = (place: "top" | "foot"): ReactNode => bars.filter((bar) => bar.props.at === place).map((bar) => bar.drawn)
  return (
    <Framed
      side={kept(props.children, Sidebar).map((side) => side.drawn)}
      top={at("top")}
      body={held(props.children.filter((child) => !PLACED.has(partOf(child)) && !COVERING.has(partOf(child)))) ?? <Nothing />}
      foot={at("foot")}
      over={held(props.children.filter((child) => COVERING.has(partOf(child))))}
      toast={useSeats().toast()}
    />
  )
})
