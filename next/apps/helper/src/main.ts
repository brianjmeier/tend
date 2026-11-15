import { lines } from "../../../packages/programs/src/claude-code/lines"
import { realWorld } from "../../../packages/world/src/real"
import { DOORS, hook } from "./hook"
import { relay } from "./relay"

const TOKEN = "TEND_TENDY_TOKEN"
const USAGE = "usage: main.ts mcp --socket <path> | main.ts hook --socket <path> --program <name>"

const refuse = (why: string): never => {
  process.stderr.write(`tend helper: ${why}\n`)
  process.exit(2)
}

const written = (stream: NodeJS.WriteStream, text: string): Promise<void> =>
  new Promise((resolve, reject) => {
    if (text === "") resolve()
    else stream.write(text, (error) => (error ? reject(error) : resolve()))
  })

const [job, ...rest] = process.argv.slice(2)
const world = realWorld()

if (job === "mcp") {
  const [flag, socket] = rest
  if (flag !== "--socket" || socket === undefined || rest.length !== 2) refuse(USAGE)
  const token = world.env.var(TOKEN) ?? refuse(`${TOKEN} is not set`)
  await relay({ http: world.http, socket: socket ?? "", token, lines: lines(Bun.stdin.stream()), write: (line) => written(process.stdout, `${line}\n`) })
} else if (job === "hook") {
  const [socketFlag, socket, programFlag, program] = rest
  if (socketFlag !== "--socket" || socket === undefined || programFlag !== "--program" || program === undefined || rest.length !== 4) refuse(USAGE)
  const door = DOORS[program ?? ""] ?? refuse(`the hook speaks for ${Object.keys(DOORS).join(", ")}, not ${program}`)
  const said = await hook({ http: world.http, clock: world.clock, socket: socket ?? "", token: world.env.var(TOKEN), door, stdin: await Bun.stdin.text() })
  await written(process.stdout, said.stdout)
  await written(process.stderr, said.stderr)
  process.exit(said.code)
} else {
  refuse(USAGE)
}
