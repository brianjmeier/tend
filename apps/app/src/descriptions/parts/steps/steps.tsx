import { Steps } from "../../../../../../packages/kit/src/parts/steps/steps";
import { useSeats } from "../../seats";
import { drawn } from "../drawing";

function Seated() {
  return <>{useSeats().steps("folded")}</>;
}

export function PeekingSteps() {
  return <>{useSeats().steps("peeking")}</>;
}

export const DrawnSteps = drawn(Steps, () => <Seated />);
