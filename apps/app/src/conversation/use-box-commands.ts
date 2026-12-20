import { useEffect, useRef } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { ComposerCommand } from "../composer/keys";

export type BoxOrder = ComposerCommand | { readonly kind: "move" };

export type Boxes = {
  readonly hold: (
    tendy: TendyId,
    run: (order: BoxOrder) => boolean,
  ) => () => void;
};

export const useBoxCommands = (
  boxes: Boxes,
  tendy: TendyId,
  run: (order: BoxOrder) => boolean,
): void => {
  const ran = useRef(run);
  ran.current = run;
  useEffect(
    () => boxes.hold(tendy, (command) => ran.current(command)),
    [boxes, tendy],
  );
};
