/** The context's one-shot naming seam: never invoke a real model or profile. */
import { recordEvent } from "../terminal"

const args = process.argv.slice(2)
if (!args.includes("-p") || !args.includes("--no-session")) {
  throw new Error("The acceptance pi fixture only supports sessionless naming.")
}
recordEvent(process.env.TEND_A_HOME!, { kind: "naming", args })
// An empty model answer deliberately leaves the author's original title intact.
