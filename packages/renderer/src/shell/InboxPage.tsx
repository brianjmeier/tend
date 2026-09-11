/**
 * The Inbox (h6; gen_inbox.py): one list of everything that needs you or
 * came back, off the daemon's feed. Header = name · 'N unread · M need you'
 * · Needs you / All (the active filter is the quiet press, the other ghost)
 * · Mark all read; no ⋯. Rows = kit InboxRow under Today / Earlier plates.
 * Click = open the target in the focused pane and mark read; hover = mark
 * read · open beside (a failed launch: Retry · mark read; an open authored
 * row that carries one: Reply). Each row prints ONE state word (needs you ·
 * returned · gone · …) and the sentence; read is the dot and the weight,
 * never a word — D-06: read is not resolved.
 */

import { useMemo, useState } from "react"

import type { TendInboxItem } from "../../../protocol/src/client"
import { EmptyState, IconButton, InboxRow, PageHeader, Plate, Press, type PaneNav } from "../../../kit/src/index"
import { Segmented } from "../../../kit/src/primitives"
import { useNow } from "./clock"
import {
  inboxAge,
  inboxAvailable,
  inboxBuckets,
  inboxEmptyLine,
  inboxFiltered,
  inboxSubtitle,
  inboxWhat,
  inboxWord,
  type InboxFilter,
  type InboxWorldContext,
} from "./inbox-model"

export function InboxPage({
  items,
  contexts,
  now: given,
  onOpen,
  onRead,
  onReadAll,
  onRetry,
  onReply,
  onMenu,
  nav,
  phone,
  inset,
  menuFor,
}: {
  readonly items: readonly TendInboxItem[]
  /** The snapshot's contexts, to say whether a row's target is still here. */
  readonly contexts?: readonly InboxWorldContext[]
  /** The caller's clock; absent, the shell's ticking one (ledger 210 #11). */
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
  /** An authored row's Reply — dispatched only for a row that carries one
   *  and is still unresolved. */
  readonly onReply?: (item: TendInboxItem) => void
}) {
  /* The ages move on their own: one tick a minute for the whole page. */
  const ticking = useNow()
  const now = given ?? ticking
  const [filter, setFilter] = useState<InboxFilter>("all")
  const buckets = useMemo(() => inboxBuckets(inboxFiltered(items, filter), now), [items, filter, now])
  const allRead = useMemo(() => items.every((item) => item.read), [items])
  /* The chosen filter wears the wash, the other is a quiet word — no
     bordered press on either (TDA-40). */
  const filters = (
    <Segmented
      label="Filter"
      value={filter}
      options={[
        { value: "needs", label: "Needs you" },
        { value: "all", label: "All" },
      ]}
      onChange={setFilter}
      size={phone ? "touch" : "sm"}
      className={phone ? "h-[52px] flex-none px-4" : undefined}
    />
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
        {buckets.length === 0 ? <EmptyState icon="inbox">{inboxEmptyLine(filter)}</EmptyState> : null}
        {buckets.map((bucket) => (
          <div key={bucket.label}>
            <Plate label={bucket.label} count={bucket.items.length} className="sticky top-0 z-[1] bg-surface" />
            {bucket.items.map((item) => (
              <InboxRow
                key={item.id}
                menuOpen={menuFor === item.id}
                kind={item.kind}
                title={item.title}
                word={inboxWord(item, inboxAvailable(item, contexts))}
                what={inboxWhat(item)}
                source={item.source}
                age={inboxAge(item.at, now)}
                unread={!item.read}
                onOpen={() => onOpen(item, "replace")}
                onRead={() => onRead(item)}
                onOpenBeside={() => onOpen(item, "beside")}
                onRetry={() => onRetry(item)}
                onReply={onReply === undefined || item.reply === undefined || !item.unresolved ? undefined : () => onReply(item)}
                onLongPress={onMenu === undefined ? undefined : (at) => onMenu(item, at)}
              />
            ))}
          </div>
        ))}
      </div>
    </>
  )
}
