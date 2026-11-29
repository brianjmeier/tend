import { Surface, type Ports } from "./descriptions/description"
import { TENDY_ALONE } from "./shipped/garden"

export function TendyAlone({ ports }: { readonly ports: Ports }) {
  return <Surface text={TENDY_ALONE} ports={ports} />
}
