import { useContext } from "react";
import { createPortal } from "react-dom";

import type { TendyId } from "../../../../packages/protocol/src/index";
import { faceIn } from "../../../../packages/view/src/calls";
import type { Data } from "../../../../packages/view/src/index";
import { tendyIn, whoIn } from "../descriptions/live";
import { Sprite } from "../face/sprite";
import { INSET_PX } from "../kit/inset";
import { GardenCoverTarget } from "../shell/pane-id";
import { StandsHere } from "../start/opening-view";

/** A Tendy where its board will have it, to be landed on and looked at, not talked to yet. */
export function CornerStands({
  data,
  tendy,
}: {
  readonly data: Data;
  readonly tendy: TendyId;
}) {
  const pane = useContext(GardenCoverTarget);
  const planted = tendyIn(data, tendy);
  const who = whoIn(data, tendy);
  if (!pane || planted === null || who === null) return null;
  return createPortal(
    <span
      aria-hidden="true"
      className="pointer-events-none absolute flex size-14 items-center justify-center"
      style={{ right: INSET_PX, bottom: INSET_PX }}
    >
      <StandsHere palette={who.palette} here={true} hidden={false}>
        <Sprite
          palette={who.palette}
          size="garden"
          pose={faceIn(data, planted).pose}
          ahead={null}
        />
      </StandsHere>
    </span>,
    pane,
  );
}
