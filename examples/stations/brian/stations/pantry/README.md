# Pantry

Keeps the databases Workers eat from (`backlog/pantry/design.md`). A Worker
calls Workers' `database` tool; Workers opens a `lease` request here; Pantry
reuses the shared Supabase instance of the same schema or starts one from
its own workdir, asks Workers back with a `configure` request (the clone's
holder writes the clone's `.env` through the repository's adapter), and
answers the lease with the connect info.

- **Instances** run from `~/.local/state/tend/pantry/instances/<id>/supabase`,
  a copy of the asking clone's `supabase/` with `project_id = "pantry-<id>"`
  and the port block `55000 + 100·n`. Started with
  `supabase start --workdir … -x <every service its need does not keep>`
  (`inbucket` in place of `mailpit` for a CLI before 2.17.0, read from `supabase --version`),
  then `docker update --restart=no`: nothing Pantry starts comes back by itself.
- **Needs** — every lease says what it needs, with no default, and the
  database runs only that (`NEED_OF` in `kinds/supabase.ts`):

  | needs | runs | memory asked to start |
  | --- | --- | --- |
  | `db` | Postgres | 512 MiB |
  | `auth` | db, kong, gotrue, PostgREST, Mailpit | 768 MiB |
  | `full` | auth and realtime | 1.25 GiB |

  Storage, imgproxy, edge functions, Studio, postgres-meta, logflare, vector
  and supavisor never run. A shared lease lands on a shared database of its
  schema whose need covers it (`db < auth < full`), never a weaker one. A `db`
  lease answers with the database URL alone, and Workers puts the clone's
  API keys back to what they were.
- **Storage** — a lease that names a storage companion (Workers sends the
  repository's, unless the Worker asked `storage: "none"`) gets a fake GCS of
  its own with auth or full, and Workers writes its URL into the lease's env
  file (in the monorepo, `STORAGE_EMULATOR_HOST` in `.env`, which Bun loads
  into every process in the checkout). The ready answer says where GCS goes. A
  lease asked without storage never lands on a shared database that runs one;
  asking an isolated lease again with or without storage restarts it, data
  kept, with its fake GCS brought up or taken down.
  Files `config.toml` names by `content_path` (email templates, resolved by
  the CLI against the clone root, outside `supabase/`) are copied to the same
  place beside the instance's `supabase/`; paths outside the clone are never copied.
- **Sharing** is by golden key, so by digest: `config.toml` less `project_id` and ports, the
  migrations, the seed files `[db.seed]` names, and the functions.
- **Leases** are `shared` (one instance per digest) or `isolated` (its own
  instance, dropped with the lease). One lease per holder and mode, except
  while a holder moves to another schema or need: the database it holds stays
  its own until the new one is up. If the new one fails, the holder keeps the
  old one and the refusal says so.
- **Preflight** — before placing a lease Pantry reads the source's
  `supabase/migrations`; two migrations sharing a version are refused at once,
  naming the files and the fix, and no database is started.
- **Whose trouble** — a refusal from preflight, preparing or starting ends with "Your source is broken: …"
  (fix the source, asking again unchanged fails the same way) or "This is
  Pantry's trouble, not your source's: …" (ask again, report it if it
  repeats). A failed start leads with the database container's own error,
  followed through `docker logs` while the CLI starts it, before the CLI
  removes the container — but only the server's own trouble: PANIC and
  FATAL lines, and ERROR lines the server logged itself (startup, recovery,
  out of space). A line carrying a client's `user@db` is that client's query
  error, never Pantry's; with none of the server's own, the CLI's words are
  the failure. A row shows its error only while its database is `failed`.
- **One checkout, many Workers** — a checkout's `.env` serves every Worker
  standing in it: a second `shared` ask lands on that one database with its own
  lease, and the file goes back only when the last of them has gone. A Worker
  whose database cannot be shared (it asked `isolated`, or the file points at
  somebody's private instance) is stood in a clone of its own first, carrying
  the work it had not committed. A checkout Workers cannot name is the ask that
  is still refused (no roster record, no managed-clone metadata).
- **Running cap** — Pantry runs at most `maxRunning` databases at once (8
  unless set). A start past it waits without asking for memory, and its
  progress names its place in line and every lease holding a running database:
  "waiting for another database to stop, 2nd in line; running for <name>
  (session <id>, working since <time>), …". The asking Worker can then ask that
  session or its supervisor, who may give it back with
  `releaseDatabase { holder }` (the person may too). Under the cap each start waits for its
  machine's memory (`tend.memory.ask`, the bytes its need takes, no time
  limit). While a start waits for either, Pantry stops its longest-idle shared
  database and keeps its data. A start that fails anyway is refused with
  docker's message and Pantry's state: how many databases run, how many are
  leased and to whom, and the free disk and memory.
