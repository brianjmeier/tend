import { Outlet } from "../../../../../../packages/kit/src/parts/outlet/outlet";
import { useSeats } from "../../seats";
import { drawn } from "../drawing";

function Seated() {
  return <>{useSeats().outlet()}</>;
}

export const DrawnOutlet = drawn(Outlet, () => <Seated />);
