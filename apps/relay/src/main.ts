import { realWorld } from "../../../packages/world/src/real"
import { relayArgsOf, startRelay } from "./program"

const USAGE = "usage: bun apps/relay/src/main.ts --port <port> [--host <address>] [--public-url <url>]"

const args = relayArgsOf(process.argv.slice(2))
if (args.kind === "refused") {
  process.stderr.write(`tend relay: ${args.why}\n${USAGE}\n`)
  process.exit(2)
}

const world = realWorld()
const relay = startRelay({
  hostname: args.hostname,
  port: args.port,
  publicUrl: args.publicUrl,
  clock: world.clock,
  random: world.random,
  crypto: world.crypto,
  report: (line) => {
    process.stderr.write(`tend relay: ${line}\n`)
  },
})
process.stdout.write(`tend relay: listening on ${relay.url}\n`)

const stop = (): void => {
  void relay.stop().finally(() => process.exit(0))
}
process.on("SIGTERM", stop)
process.on("SIGINT", stop)
