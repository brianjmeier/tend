import { startRelayProgram } from "./relay-program"

const relay = startRelayProgram(process.env)
console.error(`[tend relay] listening on ${relay.url}`)

const stop = () => {
  void relay.stop().finally(() => process.exit(0))
}
process.on("SIGTERM", stop)
process.on("SIGINT", stop)
