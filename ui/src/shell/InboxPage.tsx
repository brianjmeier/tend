/**
 * The Inbox (h6; gen_inbox.py): one list of everything that needs you or
 * came back, off the daemon's feed. Header = name · 'N unread · M need you'
 * · Needs you / All (the active filter is the quiet press, the other ghost)
 * · Mark all read; no ⋯. Rows = kit InboxRow under Today / Earlier plates.
 * Click = open the target in the focused pane and mark read; hover = mark
 * read · open beside (a failed launch: Retry · mark read).
 */

import { useMemo, useState } from "react"

import type { TendInboxItem } from "../client"
import { InboxRow, Plate, Press } from "../kit"
import { inboxAge, inboxBuckets, inboxEmptyLine, inboxFiltered, inboxSubtitle, type InboxFilter } from "./inbox-model"

export function InboxPage({
  items,
  now = Date.now(),
  onOpen,
  onRead,
  onReadAll,
  onRetry,
}: {
  readonly items: readonly TendInboxItem[]
  readonly now?: number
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
  return (
    <>
      <div className="flex h-[50px] flex-none items-center gap-[10px] border-b border-line pl-5 pr-3" data-tauri-drag-region="">
        <div className="min-w-0">
          <div className="text-pane-title font-semibold text-ink">Inbox</div>
          <div className="text-meta text-muted">{inboxSubtitle(items)}</div>
        </div>
        <span className="flex-1" data-tauri-drag-region="" />
        <div role="radiogroup" aria-label="Filter" className="flex items-center gap-[10px]">
          {(["needs", "all"] as const).map((each) => (
            <Press
              key={each}
              kind={filter === each ? "quiet" : "ghost"}
              size="sm"
              onClick={() => setFilter(each)}
            >
              {each === "needs" ? "Needs you" : "All"}
            </Press>
          ))}
        </div>
        <Press kind="ghost" size="sm" icon="check" disabled={allRead} onClick={onReadAll}>
          Mark all read
        </Press>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 pt-1">
        {buckets.length === 0 ? <div className="px-3 py-2 text-row-title text-muted">{inboxEmptyLine(filter)}</div> : null}
        {buckets.map((bucket) => (
          <div key={bucket.label}>
            <Plate label={bucket.label} className="sticky top-0 z-[1] bg-surface" />
            {bucket.items.map((item) => (
              <InboxRow
                key={item.id}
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
              />
            ))}
          </div>
        ))}
      </div>
    </>
  )
}
