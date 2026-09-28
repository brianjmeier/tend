import { useEffect, useId, useState, type ReactNode } from "react"

import { cx } from "./cx"
import { Icon } from "./icons"
import { FOCUS_RING } from "./primitives"

/** A catalog labels its own legacy rows. Search reveals matching rows while
 * keeping the group closed by default during ordinary browsing. */
export function LegacyModelSection({ count, searching, initiallyExpanded = false, children }: {
  readonly count: number
  readonly searching: boolean
  readonly initiallyExpanded?: boolean
  readonly children: ReactNode
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded)
  const id = useId()
  const open = expanded || searching
  useEffect(() => { if (initiallyExpanded) setExpanded(true) }, [initiallyExpanded])
  if (count === 0) return null
  return <div className="mt-1 border-t border-line pt-1">
    <button type="button" aria-expanded={open} aria-controls={id} aria-disabled={searching || undefined}
      className={cx("flex min-h-10 w-full items-center gap-2 rounded-row border-0 bg-transparent px-2 text-left text-ui text-ink hover:bg-hover phone:min-h-11", FOCUS_RING)}
      onClick={() => { if (!searching) setExpanded(value => !value) }}>
      <span className="min-w-0 flex-1">Legacy models <span className="text-meta text-muted">({count})</span></span>
      <span className={open ? "rotate-180" : undefined}><Icon name="chevron_d" size={12} /></span>
    </button>
    {open ? <div id={id}>{children}</div> : null}
  </div>
}
