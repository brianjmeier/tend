import type { ReactNode } from "react"

import { Trailed, type Mark } from "../kit/source-mark"
import { SUB, WRAPPED_LABEL } from "./row"

export function RowLabel({ label, sub, mark }: { readonly label: string; readonly sub: ReactNode; readonly mark: Mark | null }) {
  return (
    <span data-row-label="" className={WRAPPED_LABEL}>
      <Trailed mark={mark}>{label}</Trailed>
      {sub === null ? null : (
        <span data-row-sub="" className={SUB}>
          {sub}
        </span>
      )}
    </span>
  )
}
