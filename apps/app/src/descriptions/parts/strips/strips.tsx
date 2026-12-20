import { Strips } from "../../../../../../packages/kit/src/parts/strips/strips";
import type { Automations } from "../../../../../../packages/protocol/src/index";
import { automationsSaidIn } from "../../../../../../packages/view/src/automations";
import type { Board } from "../../../../../../packages/view/src/index";
import { useOffered } from "../../../kit/offered";
import { Press } from "../../../kit/primitives";
import { boardIn, Reading, type Live } from "../../live";
import { drawn } from "../drawing";

const AUTOMATIONS_WORDS: Readonly<Record<Automations, string>> = {
  on: "Automations on",
  off: "Automations off",
};

const NOT_HERE = { words: "The garden in view is not here." };

function Lines({
  board,
  live,
}: {
  readonly board: Board;
  readonly live: Live;
}) {
  const offers = useOffered();
  const said = automationsSaidIn(live.data, board.of);
  const changes =
    board.layout.kind === "changes" && offers.arrangeBoards
      ? board.layout.count
      : 0;
  return (
    <div
      data-strips=""
      className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 empty:hidden"
    >
      {changes === 0 ? null : (
        <span
          data-layout="changes"
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-meta text-muted">{`${changes} ${changes === 1 ? "change" : "changes"} to this layout`}</span>
          <Press
            kind="ghost"
            icon="undo"
            onClick={() => void live.act({ kind: "discard", tendy: board.of })}
          >
            Discard
          </Press>
          <Press
            kind="quiet"
            icon="check"
            onClick={() => void live.act({ kind: "lock", tendy: board.of })}
          >
            Lock layout
          </Press>
        </span>
      )}
      {said === null ? null : (
        <span
          data-automations={said}
          className="flex flex-wrap items-center gap-2 touch:gap-1.5"
        >
          <span
            aria-hidden="true"
            className={
              said === "on"
                ? "order-last size-1.5 rounded-full bg-green touch:order-first"
                : "order-last size-1.5 rounded-full bg-line-strong touch:order-first"
            }
          />
          <span className="text-meta text-muted">
            {AUTOMATIONS_WORDS[said]}
          </span>
        </span>
      )}
    </div>
  );
}

export const DrawnStrips = drawn(Strips, () => {
  const offered = useOffered();
  return (
    <Reading find={(live) => boardIn(live, offered)} missing={NOT_HERE}>
      {(board, live) => <Lines board={board} live={live} />}
    </Reading>
  );
});
