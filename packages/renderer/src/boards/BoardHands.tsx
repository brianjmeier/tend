/**
 * The other hands on a board. `BoardViewerChips` prints every hand that is
 * not this one as a chip — the desktop reads "phone" or "tablet", the phone
 * reads "mac" — off the snapshot's `boardViewers`. The announcing half is
 * `useBoardPresence`, which BoardCanvas runs for the board on its sheet;
 * nothing here is a second wire.
 */

import type { TendBoardViewer } from "../../../protocol/src/client"
import { Chip } from "../../../kit/src/index"
import { othersOf, viewerWord } from "./hand"

export { DESKTOP_HAND } from "./hand"

export function BoardViewerChips({
  viewers,
  self,
  className,
}: {
  readonly viewers: readonly TendBoardViewer[] | undefined
  /** This screen's hand — the daemon's answer when it has one, else what
   *  the screen announced. */
  readonly self: { readonly kind: TendBoardViewer["kind"]; readonly name?: string }
  /** Where the chips stand — inline in a bar, or laid over the sheet. */
  readonly className?: string
}) {
  const others = othersOf(viewers, self)
  if (others.length === 0) return null
  return (
    <div
      className={className ?? "flex items-center gap-1.5"}
      data-board-hands=""
      aria-label="Also on this board"
    >
      {others.map((other) => (
        <span key={`${other.kind} ${other.name}`} className="inline-flex" title={other.name} data-board-viewer={other.kind}>
          <Chip>{viewerWord(other)}</Chip>
        </span>
      ))}
    </div>
  )
}
