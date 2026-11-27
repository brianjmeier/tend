import { useId } from "react"

import { Confirm } from "../../../../../../packages/kit/src/parts/confirm/confirm"
import { Icon } from "../../../kit/icons"
import { drawn, type Pressing, type PropsOf } from "../drawing"
import { pressLook } from "../press/press"
import { Cover } from "../overlay/covering"

const KEEP_IT = "Keep it"

function Asked({ question, says, yes, glyph, does, closes, press }: PropsOf<typeof Confirm> & { readonly press: Pressing }) {
  const said = useId()
  const close = press(closes)
  return (
    <Cover name={question} role="alertdialog" into="[role=alertdialog]" surface="m-auto w-full max-w-[420px] gap-1.5 p-5" onClose={close}>
      <h2 className="m-0 text-page-heading font-semibold text-ink">{question}</h2>
      <p id={said} className="m-0 text-ui text-muted">
        {says}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" aria-describedby={said} className={pressLook("primary")} onClick={press(does)}>
          <Icon name={glyph} size={14} />
          {yes}
        </button>
        <button type="button" className={pressLook("plain")} onClick={close}>
          <Icon name="x" size={14} />
          {KEEP_IT}
        </button>
      </div>
    </Cover>
  )
}

export const DrawnConfirm = drawn(Confirm, ({ props, press }) => <Asked {...props} press={press} />)
