# Resource leases

Tend embeds [Leasehold](https://leasehold.brianmeier.dev) in the toolkit SDK.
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

## Where a lease lives

Both paths use the toolkit's durable lease map. The daemon keeps guest tickets
and pending calls in memory. Reconnecting after a daemon restart creates a new
ticket and the old guest's resources go through normal removal.

```text
Tendy or attached client → toolkit permissions → toolkit commands ─┐
Independent client → session ticket → guest adapter ───────────────┤
                                                                  ↓
                                                      one toolkit store
                                                                  ↓
                                                   browser or Supabase driver
```

| If you change                                | Start here                                                                                                                                                                                              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Socket messages or session timing            | The shared [v1 protocol](https://github.com/brianjmeier/leasehold/blob/a64a59a7bc5a8d7fa30ac2c513fd5b7e60c3558f/src/contracts/tend.ts) and the [request handler](../apps/daemon/src/leasehold/index.ts) |
| Which pools are accessible                   | The daemon's [pool registry](../apps/daemon/src/leasehold/pools.ts) and the tool grants for the role                                                                                                    |
| Heartbeats, disconnects and restart recovery | [Session tasks](../apps/daemon/src/leasehold/sessions.ts) and the [guest adapter](../packages/tend/src/leases/guests.ts)                                                                                |
| Persistence or locking                       | The common [store](../packages/tend/src/leases/store.ts) and [orphan sweep](../packages/tend/src/leases/orphans.ts)                                                                                     |
| Generic resource lifecycle                   | The [pool factory](../packages/tend/src/leases/pool/index.ts), which composes commands, builds, idle checks, contention and board rows                                                                  |
| Supabase lifecycle                           | The [database toolkit](../toolkits/databases/index.ts) and its [pool modules](../toolkits/databases/pool/), including startup, login admission and checkout writes                                      |

Requests for one guest and pool run in order. Chrome and Supabase progress
independently. A build takes the owner lock before claiming its slot. Cleanup
waits for pending calls and checks durable ownership under the same lock before
removing an orphan. Keep the existing database codecs when changing drivers so
saved logins and the historical sweep records still load.

## Connect another MCP client

With Tend running, configure the client to run `leasehold mcp --tend`. Use
the [client configurations](https://github.com/brianjmeier/leasehold/tree/a64a59a7bc5a8d7fa30ac2c513fd5b7e60c3558f/adapters/tend)
or point your client at `node_modules/.bin/leasehold` in this checkout.
The bridge requires Node 22.18 or later. It exits if it cannot reach Tend.

For local builds set `LEASEHOLD_TEND_SOCKET` to the absolute path of
`daemon.sock` under Tend's data directory. Run the bridge from the project
root or set `LEASEHOLD_WORKSPACE` to the directory containing
`supabase/config.toml`. A new Supabase stack needs Docker and the Supabase
CLI on the machine running Tend.

| MCP request                                           | Tend pool | Connection details             |
| ----------------------------------------------------- | --------- | ------------------------------ |
| `lease` with `{"pool":"chrome","variant":"headless"}` | Browsers  | CDP URL and WebSocket endpoint |
| `lease` with `{"pool":"supabase","variant":"db"}`     | Databases | Dedicated PostgreSQL URL       |
| `lease` with `{"pool":"supabase","variant":"auth"}`   | Databases | PostgreSQL, Auth and REST      |
| `lease` with `{"pool":"supabase","variant":"full"}`   | Databases | The auth stack plus Realtime   |

### Ownership and cleanup

Tend owns the queue, running limits, port reservations and resource records.
Clients communicate over [the daemon's Unix socket](../apps/daemon/src/leasehold/index.ts).
No Leasehold daemon runs in this mode.

- An independent client uses the private `credentials/leasehold` file to open a
  session. Its ticket is scoped to its own resources. The session uses Home's
  pool settings and its own workspace. It does not run a garden's checkout
  command or edit a Tendy's env file. Closing the connection requests cleanup.
  If the bridge crashes, its session expires after 45 seconds without a heartbeat.
  After a daemon restart, reconnect the client. Tend reclaims abandoned guest leases.
- A client launched with its Tendy's credential uses the existing toolkit calls,
  permissions, automation setting and worktree. It can reuse that Tendy's browser
  and database. Closing the client leaves the Tendy's leases in place. A release
  affects the owner too. Never put a Tendy credential in project configuration.

**Releasing a database removes its data.** Keep the generated credentials
private. Independent holders use different profiles and logins even if they
work in the same directory.

### Run the real integration check

Run `bun tooling/verify-leasehold.ts` from the checkout with Chrome or Chromium,
Docker, Supabase, Git, Node and `psql` available. It creates an isolated Tend home
and a disposable local project, caps both pools at one, and verifies connection
reuse, queue handoff, SQL, Auth, REST and cleanup. Supabase may download images.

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
