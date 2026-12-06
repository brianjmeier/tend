import type { ReactNode } from "react"

import { drawsAs } from "../../../../../../packages/kit/src/index"
import { Column } from "../../../../../../packages/kit/src/parts/column/column"
import { cx } from "../../../kit/icons"
import { drawn, Nothing } from "../drawing"
import { Lane, SCROLLS_WHEN_SIDE_BY_SIDE, useShowsMore } from "./lane"

function Cards({ children }: { readonly children: ReactNode }) {
  const cards = useShowsMore("y")
  return (
    <div ref={cards} className={cx("grid min-w-0 items-start gap-2", SCROLLS_WHEN_SIDE_BY_SIDE)}>
      {children}
    </div>
  )
}

export const DrawnColumn = drawn(Column, ({ props, held }) => (
  <Lane name={props.name} count={props.children.filter(drawsAs).length} waits={props.tone === "waits"}>
    <Cards>{held(props.children) ?? <Nothing />}</Cards>
  </Lane>
))
