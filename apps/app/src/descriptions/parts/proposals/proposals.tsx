import { Proposals } from "../../../../../../packages/kit/src/parts/proposals/proposals";
import {
  waitingLinesOf,
  type AsksView,
} from "../../../../../../packages/view/src/index";
import { WaitingCallLine } from "../../../asks/trouble-card";
import type { Offered } from "../../../../../../packages/view/src/offered";
import { useOffered } from "../../../kit/offered";
import { regionIn, useLive, type Live } from "../../live";
import { drawn } from "../drawing";
import { Card, regionAbout } from "../../card";
import { cardNameOf } from "../region/region";
import { useDrawingNamer } from "../../drawing-name";

const asksIn = (
  live: Live,
  region: string,
  offered: Offered,
): AsksView | null => {
  const view = regionIn(live, region, offered)?.view;
  return view?.shape === "asks" ? view.view : null;
};

function Proposed({
  asks,
  live,
  region,
}: {
  readonly asks: AsksView;
  readonly live: Live;
  readonly region: string;
}) {
  const offered = useOffered();
  const shown = regionIn(live, region, offered);
  const named = useDrawingNamer();
  const lines = waitingLinesOf(asks);
  if (shown === null || lines.length === 0) return null;
  return (
    <>
      <Card
        tendy={live.here}
        about={regionAbout(shown.region.id, cardNameOf(shown, named))}
        name={cardNameOf(shown, named)}
        proposals={[]}
        erases={null}
        as="section"
        look="flex min-w-0 flex-col divide-y divide-line"
        marks={{ "data-proposals-part": "" }}
      >
        {lines.map((line) => (
          <WaitingCallLine key={line.key} line={line} />
        ))}
      </Card>
    </>
  );
}

export const DrawnProposals = drawn(Proposals, ({ props }) => {
  const offered = useOffered();
  const live = useLive();
  const asks = asksIn(live, props.region, offered);
  return asks === null ? null : (
    <Proposed asks={asks} live={live} region={props.region} />
  );
});
