import { Tie } from "../../../../../../packages/kit/src/parts/tie/tie";
import { Icon } from "../../../kit/icons";
import { openGarden } from "../../../transcript/tendy-refs";
import type { Live } from "../../live";
import { useActAt } from "../../frame-state";
import type { Tendy as Planted } from "../../../../../../packages/view/src/index";
import { drawn } from "../drawing";
import { GardenChip, GardenOf } from "../garden/garden";
import { Linked } from "../../../transcript/markdown";

function TiedTo({
  tendy,
  live,
  words,
}: {
  readonly tendy: Planted;
  readonly live: Live;
  readonly words: string;
}) {
  return (
    <p
      ref={useActAt("ties", () => void openGarden(live.act, tendy.id))}
      data-tie=""
      className="relative z-[1] m-0 flex min-w-0 max-w-full items-start gap-1.5 py-1 text-meta text-muted touch:min-h-11 touch:items-center"
    >
      <span className="mt-px flex-none text-faint">
        <Icon name="chevron_r" size={14} />
      </span>
      <span className="min-w-0">
        <Linked text={words} /> <GardenChip tendy={tendy} live={live} />
      </span>
    </p>
  );
}

export const DrawnTie = drawn(Tie, ({ props }) => (
  <GardenOf to={props.to}>
    {(tendy, live) => <TiedTo tendy={tendy} live={live} words={props.words} />}
  </GardenOf>
));
