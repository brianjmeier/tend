import { Switch as BaseSwitch } from "@base-ui/react/switch"

export function Switch({ label, on, onFlip }: { readonly label: string; readonly on: boolean; readonly onFlip: (on: boolean) => void }) {
  return (
    <BaseSwitch.Root
      checked={on}
      onCheckedChange={(next) => onFlip(next)}
      aria-label={label}
      className="relative h-4 w-[30px] shrink-0 cursor-pointer rounded-full border-0 bg-line p-0 transition-colors focus-visible:outline-2 focus-visible:outline-accent data-checked:bg-accent motion-reduce:transition-none"
    >
      <BaseSwitch.Thumb
        aria-hidden="true"
        className="absolute left-0.5 top-0.5 size-3 rounded-full bg-control-thumb shadow-thumb transition-transform data-checked:translate-x-3.5 motion-reduce:transition-none"
      />
    </BaseSwitch.Root>
  )
}
