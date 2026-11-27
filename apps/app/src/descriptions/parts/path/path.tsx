import { Fragment } from "react"

import { Path } from "../../../../../../packages/kit/src/parts/path/path"
import type { GardenLine } from "../../../../../../packages/view/src/fill"
import type { Palette } from "../../../../../../packages/view/src/index"
import { cx, Icon, type IconName } from "../../../kit/icons"
import { linesTo, Reading, stepInto, type Live } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOT_HERE = "The garden in view is not here."

const FOLDS = "@max-[720px]/shell:hidden"

const GLYPH_MARK: Readonly<Record<Palette, string>> = {
  "role-1": "[&_svg]:text-role-1-mark",
  "role-2": "[&_svg]:text-role-2-mark",
  "role-3": "[&_svg]:text-role-3-mark",
  "role-4": "[&_svg]:text-role-4-mark",
  "role-5": "[&_svg]:text-role-5-mark",
  "role-6": "[&_svg]:text-role-6-scarf",
  home: "[&_svg]:text-home-mark",
}

const pathIn = (live: Live): readonly GardenLine[] | null => {
  const path = linesTo(live.data, live.here)
  return path.length === 0 ? null : path
}

function Steps({ name, path, live }: { readonly name: string; readonly path: readonly GardenLine[]; readonly live: Live }) {
  return (
    <nav aria-label={name} className="flex min-w-0 grow flex-wrap items-center gap-1 @max-[720px]/shell:order-[-2]">
      {path.map((line, at) => (
        <Fragment key={line.id}>
          {at > 0 ? (
            <span aria-hidden="true" className={cx("flex text-muted", FOLDS)}>
              <Icon name="chevron_r" size={14} />
            </span>
          ) : null}
          <span className={cx("flex min-w-0", GLYPH_MARK[line.palette], at < path.length - 1 && FOLDS)}>
            <PressButton look="ghost" glyph={line.glyph} word={line.name} aria-current={at === path.length - 1 ? "page" : undefined} onPress={() => void stepInto(live, line)} />
          </span>
        </Fragment>
      ))}
    </nav>
  )
}

function PageStep({ name, word, glyph }: { readonly name: string; readonly word: string; readonly glyph: IconName }) {
  return (
    <nav aria-label={name} className="flex min-w-0 grow flex-wrap items-center gap-1 @max-[720px]/shell:order-[-2]">
      <span aria-current="page" className="flex min-w-0 items-center gap-1.5 px-2 text-ui font-medium text-ink">
        <Icon name={glyph} size={14} />
        <span className="min-w-0 [overflow-wrap:anywhere]">{word}</span>
      </span>
    </nav>
  )
}

export const DrawnPath = drawn(Path, ({ props }) => (
  <Reading find={pathIn} missing={{ words: NOT_HERE, id: null }}>
    {(path, live) => (live.inView.kind === "page" ? <PageStep name={props.name} word={live.inView.word} glyph={live.inView.glyph} /> : <Steps name={props.name} path={path} live={live} />)}
  </Reading>
))
