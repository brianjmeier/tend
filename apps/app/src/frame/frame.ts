import { lines } from "../../../../packages/kit/src/part"

export const FRAME = lines(
  'root = Stack("stack", [frame])',
  "frame = Shell([side, top, Outlet(), foot])",
  'side = Sidebar("Gardens", [Title("Tend"), Gardens("Gardens"), sideFoot])',
  'sideFoot = Bar("foot", [Machines("line"), Open("Settings", "settings", "settings"), Open("The kit", "list", "kit"), Theme()])',
  'top = Bar("top", [Path("Where you are"), Next("Next that needs you"), Out("Out"), Jump("Jump")])',
  'foot = Bar("foot", [Tendy("on")])',
)
