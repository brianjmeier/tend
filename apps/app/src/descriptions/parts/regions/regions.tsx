import { Regions } from "../../../../../../packages/kit/src/parts/regions/regions";
import type { Board } from "../../../../../../packages/view/src/index";
import { useCovered, type Covered } from "../../covered";
import { useOffered } from "../../../kit/offered";
import { boardIn, Reading, type Live } from "../../live";
import { drawn } from "../drawing";
import { Shown } from "../region/region";

const NOT_HERE = { words: "The garden in view is not here." };

const coveredHere = (
  covered: Covered,
  shown: Board["regions"][number],
): boolean =>
  covered.named.has(shown.region.id) ||
  covered.kinds.has(shown.region.component);

function Every({
  board,
  live,
}: {
  readonly board: Board;
  readonly live: Live;
}) {
  const covered = useCovered();
  const left = board.regions.filter(
    (shown) =>
      !covered.drawn.has(shown.region.id) &&
      (!coveredHere(covered, shown) || shown.proposals.length > 0),
  );
  if (left.length === 0) return null;
  return (
    <section data-regions-part="" className="flex min-w-0 flex-col gap-4">
      {left.map((shown) => (
        <Shown
          key={shown.region.id}
          shown={shown}
          live={live}
          body={coveredHere(covered, shown) ? "not drawn" : "drawn"}
        />
      ))}
    </section>
  );
}

export const DrawnRegions = drawn(Regions, () => {
  const offered = useOffered();
  return (
    <Reading find={(live) => boardIn(live, offered)} missing={NOT_HERE}>
      {(board, live) => <Every board={board} live={live} />}
    </Reading>
  );
});
