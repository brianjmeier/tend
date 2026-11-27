import { useState } from "react"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar"
import { cx } from "../../../kit/icons"
import { useGround } from "../../ground"
import { drawn, Nothing } from "../drawing"
import { PressButton } from "../press/press"

const HIDE = "Hide"

type Shown = "by width" | "open" | "hidden"

const NAV_AT: Readonly<Record<Shown, string>> = { "by width": "@max-[720px]/shell:hidden", open: "", hidden: "hidden" }

const FOLDED_AT: Readonly<Record<Shown, string>> = { "by width": "hidden @max-[720px]/shell:flex", open: "hidden", hidden: "" }

const isBar = (child: unknown): boolean => placedIn(child)?.part === Bar.name

export const DrawnSidebar = drawn(Sidebar, ({ props, held }) => {
  const [shown, setShown] = useState<Shown>("by width")
  const chrome = useGround() === "chrome"
  const quiet = chrome ? "chrome-quiet" : "ghost"
  return (
    <div data-side={shown} className="flex min-h-0 min-w-0 max-w-full flex-none @max-[480px]/shell:w-full">
      <div data-side-folded="" className={cx("flex flex-none flex-col items-start p-2", FOLDED_AT[shown])}>
        <PressButton look={quiet} glyph="tree" word={props.name} onPress={() => setShown("open")} />
      </div>
      <nav aria-label={props.name} className={cx("flex min-h-0 w-[248px] max-w-full flex-none flex-col @max-[480px]/shell:w-full gap-2 py-2 pl-2.5 pr-2", chrome ? "text-chrome-ink" : "text-ink", NAV_AT[shown])}>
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
