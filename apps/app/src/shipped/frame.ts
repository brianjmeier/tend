import { lines } from "../../../../packages/kit/src/part"
import type { Offered } from "../../../../packages/view/src/offered"

export const frameFor = (offered: Offered, reached: boolean): string =>
  lines(
    'root = Stack("stack", [frame])',
    "frame = Shell([side, Outlet()])",
    'side = Sidebar("Gardens", [Wordmark("Tend", "sprout", "initial"), Jump("Jump"), Steps(), Gardens("Gardens"), sideFoot])',
    `sideFoot = Bar("foot", [${reached ? 'Machines("line"), ' : ""}Open("Settings", "settings", "settings"), ${offered.readArchive ? 'Open("Archive", "archive", "archive"), ' : ""}Open("The kit", "list", "kit")${offered.keepAppearance ? ", Theme()" : ""}])`,
  )
