import { createContext } from "react"

import { STAYS_LISTED } from "../../../../packages/view/src/phone-line"
import { Press } from "../kit/primitives"
import { ROW, SECTION_BODY } from "../settings/row"

export type ThisPhone = { readonly name: string; readonly relay: string; readonly forget: () => void }

export const ThisPhoneContext = createContext<ThisPhone | null>(null)

export function ThisPhoneSection({ phone }: { readonly phone: ThisPhone }) {
  return (
    <section aria-label="This phone" data-this-phone="" className={SECTION_BODY}>
      <div className={ROW}>
        <span className="flex-none text-muted">Paired as</span>
        <span className="min-w-0 flex-1 break-words">{phone.name}</span>
      </div>
      <div className={ROW}>
        <span className="flex-none text-muted">Through</span>
        <span className="min-w-0 flex-1 break-all font-mono text-fact">{phone.relay}</span>
      </div>
      <p className="m-0 pt-3">
        <Press kind="danger" icon="trash" onClick={phone.forget}>
          Forget this pairing
        </Press>
      </p>
      <p className="m-0 pt-2 text-ui text-muted">{STAYS_LISTED}</p>
    </section>
  )
}
