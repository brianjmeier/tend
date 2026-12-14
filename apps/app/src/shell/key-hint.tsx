import { Kbd } from "../kit/primitives"
import { facedKey } from "./key-face"
import { printedFor, type Mods, type ShellCommand } from "./keys"

export function KeyHint({ command, mods }: { readonly command: ShellCommand["kind"]; readonly mods: Mods }) {
  return (
    <span aria-hidden="true" className="touch:hidden">
      <Kbd>{facedKey(printedFor(command, mods))}</Kbd>
    </span>
  )
}
