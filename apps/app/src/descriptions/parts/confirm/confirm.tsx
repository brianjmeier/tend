import { useId, type ReactNode } from "react"

import { Confirm } from "../../../../../../packages/kit/src/parts/confirm/confirm"
import { drawn } from "../drawing"
import { PressButton } from "../press/press"
import { Cover } from "../../place"

export function ConfirmCover({ title, says, onClose, children }: { readonly title: string; readonly says: string; readonly onClose: () => void; readonly children: (said: string) => ReactNode }) {
  const said = useId()
  return (
    <Cover name={title} role="alertdialog" into="[role=alertdialog]" surface="m-auto w-[360px] max-w-[calc(100vw-32px)] gap-1 p-4" onClose={onClose}>
      <h2 className="m-0 text-pane-title font-semibold text-ink">{title}</h2>
      <p id={said} className="m-0 text-ui text-muted">
        {says}
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-end gap-2">{children(said)}</div>
    </Cover>
  )
}

export const DrawnConfirm = drawn(Confirm, ({ props: { question, says, glyph }, press }) => {
  const close = press("closes")
  return (
    <ConfirmCover title={question} says={says} onClose={close.act}>
      {(said) => (
        <>
          <PressButton look="plain" glyph="x" tells={close} />
          <PressButton look="primary" glyph={glyph} aria-describedby={said} tells={press("does")} />
        </>
      )}
    </ConfirmCover>
  )
})
