import { handedOn, succeeded, type World } from "tend"

export type SignIn = { readonly kind: "token"; readonly token: string } | { readonly kind: "none" }

type Machine = Pick<World, "processes" | "env">

type Asked = { readonly program: string; readonly args: readonly string[]; readonly env: readonly (readonly [string, string])[]; readonly stdin: string }

const PASSED = ["PATH", "HOME"]

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const GH: Asked = { program: "gh", args: ["auth", "token", "--hostname", "github.com"], env: [], stdin: "" }

const GIT: Asked = { program: "git", args: ["credential", "fill"], env: [["GIT_TERMINAL_PROMPT", "0"], ["GCM_INTERACTIVE", "never"]], stdin: "protocol=https\nhost=github.com\n\n" }

const said = async (machine: Machine, asked: Asked, signal: AbortSignal): Promise<string> => {
  const command = { program: asked.program, args: asked.args, cwd: "/", env: [...handedOn(machine.env, PASSED), ...asked.env], stdin: encoder.encode(asked.stdin) }
  const output = await machine.processes.run(command, signal).catch(() => null)
  return output !== null && succeeded(output) ? decoder.decode(output.stdout) : ""
}

const signInOf = (token: string): SignIn => (token === "" ? { kind: "none" } : { kind: "token", token })

const passwordIn = (filled: string): string => filled.split("\n").find((line) => line.startsWith("password="))?.slice("password=".length).trim() ?? ""

export const machineSignIn = async (machine: Machine, signal: AbortSignal): Promise<SignIn> => {
  const gh = signInOf((await said(machine, GH, signal)).trim())
  if (gh.kind === "token") return gh
  return signInOf(passwordIn(await said(machine, GIT, signal)))
}
