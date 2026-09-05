/**
 * The relay as a program: `bun run relay-entry.ts`. Reads its door from the
 * environment. Program construction lives separately so its durable registry
 * lifecycle can be exercised without importing process signal handlers.
 */
import { startRelayProgram } from "./relay-program"

const relay = startRelayProgram(process.env)
console.error(`[tend relay] listening on ${relay.url}`)

const stop = () => {
  void relay.stop().finally(() => process.exit(0))
}
process.on("SIGTERM", stop)
process.on("SIGINT", stop)
