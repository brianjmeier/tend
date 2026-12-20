import { ProgramMark } from "../../../../../../packages/kit/src/parts/programmark/programmark";
import { ProgramMark as Mark } from "../../../kit/program-mark";
import { drawn } from "../drawing";

export const DrawnProgramMark = drawn(ProgramMark, ({ props }) => (
  <span
    role="img"
    aria-label={props.name}
    className="inline-flex flex-none text-ink"
  >
    <Mark kind={props.kind} size={16} />
  </span>
));
