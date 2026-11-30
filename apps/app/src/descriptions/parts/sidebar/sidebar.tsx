import { useRef, type KeyboardEvent, type MouseEvent } from "react"
import { createPortal } from "react-dom"

import { placedIn } from "../../../../../../packages/kit/src/index"
import { Bar } from "../../../../../../packages/kit/src/parts/bar/bar"
import { Jump } from "../../../../../../packages/kit/src/parts/jump/jump"
import { Steps } from "../../../../../../packages/kit/src/parts/steps/steps"
import { Sidebar } from "../../../../../../packages/kit/src/parts/sidebar/sidebar"
import { Wordmark } from "../../../../../../packages/kit/src/parts/wordmark/wordmark"
import { cx } from "../../../kit/icons"
import { DRAGS, ROOM_DOWN, ROOM_START_IN_SIDE } from "../../../window-room"
import { useFrame, type Side } from "../../frame-state"
import { drawn, Nothing } from "../drawing"
import { PressButton } from "../press/press"
import { useShellUnfold } from "../shell/shell"

const HIDE = "Hide"

const SHEET = "@max-[720px]/shell:absolute @max-[720px]/shell:inset-y-0 @max-[720px]/shell:left-0 @max-[720px]/shell:z-[6] @max-[720px]/shell:w-[min(300px,calc(100%-48px))] @max-[720px]/shell:bg-chrome @max-[720px]/shell:pt-3 @max-[720px]/shell:shadow-pop @max-[720px]/shell:slides-in"

const NAV_AT: Readonly<Record<Side, string>> = { "by width": "@max-[720px]/shell:hidden", turned: cx("hidden @max-[720px]/shell:flex", SHEET) }

const UNDER_THE_GLIDE = "absolute inset-y-0 left-0"

const FOLDED_AT: Readonly<Record<Side, string>> = { "by width": "hidden @max-[720px]/shell:flex", turned: "@max-[720px]/shell:hidden" }

const isA =
  (name: string) =>
  (child: unknown): boolean =>
    placedIn(child)?.part === name

const isBar = isA(Bar.name)

const isMark = isA(Wordmark.name)

const isJump = isA(Jump.name)

const isSteps = isA(Steps.name)

const inTheColumn = (child: unknown): boolean => !isBar(child) && !isMark(child) && !isJump(child) && !isSteps(child)

const goes = (event: MouseEvent<HTMLElement>): boolean => {
  const target = event.target as Element
  return target.closest("[data-side-hide]") === null && target.closest('button, a, [role="treeitem"]') !== null
}

export const DrawnSidebar = drawn(Sidebar, ({ props, held }) => {
  const { side: shown, gliding, laid, turnSide, restSide } = useFrame()
  const unfold = useShellUnfold()
  const folded = useRef<HTMLDivElement | null>(null)
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (shown !== "turned" || event.key !== "Escape") return
    event.preventDefault()
    restSide("keys")
    folded.current?.querySelector("button")?.focus()
  }
  const press = (
    <div ref={folded} data-side-folded="" className={cx("flex min-w-0 flex-wrap items-center gap-1.5", unfold === null && "flex-none p-2", FOLDED_AT[laid])}>
      <PressButton look="ghost" glyph="tree" word={props.name} onPress={() => turnSide("press")} />
      {unfold === null ? null : held(props.children.filter(isSteps))}
      {unfold === null ? null : <span className="flex">{held(props.children.filter(isJump))}</span>}
    </div>
  )
  return (
    <div data-side={shown} className="flex min-h-0 min-w-0 max-w-full flex-none">
      {unfold === null ? press : createPortal(press, unfold)}
      {shown === "turned" ? <div data-side-dim="" aria-hidden="true" className="dims-in absolute inset-0 z-[5] hidden bg-scrim @max-[720px]/shell:block" onClick={() => restSide("press")} /> : null}
      <nav
        aria-label={props.name}
        className={cx("flex min-h-0 w-[248px] max-w-full flex-none flex-col gap-2 pt-0 pb-2 pl-side-in pr-2", "text-ink", gliding ? UNDER_THE_GLIDE : NAV_AT[shown])}
        onKeyDown={onKeyDown}
        onClick={(event) => {
          if (shown === "turned" && goes(event)) restSide("press")
        }}
      >
        <div data-side-head="" data-tauri-drag-region={DRAGS} className={cx("flex min-w-0 flex-none items-center justify-between gap-2", ROOM_DOWN, ROOM_START_IN_SIDE)}>
          <div className="min-w-0">{held(props.children.filter(isMark))}</div>
          <div data-side-hide="" className="flex flex-none">
            <PressButton look="ghost" glyph="tree" word={HIDE} onPress={() => turnSide("press")} />
          </div>
        </div>
        {props.children.some(isJump) ? <div data-side-jump="" className="flex min-w-0 flex-none flex-col">{held(props.children.filter(isJump))}</div> : null}
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">{held(props.children.filter(inTheColumn)) ?? <Nothing />}</div>
        <div data-side-foot="" className={cx("flex min-w-0 flex-col gap-1 border-t pt-2", "border-line")}>
          {held(props.children.filter(isBar))}
        </div>
      </nav>
    </div>
  )
})
