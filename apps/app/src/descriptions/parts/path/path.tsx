import { Fragment } from "react"

import { Path } from "../../../../../../packages/kit/src/parts/path/path"
import type { Tendy } from "../../../../../../packages/view/src/index"
import { Icon } from "../../../kit/icons"
import { KeyHint } from "../../../shell/key-hint"
import { useGround } from "../../ground"
import { gardenNameOf, pathTo, Reading, stepInto, type Live } from "../../live"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"

const OUT = "Out"

const NOT_HERE = "The garden in view is not here."

const pathIn = (live: Live): readonly Tendy[] | null => {
  const path = pathTo(live.data, live.here)
  return path.length === 0 ? null : path
}

function Steps({ name, path, live }: { readonly name: string; readonly path: readonly Tendy[]; readonly live: Live }) {
  const chrome = useGround() === "chrome"
  const around = path.at(-2) ?? null
  return (
    <nav aria-label={name} className="flex min-w-0 grow flex-wrap items-center gap-1">
      {path.map((tendy, at) => (
        <Fragment key={tendy.id}>
          {at > 0 ? (
            <span aria-hidden="true" className={chrome ? "flex text-chrome-muted" : "flex text-muted"}>
              <Icon name="chevron_r" size={14} />
            </span>
          ) : null}
          <PressButton look={chrome ? "chrome-quiet" : "ghost"} glyph={tendy.parent === null ? "home" : "leaf"} word={gardenNameOf(tendy)} aria-current={at === path.length - 1 ? "page" : undefined} onPress={() => void stepInto(live, tendy)} />
        </Fragment>
      ))}
      <span className="ml-auto flex">
        <PressButton look={chrome ? "chrome" : "plain"} glyph="chevron_l" word={OUT} disabled={around === null} onPress={() => (around === null ? undefined : void stepInto(live, around))}>
          <KeyHint command="out" />
        </PressButton>
      </span>
    </nav>
  )
}

export const DrawnPath = drawn(Path, ({ props }) => (
  <Reading find={pathIn} missing={{ words: NOT_HERE, id: null }}>
    {(path, live) => <Steps name={props.name} path={path} live={live} />}
  </Reading>
))
