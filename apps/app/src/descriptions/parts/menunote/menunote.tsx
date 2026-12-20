import { MenuNote } from "../../../../../../packages/kit/src/parts/menunote/menunote";
import { drawn } from "../drawing";

export const DrawnMenuNote = drawn(MenuNote, ({ props }) => (
  <p className="m-0 break-words text-meta text-muted">{props.words}</p>
));
