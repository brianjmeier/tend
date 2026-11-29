import { Fragment } from "react"

import { Path } from "../../../../../../packages/kit/src/parts/path/path"
import type { GardenLine } from "../../../../../../packages/view/src/fill"
import type { Palette } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import { linesTo, Reading, stepInto, type Live } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOT_HERE = "The garden in view is not here."

const GLYPH_MARK: Readonly<Record<Palette, string>> = {
  "role-1": "[&_svg]:text-role-1-mark",
  "role-2": "[&_svg]:text-role-2-mark",
  "role-3": "[&_svg]:text-role-3-mark",
  "role-4": "[&_svg]:text-role-4-mark",
  "role-5": "[&_svg]:text-role-5-mark",
  "role-6": "[&_svg]:text-role-6-scarf",
  home: "[&_svg]:text-home-mark",
}

const aroundIn = (live: Live): { readonly around: readonly GardenLine[] } | null => {
  const path = linesTo(live.data, live.here)
  return path.length === 0 ? null : { around: path.slice(0, -1) }
}

export function Steps({ name, around, live }: { readonly name: string; readonly around: readonly GardenLine[]; readonly live: Live }) {
  return (
    <nav aria-label={name} className="flex min-w-0 flex-wrap items-center gap-1">
      {around.map((line, index) => (
        <Fragment key={line.id}>
          {index > 0 && (
            <span aria-hidden="true" className="flex text-muted">
              <Icon name="chevron_r" size={14} />
            </span>
          )}
          <span className={cx("flex min-w-0", GLYPH_MARK[line.palette])}>
            <PressButton look="ghost" glyph={line.glyph} word={line.name} onPress={() => void stepInto(live, line)} />
          </span>
        </Fragment>
      ))}
    </nav>
  )
}

export const stepsAround = (live: Live): readonly GardenLine[] => aroundIn(live)?.around ?? []

export const DrawnPath = drawn(Path, ({ props }) => (
  <Reading find={aroundIn} missing={{ words: NOT_HERE, id: null }}>
    {({ around }, live) => (around.length === 0 ? null : <Steps name={props.name} around={around} live={live} />)}
  </Reading>
))
