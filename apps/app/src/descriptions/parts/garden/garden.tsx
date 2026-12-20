import type { ReactNode } from "react";

import { Garden } from "../../../../../../packages/kit/src/parts/garden/garden";
import type { Tendy } from "../../../../../../packages/view/src/index";
import { openGarden, TendyChip } from "../../../transcript/tendy-refs";
import { Reading, tendyIn, type Live, type Missing } from "../../live";
import { drawn } from "../drawing";

export const NO_GARDEN: Missing = { words: "That garden is no longer there." };

export function GardenOf({
  to,
  children,
}: {
  readonly to: string;
  readonly children: (tendy: Tendy, live: Live) => ReactNode;
}) {
  return (
    <Reading find={({ data }) => tendyIn(data, to)} missing={NO_GARDEN}>
      {children}
    </Reading>
  );
}

export function GardenChip({
  tendy,
  live,
}: {
  readonly tendy: Tendy;
  readonly live: Live;
}) {
  return (
    <TendyChip
      tendy={tendy}
      open={(to) => void openGarden(live.act, to)}
      stands="as the press"
    />
  );
}

export const DrawnGarden = drawn(Garden, ({ props }) => (
  <GardenOf to={props.to}>
    {(tendy, live) => <GardenChip tendy={tendy} live={live} />}
  </GardenOf>
));
