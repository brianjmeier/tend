/**
 * The Inbox (h6; gen_inbox.py): one list of everything that needs you or
 * came back, off the daemon's feed. Header = name · 'N unread · M need you'
 * · Needs you / All (the active filter is the quiet press, the other ghost)
 * · Mark all read; no ⋯. Rows = kit InboxRow under Today / Earlier plates.
 * Click = open the target in the focused pane and mark read; hover = mark
 * read · open beside (a failed launch: Retry · mark read).
 */

import { useMemo, useState } from "react"

import type { TendInboxItem } from "../../../protocol/src/client"
import { IconButton, InboxRow, PageHeader, Plate, Press, type PaneNav } from "../../../kit/src/index"
import { inboxAge, inboxBuckets, inboxEmptyLine, inboxFiltered, inboxSubtitle, type InboxFilter } from "./inbox-model"

export function InboxPage({
  items,
  now = Date.now(),
  onOpen,
  onRead,
  onReadAll,
  onRetry,
  onMenu,
  nav,
  phone,
  inset,
  menuFor,
}: {
  readonly items: readonly TendInboxItem[]
  readonly now?: number
  /** The row's menu on a long press (g-q4 a): mark read · open beside · Retry. */
  readonly onMenu?: (item: TendInboxItem, at: { readonly x: number; readonly y: number }) => void
  /** The item whose ⋯ menu stands open (its row keeps the hover state). */
  readonly menuFor?: string | null
  readonly nav?: PaneNav
  readonly phone?: boolean
  readonly inset?: boolean
  /** Open the item's target: in the focused pane, or beside it. */
  readonly onOpen: (item: TendInboxItem, how: "replace" | "beside") => void
  readonly onRead: (item: TendInboxItem) => void
  readonly onReadAll: () => void
  /** A failed launch's Retry (h6). */
  readonly onRetry: (item: TendInboxItem) => void
}) {
  const [filter, setFilter] = useState<InboxFilter>("all")
  const buckets = useMemo(() => inboxBuckets(inboxFiltered(items, filter), now), [items, filter, now])
  const allRead = useMemo(() => items.every((item) => item.read), [items])
  const filters = (
    <div role="radiogroup" aria-label="Filter" className={phone ? "flex h-[52px] flex-none items-center gap-[6px] px-4" : "flex items-center gap-[10px]"}>
      {(["needs", "all"] as const).map((each) => (
        <Press
          key={each}
          kind={filter === each ? "quiet" : "ghost"}
          size={phone ? "touch" : "sm"}
          onClick={() => setFilter(each)}
        >
          {each === "needs" ? "Needs you" : "All"}
        </Press>
      ))}
    </div>
  )
  return (
    <>
      <PageHeader title="Inbox" sub={inboxSubtitle(items)} nav={nav} phone={phone} inset={inset}>
        {phone ? (
          /* The bar's ✓ = Mark all read (page 5 G1). */
          <IconButton name="check" label="Mark all read" size={20} box={44} className="rounded-card" disabled={allRead} reason="Nothing unread" onClick={onReadAll} />
        ) : (
          <>
            {filters}
            <Press kind="ghost" size="sm" icon="check" disabled={allRead} onClick={onReadAll}>
              Mark all read
            </Press>
          </>
        )}
      </PageHeader>
      {phone ? filters : null}
      <div className={phone ? "min-h-0 flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom)]" : "min-h-0 flex-1 overflow-y-auto px-2 pb-2 pt-1"}>
        {buckets.length === 0 ? <div className="px-3 py-2 text-row-title text-muted">{inboxEmptyLine(filter)}</div> : null}
        {buckets.map((bucket) => (
          <div key={bucket.label}>
            <Plate label={bucket.label} count={bucket.items.length} className="sticky top-0 z-[1] bg-surface" />
            {bucket.items.map((item) => (
              <InboxRow
                key={item.id}
                menuOpen={menuFor === item.id}
                kind={item.kind}
                title={item.title}
                what={item.what}
                source={item.source}
                age={inboxAge(item.at, now)}
                unread={!item.read}
                onOpen={() => onOpen(item, "replace")}
                onRead={() => onRead(item)}
                onOpenBeside={() => onOpen(item, "beside")}
                onRetry={() => onRetry(item)}
                onLongPress={onMenu === undefined ? undefined : (at) => onMenu(item, at)}
              />
            ))}
          </div>
        ))}
      </div>
    </>
  )
}
