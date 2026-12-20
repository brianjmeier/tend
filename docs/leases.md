# Resource leases

Tend embeds [Leasehold](https://github.com/brianjmeier/leasehold) in the toolkit SDK.
A normal Tend installation needs no extra service, Node installation, or MCP
configuration. Browser and database leases continue to live in the Tend store.

The [SDK adapter](../packages/tend/src/leases/embedded.ts) exposes the pure
modules through `import { leasehold } from "tend"`. Leasehold makes queue,
capacity, port allocation, contention, idle, removal retry, and orphan sweep
decisions. Tend persists the results, checks who may use or release a lease,
and delivers questions and mail.

- [Browsers](../toolkits/browsers/chrome.ts) uses Leasehold's Chrome paths,
  defaults and launch arguments. Tend starts the process through its host
  interface and keeps its own ownership marker and memory controls.
- [Databases](../toolkits/databases/lease.ts) retains the stored `needs` field
  and converts it to the common spec when decoding. Supabase admission,
  migrations, login checks, seed data and checkout files stay with the driver.
  A failed login that can resume still occupies a running slot.

Standalone MCP clients can share a Leasehold daemon. Its leases and running
limits are separate from Tend's. Avoid configuring an additional MCP server
for the same resources inside a Tend-managed session.

## Updating the dependency

Pin the full Leasehold commit in `package.json` and refresh `bun.lock` with
`bun install`. Keep the embedded module list in
[the SDK packer](../apps/pack/src/index.ts) in sync with any new imports.
Check both the toolkit behavior and the copy installed outside the checkout.

```sh
bun run check-types
bun test ./packages/tend ./toolkits/browsers ./toolkits/databases ./apps/pack
bun test ./tests/tracer/your-folder-sdk.test.ts
```
