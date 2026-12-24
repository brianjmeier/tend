import { useContext, useLayoutEffect, useRef } from "react";

import type { TendyId } from "../../../../packages/protocol/src/index";
import type { ComposerCommand } from "../composer/keys";
import type { PaneId } from "../shell/layout";
import { PaneIdentity } from "../shell/pane-id";

export type BoxOrder =
  ComposerCommand | { readonly kind: "move" } | { readonly kind: "find" };

export type Boxes = {
  readonly hold: (
    tendy: TendyId,
    run: (order: BoxOrder) => boolean,
    pane: PaneId | null,
  ) => () => void;
};

export const useBoxCommands = (
  boxes: Boxes,
  tendy: TendyId,
  run: (order: BoxOrder) => boolean,
): void => {
  const ran = useRef(run);
  const pane = useContext(PaneIdentity);
  ran.current = run;
  useLayoutEffect(
    () => boxes.hold(tendy, (command) => ran.current(command), pane),
    [boxes, tendy, pane],
  );
};
