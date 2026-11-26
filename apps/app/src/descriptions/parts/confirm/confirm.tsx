import { useTriggerAction } from "@openuidev/react-lang"
import { useId } from "react"
import type { z } from "zod/v4"

import { Confirm } from "../../../../../../packages/kit/src/parts/confirm/confirm"
import { Icon } from "../../../kit/icons"
import { pressClass } from "../../../kit/primitives"
import { drawn } from "../drawing"
import { Cover } from "../overlay/covering"

const NOT_NOW = "Not now"

function Asked({ question, says, yes, glyph, does, closes }: z.infer<typeof Confirm.props>) {
  const trigger = useTriggerAction()
  const said = useId()
  const close = () => void trigger(question, undefined, closes)
  return (
    <Cover name={question} role="alertdialog" into="[role=alertdialog]" surface="m-auto w-full max-w-[420px] gap-1.5 p-5" onClose={close}>
      <h2 className="m-0 text-pane-title font-semibold text-ink">{question}</h2>
      <p id={said} className="m-0 text-ui text-muted">
        {says}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" aria-describedby={said} className={pressClass("primary")} onClick={() => void trigger(yes, undefined, does)}>
          <Icon name={glyph} size={14} />
          {yes}
        </button>
        <button type="button" className={pressClass("quiet")} onClick={close}>
          <Icon name="x" size={14} />
          {NOT_NOW}
        </button>
      </div>
    </Cover>
  )
}

export const DrawnConfirm = drawn(Confirm, ({ props }) => <Asked {...props} />)
