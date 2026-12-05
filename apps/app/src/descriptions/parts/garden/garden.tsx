import { Garden } from "../../../../../../packages/kit/src/parts/garden/garden"
import { TendyChip } from "../../../transcript/tendy-refs"
import { openGarden, Reading, tendyIn } from "../../live"
import { drawn } from "../drawing"
import { NO_GARDEN } from "../tie/tie"

export const DrawnGarden = drawn(Garden, ({ props }) => (
  <Reading find={({ data }) => tendyIn(data, props.to)} missing={NO_GARDEN}>
    {(tendy, live) => <TendyChip tendy={tendy} open={(to) => void openGarden(live, to)} stands="as the press" />}
  </Reading>
))
