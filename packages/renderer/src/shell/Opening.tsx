
import { Wait } from "../../../kit/src/loader"

export const OPENING_WORDS = "Opening Tend…"

export function Opening({ phone = false }: { readonly phone?: boolean }) {
  if (phone) {
    return (
      <div className="flex h-11 flex-none items-center px-4 text-[15px] text-muted" data-opening="phone">
        <Wait busy immediate size="md" className="gap-3">
          {OPENING_WORDS}
        </Wait>
      </div>
    )
  }
  return (
    <div className="flex flex-1 items-center justify-center text-row-title text-muted" data-opening="">
      <Wait busy immediate size="lg" className="gap-3">
        {OPENING_WORDS}
      </Wait>
    </div>
  )
}
