import { cx } from "../kit/icons"
import { ROW } from "./row"

export function PairingCode({ code }: { readonly code: string }) {
  return (
    <div className={cx(ROW, "border-b-0")}>
      <span className="text-muted">Code</span>
      <span data-phone-code="" className="font-mono font-medium tracking-[0.12em]">
        {code}
      </span>
    </div>
  )
}
