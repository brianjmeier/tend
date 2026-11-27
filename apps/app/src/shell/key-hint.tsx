import { Kbd } from "../kit/primitives"
import { printedFor, type ShellCommand } from "./keys"

export function KeyHint({ command }: { readonly command: ShellCommand["kind"] }) {
  const printed = printedFor(command)
  if (printed === null) return null
  return (
    <span aria-hidden="true" className="touch:hidden">
      <Kbd>{printed}</Kbd>
    </span>
  )
}
