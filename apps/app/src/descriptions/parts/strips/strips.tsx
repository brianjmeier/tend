import { Strips } from "../../../../../../packages/kit/src/parts/strips/strips"
import type { Board } from "../../../../../../packages/view/src/index"
import { AutomationsOff, LayoutChanges } from "../../../board/board"
import { RepositoryLine } from "../../../board/repository-line"
import { useOffered } from "../../../kit/offered"
import { boardIn, Reading, type Live } from "../../live"
import { drawn } from "../drawing"

const NOT_HERE = { words: "The garden in view is not here.", id: null }

function Lines({ board, live }: { readonly board: Board; readonly live: Live }) {
  const offers = useOffered()
  return (
    <div data-strips="" className="-mx-2 -mt-2 flex min-w-0 flex-col empty:hidden">
      {board.layout.kind === "changes" && offers.arrangeBoards ? <LayoutChanges of={board.of} count={board.layout.count} act={live.act} /> : null}
      {board.tendy.automations === "on" ? null : <AutomationsOff of={board.of} act={offers.readSettings ? live.act : null} overTalk={false} />}
      {board.repository !== null && offers.readSettings ? <RepositoryLine line={board.repository} /> : null}
    </div>
  )
}

export const DrawnStrips = drawn(Strips, () => (
  <Reading find={boardIn} missing={NOT_HERE}>
    {(board, live) => <Lines board={board} live={live} />}
  </Reading>
))
