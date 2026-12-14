import type { ReactNode } from "react"

import { Overlay } from "../../../../../../packages/kit/src/parts/overlay/overlay"
import { Kbd } from "../../../kit/primitives"
import { Nothing, drawn, type Acting, type PropsOf } from "../drawing"
import { PressButton } from "../press/press"
import { Cover } from "../../place"

export function ClosePress({ close }: { readonly close: Acting }) {
  return (
    <PressButton look="ghost" glyph="x" tells={close}>
      <span aria-hidden="true" className="phone:hidden">
        <Kbd>Esc</Kbd>
      </span>
    </PressButton>
  )
}

function Covered({ name, close, held }: Pick<PropsOf<typeof Overlay>, "name"> & { readonly close: Acting; readonly held: ReactNode }) {
  return (
    <Cover name={name} role="dialog" into="[role=dialog]" surface="mx-auto mt-auto w-full max-w-[720px] gap-3 p-4" onClose={close.act}>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 min-w-0 text-meta font-medium text-muted [overflow-wrap:anywhere]">{name}</h2>
        <ClosePress close={close} />
      </div>
      <div className="flex min-w-0 flex-col gap-3">{held}</div>
    </Cover>
  )
}

export const DrawnOverlay = drawn(Overlay, ({ props, held, press }) => <Covered name={props.name} close={press("closes")} held={held(props.children) ?? <Nothing />} />)