- **Golden volumes** — every database starts from a copy of its schema's
  golden volume, never by replaying the migrations. A golden is keyed by the
  digest and the Supabase CLI version (the CLI picks the postgres image from
  the config the digest covers, and the image is recorded on the golden when it
  is built), so a CLI upgrade prepares each schema again on its next ask. It is
  recorded as `building` in `pool.json` before its folder
  (`pantry/golden/<key12>`) exists, then built once: `supabase start` with
  every service left out, `docker inspect` for the image, `supabase stop`
  keeping the volume `supabase_db_pantry-g-<key12>`. Every ask on that schema
  waits on that one build ("preparing its schema"); the build's database logs
  are followed and its failure is told as the source's or Pantry's trouble. A
  build the source broke refuses every ask on it, and an unchanged re-ask is
  refused the same way without building; one that was Pantry's trouble is
  refused once, put away, and built again on the next ask. A new database's
  volume is a labelled `cp -a` of the golden made with the golden's image,
  and the CLI starts it "from backup". A golden no database names goes after a
  day unused; one left `building` when Pantry stopped is put away through its
  record.
- **Disk floor** — before it builds a golden or copies one into a new
  database, Pantry reads the free space under Docker's root (`docker info`,
  then POSIX `df -P -k`, which Linux and macOS print alike). Where Docker keeps
  its data inside a VM this machine's `df` cannot see, the page says so and no
  floor holds. If the start would leave less than 15 GB free, it removes what
  it owns, one thing at a time until there is room: the data of stopped shared
  databases (oldest first), then running shared databases nobody leases
  (longest idle first), then goldens no database names (least recently
  used first, never the one being copied). If that is not enough the ask waits
  ("waiting for disk") and is refused after 10 minutes as Pantry's trouble.
  Each pending ask's wait (its schema, disk, memory or its start) reaches the
  Worker's card: Pantry writes it on the ask itself with `requests.progress`
  when the wait changes, and Workers wears that note.
  It never removes anything it did not make. The page shows the memory asked,
  each kind's disk (`docker system df -v`) and the free disk.
- **Generations** — a shared instance whose holders all left is stopped, its
  volume replaced with a fresh copy of its golden, and started again before
  the next holder is let in.
- **Putting away** — an idle shared instance stops after 30 minutes and its
  data goes after a day; an isolated one goes with its lease, its containers,
  volumes and network taken down by its project's label after the CLI's
  `stop --no-backup`. A lease nobody renews for 30 minutes goes (Workers renews
  its standing holders every 10).
- **Failed databases** — a database that failed and that no lease names is
  taken down 30 minutes after it failed: its containers, volume and network by
  its project's label, then its workdir; its port block is free again, and one
  event names its port, when it failed and the first line of why. One a lease
  still names waits for that lease to be released or asked again.
