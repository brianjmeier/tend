# Resource leases

Tend connects to [Leasehold](https://leasehold.brianmeier.dev) as an MCP
client. Its daemon starts one Node.js worker on demand for both the browser
and Supabase pools. **Install Node.js 22.18 or newer on Tend’s PATH** to use
these pools. Tend ships the worker with the application, so native Tendies
need no extra MCP configuration.

```text
Tendy or attached client → toolkit permissions ─┐
Independent MCP client   → scoped session ─────┤
                                              ↓
                                          Tend daemon
                                           ↙       ↘
                              Native drivers        One Leasehold worker
                              Chrome, Supabase      MCP over private stdio
                                                    SQLite pool records
```

## Where a lease lives

The [MCP client](../apps/daemon/src/leasehold/worker.ts) launches the pinned
worker with `mcp --supervised`. The worker makes admission decisions, keeps
the queue and reserves port blocks before a build. Its private driver tools
allow Tend to report the result of a build, health check or removal against a
specific revision. Only the worker writes the lease records. An outdated
write retries the record update without replaying a seed or migration.

Tend checks permissions, resolves worktrees and settings, drives the
browser and Supabase CLI, and handles notifications, periodic health checks
and cleanup. The [store adapter](../packages/tend/src/leases/store.ts)
retains the local store interface for custom toolkit pools. The built-in
drivers use the worker and fail if it is unavailable.

The worker keeps `leasehold/pools.sqlite` in Tend’s private data directory.
The first time a pool opens, it imports any existing toolkit lease records.
Treat this file as private because the records include connection details.
The original records are a migration source and are no longer updated.
Before rolling back to a build with the previous store, release active leases
and check for stale entries. Back up anything you intend to keep first.

The worker exits on stdin EOF. A later request after an unexpected worker
exit starts a replacement that reopens the database. Guest tickets live
only in Tend’s memory and expire on daemon restart. Reconnect the MCP
client to open a new ticket.

| If you change                                | Start here                                                                                                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Socket messages or session timing            | The [bridge contract](https://github.com/brianjmeier/leasehold/blob/8dafc0097393fc482de97629bd26f7179266afda/src/contracts/tend.ts) and the [request handler](../apps/daemon/src/leasehold/index.ts) |
| Which pools are accessible                   | The daemon's [pool registry](../apps/daemon/src/leasehold/pools.ts) and the tool grants for the role                                                                                                 |
| Heartbeats, disconnects and restart recovery | [Session tasks](../apps/daemon/src/leasehold/sessions.ts) and the [guest adapter](../packages/tend/src/leases/guests.ts)                                                                             |
| Persistence or locking                       | The common [store](../packages/tend/src/leases/store.ts) and [orphan sweep](../packages/tend/src/leases/orphans.ts)                                                                                  |
| Generic resource lifecycle                   | The [pool factory](../packages/tend/src/leases/pool/index.ts), which composes commands, builds, idle checks, contention and board rows                                                               |
| Supabase lifecycle                           | The [database toolkit](../toolkits/databases/index.ts) and its [pool modules](../toolkits/databases/pool/), including startup, login admission and checkout writes                                   |

Requests for one guest and pool run in order. Chrome and Supabase progress
independently. A build takes the owner lock before claiming its slot. Cleanup
waits for pending calls and checks durable ownership under the same lock before
removing an orphan. Keep the existing database codecs when changing drivers so
saved logins and the historical sweep records still load.

## Connect another MCP client

With Tend running, configure the client to run `leasehold mcp --tend`. Use
the [client configurations](https://github.com/brianjmeier/leasehold/tree/8dafc0097393fc482de97629bd26f7179266afda/adapters/tend)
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

The same running limits, queue and port reservations apply to all clients.
Clients use MCP at `/v1/mcp` on [the daemon’s Unix socket](../apps/daemon/src/leasehold/index.ts).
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
reuse, queue handoff, private login isolation, checkout environment cleanup,
a single seed run, SQL, Auth, REST and worker exit with Tend. Supabase may download images.

## Updating the dependency

Pin the full Leasehold commit in `package.json` and refresh `bun.lock` with
`bun install`. Keep the runtime file list in
[the app packer](../apps/pack/src/index.ts) in sync with any new imports.
The toolkit SDK excludes the worker.
Check both the toolkit behavior and the copy installed outside the checkout.

```sh
bun run check-types
bun test ./packages/tend ./toolkits/browsers ./toolkits/databases ./apps/pack
bun test ./apps/daemon/src/leasehold ./apps/daemon/src/serve/leasehold.test.ts
bun test ./tests/tracer/your-folder-sdk.test.ts
```
