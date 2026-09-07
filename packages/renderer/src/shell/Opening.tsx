/**
 * The wait while Tend opens (UX-10, TDA-26/27): the leaf and 'Opening
 * Tend…', one meaning, one announcement. On the desktop's first connect,
 * the detached board window and the phone's credential check it is the
 * full page — the L leaf, centred, shown at once: there is nothing behind
 * a full page to flash over. On the phone's Home (Loaders row 02) the bar
 * and the Inbox row stand, so the wait is a row under them — the M leaf,
 * the same words, the same one status.
 */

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
