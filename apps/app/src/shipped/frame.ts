import { lines } from "../../../../packages/kit/src/part";
import {
  tabOffered,
  type Offered,
} from "../../../../packages/view/src/offered";

const footOf = (offered: Offered, reached: boolean): readonly string[] => [
  ...(reached ? ['Machines("line")'] : []),
  'Open("Settings", "settings", "settings")',
  ...(tabOffered({ kind: "archive" }, offered)
    ? ['Open("Archive", "archive", "archive")']
    : []),
  ...(offered.keepAppearance ? ["Theme()"] : []),
];

export const frameFor = (offered: Offered, reached: boolean): string =>
  lines(
    'root = Stack("stack", [frame])',
    "frame = Shell([side, Outlet()])",
    'side = Sidebar("Gardens", [Wordmark("Tend", "sprout", "initial"), Open("Home", "home", "home"), Jump("Jump"), Steps(), Gardens("Gardens"), sideFoot])',
    `sideFoot = Bar("foot", [${footOf(offered, reached).join(", ")}])`,
  );