- **Holders that exited** — Workers' renew names its holders in two lists:
  `holders` (working) and `paused` (resting past Workers' 30-minute grace: its
  session exited; its case is done or closed and it is not running; or it is
  off Workers' board and Tend does not answer that it is running), with
  `pausedSince` naming when each began to rest. A
  database whose holders are all paused is stopped with its data kept; a shared
  one keeps running while any holder works. A paused holder that is named
  working again, or asks for its database again, has it started before the
  answer. A lease whose holders have all been paused for more than a day is
  released and its database dropped with its data, in one event; the page's
  Keep press on a paused row stops that clock until its holder works again.
  The renew also carries `names`, each holder Workers can see by its session's
  name, and the page shows that name; a holder known only by its raw id reads
  "off the board · <id>", and a paused row's age counts from when its holder
  began to rest. A lease whose holder the renew names in neither list (Workers no
  longer stands it) is released only once its holder has gone unnamed for 10
  minutes, counted from the first renew that missed it; a renew that names or
  pauses it again clears that clock. A lease granted after the renew was asked
  is not counted missing.
- **Holders that sit idle** — Workers' renew also names, in `idle`, each
  working holder at rest with no background tasks (when Tend reports them) and
  no monitors. Every minute Pantry reads each leased running database's own
  counters from `pg_stat_database` (transactions committed or rolled back, and
  open connections), probing from `template1` so the probe counts neither; a
  lease's `lastUsedAt` is its grant and every time those counters move. A lease
  whose holder has been idle, and whose database unused, both for
  `reclaimIdleMinutes` (default 120) is released without telling its holder.
  A database left with no lease stops with its data kept a day; the same
  holder asking again for the same lease name within that day gets that
  database back, started with its data, and Workers rewrites its env file.
  The page names whom a database was taken back from and why, and a held
  lease unused for over 30 minutes reads "unused for 1h20".
- **Telling a holder** — a release its holder did not ask for (unnamed, nobody
  renewed it, its database failed, its clone could not be configured, its
  request was answered elsewhere, paused past a day) opens a `database-lost`
  request to Workers naming the lease, its port and why. Workers mails the
  holder, if its session still exists, that its data is gone and to call
  `actions.workers.database` for a new one, and answers the request; Pantry
  then lets it go. A release by its holder or from this page tells nobody. The page shows each holder as working or paused and each
  database's disk and address (`host:port`, never the URL); a long holder name
  is cut short, never the status, size or address beside it.
  A removal is saved as `removing` before its folder is deleted, so a pass
  interrupted midway is finished by the next one. A database is saved as
  `preparing` before its folder is copied, so no folder exists without a
  record; one still preparing when Pantry stopped, or whose copy failed, is
  removed through that record. Folders under `instances/` no record names,
  left before Pantry recorded first (238 on dev-brian), are stopped with
  `--no-backup` and removed, ten a pass, but only ones changed after
  `pool.json` began: a new record (one moved aside, say) sweeps nothing it
  finds, so a lost record never costs the data it named. The CLI
  stops a folder only when its config names Pantry's project for it; any
  other folder, or one already gone, is taken down by Pantry's project label
  (containers and network, and its volumes unless its data is kept), so a
  half-copied folder that still names its source's project never stops the
  source's own database. Volumes of Pantry's own project shapes
  (`pantry-<id>`, `pantry-g-<key>`) that no record and no folder names are
  taken down by label under the same rule: only ones made after `pool.json`
  began, ten a pass. A copy into a database's volume starts from an empty
  volume and removes it again if the copy fails. A failure to put a database away is told once and drawn
  on its row, not on every pass.
- **A record from before goldens** (a `pool.json` with no `goldens`) is read
  once and written back on the first pass: every database and lease in it
  reads as `full`, and no database in it is handed to a new ask (it names no
  golden). One a lease holds keeps running until the lease ends; idle and
  stopped ones give up their data (it is reset before reuse anyway); failed
  ones are taken down by label.
- **Strays** — Supabase stacks Pantry did not start are listed with a Stop
  press (the person's; their data stays). Nothing is stopped automatically.

Requests opened: `configure` and `database-lost`, to Workers.
Requests read: `lease`, `release`, `renew`, from the Workers station only;
anything else is refused. Pantry must run on the same daemon as Workers — a
request reaches only stations on its own daemon.

## Settings

- `machine` — where Pantry runs: the machine Workers runs on.
- `cli` — the Supabase CLI Pantry runs (default `supabase` on the daemon's PATH).
- `setupRoot` — the setup Tend carries to Pantry's machine, into the slot
  `setup` (see the setup README's "The carried setup"); absolute when the
  stations directory is a link.
- `carryRequestsTo` — the station asked when a carried file changed on the
  machine (Workers).
- `maxRunning` — the most databases Pantry runs at once (default `8`), a whole
  number of at least 1.

Turn on Workers' `pantry` switch once Pantry is installed: it adds the
`database`/`releaseDatabase` tools, the `worker-databases` skill and the
`supabase` PATH shim, and makes `done` refuse a diff that carries a local
`project_id`/port or a Pantry-written key.
