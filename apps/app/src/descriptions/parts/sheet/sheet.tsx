import type { ReactNode } from "react"

import { Sheet } from "../../../../../../packages/kit/src/parts/sheet/sheet"
import { Nothing, drawn, type PropsOf } from "../drawing"
import { Cover } from "../overlay/covering"
import { ClosePress } from "../overlay/overlay"

function Sheeted({ name, close, held }: Pick<PropsOf<typeof Sheet>, "name"> & { readonly close: () => void; readonly held: ReactNode }) {
  return (
    <Cover name={name} role="dialog" into="[role=dialog]" surface="m-auto w-full max-w-[800px]" onClose={close}>
      <div className="flex min-w-0 items-center justify-between gap-2.5 pb-0 pl-5 pr-3 pt-3">
        <span className="min-w-0 truncate text-meta text-muted">{name}</span>
        <ClosePress onClose={close} />
      </div>
      <div className="flex min-w-0 flex-col items-start gap-3 px-5 pb-5 pt-3">{held}</div>
    </Cover>
  )
}

export const DrawnSheet = drawn(Sheet, ({ props, held, press }) => <Sheeted name={props.name} close={press(props.closes)} held={held(props.children) ?? <Nothing />} />)
