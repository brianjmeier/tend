import { lines } from "../../../../packages/kit/src/part"
import type { Offered } from "../../../../packages/view/src/offered"

export const frameFor = (offered: Offered): string =>
  lines(
    'root = Stack("stack", [frame])',
    "frame = Shell([side, top, Outlet(), foot])",
    'side = Sidebar("Gardens", [Wordmark("Tend", "sprout", "initial"), Jump("Jump"), Gardens("Gardens"), sideFoot])',
    `sideFoot = Bar("foot", [Machines("line"), Open("Settings", "settings", "settings"), Open("The kit", "list", "kit")${offered.keepAppearance ? ", Theme()" : ""}])`,
    'top = Bar("top", [Jump("Jump")])',
    `foot = Bar("foot", [Tendy("on", "${offered.startTendies ? "on" : "off"}", [Next("Tend")])])`,
  )

export const WHERE_IN_A_PANE = 'root = Stack("row", [Out("Out"), Path("Where you are")])'
