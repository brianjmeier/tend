import { Theme } from "../../../../../../packages/kit/src/parts/theme/theme";
import { useSeats } from "../../seats";
import { drawn } from "../drawing";

function Seated() {
  return <>{useSeats().theme()}</>;
}

export const DrawnTheme = drawn(Theme, () => <Seated />);
