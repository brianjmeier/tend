import { useState } from "react"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar"
import { cx } from "../../../kit/icons"
import { useGround } from "../../ground"
import { drawn, Nothing } from "../drawing"
import { PressButton } from "../press/press"

const HIDE = "Hide"

const isBar = (child: unknown): boolean => placedIn(child)?.part === Bar.name

export const DrawnSidebar = drawn(Sidebar, ({ props, held }) => {
  const [open, setOpen] = useState(true)
  const chrome = useGround() === "chrome"
  const quiet = chrome ? "chrome-quiet" : "ghost"
  if (!open)
    return (
      <div data-side-folded="" className="flex flex-none flex-col items-start p-2">
        <PressButton look={quiet} glyph="tree" word={props.name} onPress={() => setOpen(true)} />
      </div>
    )
  return (
    <nav aria-label={props.name} className={cx("flex min-h-0 w-[248px] flex-none flex-col gap-2 py-2 pl-2.5 pr-2", chrome ? "text-chrome-ink" : "text-ink")}>
      <div className="flex justify-end">
        <PressButton look={quiet} glyph="tree" word={HIDE} onPress={() => setOpen(false)} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">{held(props.children.filter((child) => !isBar(child))) ?? <Nothing />}</div>
      <div data-side-foot="" className={cx("flex min-w-0 flex-col gap-1 border-t pt-2", chrome ? "border-chrome-high" : "border-line")}>
        {held(props.children.filter(isBar))}
      </div>
    </nav>
  )
})
