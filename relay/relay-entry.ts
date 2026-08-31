/**
 * The relay as a program: `bun run relay-entry.ts`. Reads its door from the
 * environment — PORT (Fly sets it), TEND_RELAY_PUBLIC_URL (how phones reach
 * it; derived from requests when absent), TEND_RELAY_DOMAIN (subdomain mode,
 * only with a wildcard certificate in front), ALLOWED_HOMES (comma-separated
 * home ids; empty accepts any home).
 */
import { startRelay } from "./relay"

const port = Number(process.env.PORT ?? "7430")
const allowedHomes = (process.env.ALLOWED_HOMES ?? "")
  .split(",")
  .map((hostId) => hostId.trim())
  .filter((hostId) => hostId.length > 0)
const relay = startRelay({
  hostname: process.env.TEND_RELAY_BIND ?? "0.0.0.0",
  port: Number.isInteger(port) ? port : 7430,
  allowedHomes,
  ...(process.env.TEND_RELAY_PUBLIC_URL === undefined ? {} : { publicUrl: process.env.TEND_RELAY_PUBLIC_URL }),
  ...(process.env.TEND_RELAY_DOMAIN === undefined ? {} : { domain: process.env.TEND_RELAY_DOMAIN }),
})
console.error(`[tend relay] listening on ${relay.url}`)

const stop = () => {
  void relay.stop().finally(() => process.exit(0))
}
process.on("SIGTERM", stop)
process.on("SIGINT", stop)
