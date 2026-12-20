import type {
  From,
  ListedSetting,
} from "../../../../packages/protocol/src/index";
import { isHere } from "./edits";
import { shownApart } from "./shown-apart";

export const drawnOnThePage =
  (here: From) =>
  (listed: ListedSetting): boolean =>
    !shownApart(listed) &&
    (listed.setting.control.kind !== "secret" || isHere(listed.from, here));
