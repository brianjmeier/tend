import { lines } from "../../../packages/programs/src/claude-code/lines"
import { realWorld } from "../../../packages/world/src/real"
import { relay } from "./relay"

const TOKEN = "TEND_TENDY_TOKEN"

const refuse = (why: string): never => {
  process.stderr.write(`tend helper: ${why}\n`)
  process.exit(2)
}

const [job, flag, socket] = process.argv.slice(2)
if (job !== "mcp" || flag !== "--socket" || socket === undefined) refuse("usage: main.ts mcp --socket <path>")
const world = realWorld()
const token = world.env.var(TOKEN) ?? refuse(`${TOKEN} is not set`)

await relay({
  http: world.http,
  socket: socket ?? "",
  token,
  lines: lines(Bun.stdin.stream()),
  write: (line) =>
    new Promise((resolve, reject) => {
      process.stdout.write(`${line}\n`, (error) => (error ? reject(error) : resolve()))
    }),
})
