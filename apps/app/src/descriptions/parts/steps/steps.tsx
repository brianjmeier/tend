import { Steps } from "../../../../../../packages/kit/src/parts/steps/steps"
import { useSeats } from "../../seats"
import { drawn } from "../drawing"

function Seated() {
  return <>{useSeats().steps()}</>
}

export const DrawnSteps = drawn(Steps, () => <Seated />)
