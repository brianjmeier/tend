import { Kbd } from "../kit/primitives"
import { printedFor, type Mods, type ShellCommand } from "./keys"

export function KeyHint({ command, mods }: { readonly command: ShellCommand["kind"]; readonly mods: Mods }) {
  return (
    <span aria-hidden="true" className="touch:hidden">
      <Kbd>{printedFor(command, mods)}</Kbd>
    </span>
  )
}
