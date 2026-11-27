import { Fragment } from "react"

import { Path } from "../../../../../../packages/kit/src/parts/path/path"
import type { Tendy } from "../../../../../../packages/view/src/index"
import { cx, Icon } from "../../../kit/icons"
import { useGround } from "../../ground"
import { gardenNameOf, pathTo, Reading, stepInto, type Live } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const NOT_HERE = "The garden in view is not here."

const FOLDS = "@max-[720px]/shell:hidden"

const pathIn = (live: Live): readonly Tendy[] | null => {
  const path = pathTo(live.data, live.here)
  return path.length === 0 ? null : path
}

function Steps({ name, path, live }: { readonly name: string; readonly path: readonly Tendy[]; readonly live: Live }) {
  const chrome = useGround() === "chrome"
  return (
    <nav aria-label={name} className="flex min-w-0 grow flex-wrap items-center gap-1 @max-[720px]/shell:order-[-2]">
      {path.map((tendy, at) => (
        <Fragment key={tendy.id}>
          {at > 0 ? (
            <span aria-hidden="true" className={cx("flex", chrome ? "text-chrome-muted" : "text-muted", FOLDS)}>
              <Icon name="chevron_r" size={14} />
            </span>
          ) : null}
          <span className={cx("flex min-w-0", at < path.length - 1 && FOLDS)}>
            <PressButton look={chrome ? "chrome-quiet" : "ghost"} glyph={tendy.parent === null ? "home" : "leaf"} word={gardenNameOf(tendy)} aria-current={at === path.length - 1 ? "page" : undefined} onPress={() => void stepInto(live, tendy)} />
          </span>
        </Fragment>
      ))}
    </nav>
  )
}

export const DrawnPath = drawn(Path, ({ props }) => (
  <Reading find={pathIn} missing={{ words: NOT_HERE, id: null }}>
    {(path, live) => <Steps name={props.name} path={path} live={live} />}
  </Reading>
))
