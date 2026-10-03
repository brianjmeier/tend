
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
  readonly self: { readonly kind: TendBoardViewer["kind"]; readonly name?: string }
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
