import { Trailed, type Mark } from "../kit/source-mark"
import { SUB, WRAPPED_LABEL } from "./row"

export function RowLabel({ label, sub, mark }: { readonly label: string; readonly sub: string | null; readonly mark: Mark | null }) {
  return (
    <span className={WRAPPED_LABEL}>
      <Trailed mark={mark}>{label}</Trailed>
      {sub === null ? null : <span className={SUB}>{sub}</span>}
    </span>
  )
}
