import { Surface, type Ports } from "./descriptions/description"
import { TENDY_ALONE } from "./shipped/garden"

export function TendyAlone({ ports }: { readonly ports: Ports }) {
  return (
    <div data-tendy-alone="" className="pointer-events-none absolute inset-0 z-[2] flex flex-col [&>div]:flex-1 [&>div>[aria-busy]]:flex-1">
      <Surface text={TENDY_ALONE} ports={ports} />
    </div>
  )
}
