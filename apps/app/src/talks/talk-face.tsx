import type { TendyId } from "../../../../packages/protocol/src/index";
import { faceIn } from "../../../../packages/view/src/calls";
import { tendyIn, whoIn, type Live } from "../descriptions/live";
import { Sprite, type SpriteSize } from "../face/sprite";

export function TalkFace({
  live,
  tendy,
  size,
}: {
  readonly live: Live;
  readonly tendy: TendyId;
  readonly size: SpriteSize;
}) {
  const planted = tendyIn(live.data, tendy);
  const who = whoIn(live.data, tendy);
  return planted === null || who === null ? null : (
    <Sprite
      palette={who.palette}
      size={size}
      pose={faceIn(live.data, planted).pose}
      ahead={null}
    />
  );
}
