import { Strips } from "../../../../../../packages/kit/src/parts/strips/strips"
import type { Automations } from "../../../../../../packages/protocol/src/index"
import { automationsSaidIn } from "../../../../../../packages/view/src/automations"
import type { Board } from "../../../../../../packages/view/src/index"
import { repositoryWordsOf } from "../../../../../../packages/view/src/repository"
import { RepositoryPresses } from "../../region-kinds/repository-line"
import { useOffered } from "../../../kit/offered"
import { Press } from "../../../kit/primitives"
import { boardIn, Reading, type Live } from "../../live"
import { usePresses } from "../../presses"
import { drawn } from "../drawing"

const AUTOMATIONS_WORDS: Readonly<Record<Automations, string>> = { on: "Automations on", off: "Automations off" }

const NOT_HERE = { words: "The garden in view is not here.", id: null }

function Lines({ board, live }: { readonly board: Board; readonly live: Live }) {
  const offers = useOffered()
  const presses = usePresses()
  const said = automationsSaidIn(live.data, board.of)
  const changes = board.layout.kind === "changes" && offers.arrangeBoards ? board.layout.count : 0
  return (
    <div data-strips="" className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 empty:hidden">
      {changes === 0 ? null : (
        <span data-layout="changes" className="flex flex-wrap items-center gap-2">
          <span className="text-meta text-muted">{`${changes} ${changes === 1 ? "change" : "changes"} to this layout`}</span>
          <Press kind="ghost" icon="undo" onClick={() => void live.act({ kind: "discard", tendy: board.of })}>
            Discard
          </Press>
          <Press kind="quiet" icon="check" onClick={() => void live.act({ kind: "lock", tendy: board.of })}>
            Lock layout
          </Press>
        </span>
      )}
      {said === null ? null : (
        <span data-automations={said} className="flex flex-wrap items-center gap-2">
          <span className="text-meta text-muted">{AUTOMATIONS_WORDS[said]}</span>
          {offers.readSettings ? (
            <Press kind="ghost" icon="settings" onClick={() => void live.act({ kind: "settings", garden: board.of })}>
              Open settings
            </Press>
          ) : null}
        </span>
      )}
      {board.repository !== null && offers.readSettings ? (
        <span data-repository-line={board.repository.garden} className="flex flex-wrap items-center gap-2">
          <RepositoryPresses line={board.repository} words={repositoryWordsOf(board.repository).press} presses={presses} />
        </span>
      ) : null}
    </div>
  )
}

export const DrawnStrips = drawn(Strips, () => {
  const offered = useOffered()
  return (
    <Reading find={(live) => boardIn(live, offered)} missing={NOT_HERE}>
      {(board, live) => <Lines board={board} live={live} />}
    </Reading>
  )
})
