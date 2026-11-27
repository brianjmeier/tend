import { useTriggerAction } from "@openuidev/react-lang"
import type { ReactNode } from "react"
import type { z } from "zod/v4"

import { Overlay } from "../../../../../../packages/kit/src/parts/overlay/overlay"
import { Icon } from "../../../kit/icons"
import { Kbd } from "../../../kit/primitives"
import { Nothing, drawn } from "../drawing"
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

function Covered({ name, closes, held }: Pick<z.infer<typeof Overlay.props>, "name" | "closes"> & { readonly held: ReactNode }) {
  const trigger = useTriggerAction()
  const close = () => void trigger(name, undefined, closes)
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

export const DrawnOverlay = drawn(Overlay, ({ props, held }) => <Covered name={props.name} closes={props.closes} held={held(props.children) ?? <Nothing />} />)
