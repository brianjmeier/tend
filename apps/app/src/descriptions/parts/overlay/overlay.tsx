import type { ReactNode } from "react"

import { Overlay } from "../../../../../../packages/kit/src/parts/overlay/overlay"
import { Icon } from "../../../kit/icons"
import { Kbd } from "../../../kit/primitives"
import { Nothing, drawn, type PropsOf } from "../drawing"
import { pressLook } from "../press/press"
import { Cover } from "./covering"

const CLOSE = "Close"

export function ClosePress({ onClose }: { readonly onClose: () => void }) {
  return (
    <button type="button" className={pressLook("ghost")} onClick={onClose}>
      <Icon name="x" size={14} />
      {CLOSE}
      <span aria-hidden="true">
        <Kbd>Esc</Kbd>
      </span>
    </button>
  )
}

function Covered({ name, close, held }: Pick<PropsOf<typeof Overlay>, "name"> & { readonly close: () => void; readonly held: ReactNode }) {
  return (
    <Cover name={name} role="dialog" into="[role=dialog]" surface="mx-auto mt-auto w-full max-w-[720px] gap-3 p-4" onClose={close}>
      <div className="flex min-w-0 items-center justify-between gap-3">
        <h2 className="m-0 min-w-0 truncate text-meta font-medium text-muted">{name}</h2>
        <ClosePress onClose={close} />
      </div>
      <div className="flex min-w-0 flex-col gap-3">{held}</div>
    </Cover>
  )
}

export const DrawnOverlay = drawn(Overlay, ({ props, held, press }) => <Covered name={props.name} close={press(props.closes)} held={held(props.children) ?? <Nothing />} />)
