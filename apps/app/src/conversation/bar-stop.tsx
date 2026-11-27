import type { Client } from "../../../../packages/client/src/index"
import type { TendyId } from "../../../../packages/protocol/src/index"
import { STOP_WORD } from "../composer/composer"
import { PressButton } from "../descriptions/parts/press/press"
import { useReach } from "../kit/offered"
import { intoBox, together, type Held } from "./conversation"
import { useStop } from "./stop"
import { useStopAct } from "../descriptions/frame-state"

const STOP = "Stop"

export function BarStop({ client, tendy, working, onHeld, onRefused }: { readonly client: Client; readonly tendy: TendyId; readonly working: boolean; readonly onHeld: (change: (held: Held) => Held) => void; readonly onRefused: (why: string) => void }) {
  const { offered } = useReach()
  const stopper = useStop(client, tendy, working, (withdrawn) => onHeld((was) => intoBox(was, together(withdrawn))), onRefused)
  const word = stopper.stop.kind === "none" ? STOP : STOP_WORD[stopper.stop.kind]
  const held = !working || !offered.stopTurns || stopper.stop.kind !== "none"
  useStopAct(held ? null : stopper.press)
  if (!offered.stopTurns) return null
  return <PressButton look="plain" glyph="square" word={word} disabled={held} onPress={stopper.press} />
}
