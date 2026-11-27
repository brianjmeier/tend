import { useId } from "react"

import { Confirm } from "../../../../../../packages/kit/src/parts/confirm/confirm"
import { drawn, type Pressing, type PropsOf } from "../drawing"
import { PressButton } from "../press/press"
import { Cover } from "../../place"

function Asked({ question, says, glyph, press }: Pick<PropsOf<typeof Confirm>, "question" | "says" | "glyph"> & { readonly press: Pressing<typeof Confirm.props> }) {
  const said = useId()
  const close = press("closes")
  return (
    <Cover name={question} role="alertdialog" into="[role=alertdialog]" surface="m-auto w-full max-w-[420px] gap-1.5 p-5" onClose={close.act}>
      <h2 className="m-0 text-page-heading font-semibold text-ink">{question}</h2>
      <p id={said} className="m-0 text-ui text-muted">
        {says}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <PressButton look="primary" glyph={glyph} aria-describedby={said} tells={press("does")} />
        <PressButton look="plain" glyph="x" tells={close} />
      </div>
    </Cover>
  )
}

export const DrawnConfirm = drawn(Confirm, ({ props, press }) => <Asked question={props.question} says={props.says} glyph={props.glyph} press={press} />)
