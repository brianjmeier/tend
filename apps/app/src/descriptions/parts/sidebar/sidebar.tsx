import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react"
import { createPortal } from "react-dom"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar"
import { cx } from "../../../kit/icons"
import { useGround } from "../../ground"
import { drawn, Nothing } from "../drawing"
import { PressButton } from "../press/press"
import { useShellUnfold } from "../shell/shell"

const HIDE = "Hide"

type Shown = "by width" | "open" | "hidden"

const SHEET = "@max-[720px]/shell:absolute @max-[720px]/shell:inset-y-0 @max-[720px]/shell:left-0 @max-[720px]/shell:z-[6] @max-[720px]/shell:w-[min(300px,calc(100%-48px))] @max-[720px]/shell:bg-chrome @max-[720px]/shell:pt-3 @max-[720px]/shell:shadow-pop"

const NAV_AT: Readonly<Record<Shown, string>> = { "by width": "@max-[720px]/shell:hidden", open: SHEET, hidden: "hidden" }

const FOLDED_AT: Readonly<Record<Shown, string>> = { "by width": "hidden @max-[720px]/shell:flex", open: "hidden", hidden: "" }

const isBar = (child: unknown): boolean => placedIn(child)?.part === Bar.name

const goes = (event: MouseEvent<HTMLElement>): boolean => {
  const target = event.target as Element
  return target.closest("[data-side-hide]") === null && target.closest('button, a, [role="treeitem"]') !== null
}

export const DrawnSidebar = drawn(Sidebar, ({ props, held }) => {
  const [shown, setShown] = useState<Shown>("by width")
  const chrome = useGround() === "chrome"
  const unfold = useShellUnfold()
  const folded = useRef<HTMLDivElement | null>(null)
  const quiet = chrome ? "chrome-quiet" : "ghost"
  const away = () => setShown("by width")
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (shown !== "open" || event.key !== "Escape") return
    event.preventDefault()
    away()
    folded.current?.querySelector("button")?.focus()
  }
  const press = (
    <div ref={folded} data-side-folded="" className={cx("flex flex-none flex-col items-start", unfold === null && "p-2", FOLDED_AT[shown])}>
      <PressButton look={quiet} glyph="tree" word={props.name} onPress={() => setShown("open")} />
    </div>
  )
  return (
    <div data-side={shown} className="flex min-h-0 min-w-0 max-w-full flex-none">
      {unfold === null ? press : createPortal(press, unfold)}
      {shown === "open" ? <div data-side-dim="" aria-hidden="true" className="absolute inset-0 z-[5] hidden bg-scrim @max-[720px]/shell:block" onClick={away} /> : null}
      <nav
        aria-label={props.name}
        className={cx("flex min-h-0 w-[248px] max-w-full flex-none flex-col gap-2 py-2 pl-2.5 pr-2", chrome ? "text-chrome-ink" : "text-ink", NAV_AT[shown])}
        onKeyDown={onKeyDown}
        onClick={(event) => {
          if (shown === "open" && goes(event)) away()
        }}
      >
        <div data-side-hide="" className="flex justify-end">
          <PressButton look={quiet} glyph="tree" word={HIDE} onPress={() => setShown("hidden")} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">{held(props.children.filter((child) => !isBar(child))) ?? <Nothing />}</div>
        <div data-side-foot="" className={cx("flex min-w-0 flex-col gap-1 border-t pt-2", chrome ? "border-chrome-high" : "border-line")}>
          {held(props.children.filter(isBar))}
        </div>
      </nav>
    </div>
  )
})
