import { useState } from "react"

import { LEAVING } from "../../../../packages/view/src/phone-line"
import { Icon } from "../kit/icons"
import { pressClass } from "../kit/primitives"
import { ROW, SECTION_BODY } from "../settings/row"

import type { ThisPhone } from "../kit/offered"

export function ThisPhoneSection({ phone }: { readonly phone: ThisPhone }) {
  const [leaving, setLeaving] = useState(false)
  const forget = (): void => {
    setLeaving(true)
    void phone.forget()
  }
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
        <button type="button" disabled={leaving} className={pressClass("danger")} onClick={forget}>
          <Icon name="trash" size={14} />
          Forget this pairing
        </button>
      </p>
      {leaving ? (
        <p role="status" className="m-0 pt-2 text-ui text-muted">
          {LEAVING}
        </p>
      ) : null}
    </section>
  )
}
