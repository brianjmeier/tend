import { Kbd } from "../kit/primitives"
import { printedFor, type ShellCommand } from "./keys"

export function KeyHint({ command }: { readonly command: ShellCommand["kind"] }) {
  const printed = printedFor(command)
  if (printed === null) return null
  return (
    <span aria-hidden="true">
      <Kbd>{printed}</Kbd>
    </span>
  )
}
