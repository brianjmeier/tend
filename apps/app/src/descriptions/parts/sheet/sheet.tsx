import type { ReactNode } from "react"

import { Sheet } from "../../../../../../packages/kit/src/parts/sheet/sheet"
import { cx } from "../../../kit/icons"
import { Nothing, drawn, type Acting, type PropsOf } from "../drawing"
import { Cover } from "../../place"
import { ClosePress } from "../overlay/overlay"

const ON_A_PHONE_FROM_THE_BOTTOM = "phone:-mx-4 phone:-mb-4 phone:mt-auto phone:w-[calc(100%+2rem)] phone:max-w-none phone:rounded-b-none phone:pb-[var(--safe-area-inset-bottom)]"

export function Sheeted({ name, close, held }: Pick<PropsOf<typeof Sheet>, "name"> & { readonly close: Acting; readonly held: ReactNode }) {
  return (
    <Cover name={name} role="dialog" into="[role=dialog]" surface={cx("m-auto w-full max-w-[800px]", ON_A_PHONE_FROM_THE_BOTTOM)} onClose={close.act}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2.5 pb-0 pl-5 pr-3 pt-3 phone:flex-nowrap phone:pl-4 phone:pr-2 phone:pt-2">
        <h2 className="m-0 min-w-0 text-balance text-meta font-normal text-muted [overflow-wrap:anywhere] phone:text-pane-title phone:font-semibold phone:text-ink">{name}</h2>
        <ClosePress close={close} />
      </div>
      <div className="flex min-w-0 flex-col items-start gap-3 px-5 pb-5 pt-3 phone:px-4 [&_:is(h1,h2,h3,h4)]:text-balance">{held}</div>
    </Cover>
  )
}

export const DrawnSheet = drawn(Sheet, ({ props, held, press }) => <Sheeted name={props.name} close={press("closes")} held={held(props.children) ?? <Nothing />} />)
