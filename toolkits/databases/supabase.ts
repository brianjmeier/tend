import { folderOf as parentOf, handedOn, isRecord, nameOf as nameIn, sleep, succeeded, thrownWords, type Json, type Output, type World } from "tend"

type Command = Parameters<World["processes"]["run"]>[0]

export const NEEDS = ["db", "auth", "full"] as const

export type Needs = (typeof NEEDS)[number]

export type Connect =
  | { readonly needs: "db"; readonly dbUrl: string }
  | { readonly needs: "auth" | "full"; readonly dbUrl: string; readonly apiUrl: string; readonly anonKey: string; readonly serviceRoleKey: string }

export type Activity = { readonly transactions: number; readonly connections: number }

export type Missing = "program" | "runtime" | "denied" | "room"

export type Up = { readonly kind: "uncertain"; readonly why: string; readonly retained: boolean } | { readonly kind: "up"; readonly connect: Connect; readonly retained: boolean } | { readonly kind: "port-taken"; readonly why: string } | { readonly kind: "failed"; readonly why: string } | { readonly kind: "missing"; readonly missing: Missing }

export type Inspected = { readonly kind: "inspected"; readonly digest: string } | { readonly kind: "refused"; readonly why: string }

export type Seeded = { readonly kind: "seeded" } | { readonly kind: "failed"; readonly why: string }

export type Driver = { readonly world: World; readonly cli: string; readonly signal: AbortSignal | null }

export const PROJECT_LABEL = "com.supabase.cli.project"

export const BLOCKS = 100

const SERVICES = ["gotrue", "realtime", "storage-api", "imgproxy", "kong", "mailpit", "postgrest", "postgres-meta", "studio", "edge-runtime", "logflare", "vector", "supavisor"] as const

const AUTH: readonly string[] = ["kong", "gotrue", "postgrest", "mailpit"]

const KEPT: { readonly [N in Needs]: readonly string[] } = { db: [], auth: AUTH, full: [...AUTH, "realtime"] }

const TO_A_SEED = ["PATH", "HOME", "USER", "TMPDIR"]

const PASSED = [...TO_A_SEED, "DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG", "XDG_CONFIG_HOME"]

const PORT_LINE = /^(\s*[a-z_]*port\s*=\s*)(\d+)(.*)$/

const PROJECT_LINE = /^\s*project_id\s*=/

const MIGRATION_FILE = /^(\d+)_.*\.sql$/

const PORT_TAKEN = ["address already in use", "port is already allocated"]

const RUNTIME_GONE = ["cannot connect to the docker daemon", "error during connect"]

const RUNTIME_DENIED = "permission denied while trying to connect to the docker daemon"

const NO_ROOM = "no space left on device"

const SERVER_TROUBLE: readonly RegExp[] = [/\bPANIC:/, /\bFATAL:/, /\bERROR:/]

const CLIENT_LINE = /\s[^\s@[\]]+@[^\s@[\]]+\s+[A-Z]+:/

const ERROR_LINE = /^(error|fatal)\b/i

const DATABASE_NAME = /^[A-Za-z0-9_]+$/

const SAID_AT_MOST = 800

const DATABASE_SAID_AT_MOST = 600

const MINUTE = 60_000

export const START_LIMIT_MS = 15 * MINUTE

export const STOP_LIMIT_MS = 3 * MINUTE

export const ANSWER_LIMIT_MS = MINUTE

export const SEED_LIMIT_MS = 10 * MINUTE

const LOGS_RETRY_MS = 1_000

const LOGS_GRACE_MS = 2_000

const NOT_COPIED = new Set([".temp", ".branches"])

const decoder = new TextDecoder()

const encoder = new TextEncoder()

export const excludedFor = (needs: Needs): readonly string[] => SERVICES.filter((service) => !KEPT[needs].includes(service))

const OURS = "databases-"

// The CLI sanitizes project_id before it labels the containers and volumes.
const PROJECT_LENGTH = 40

export const projectOf = (tendy: string): string => `${OURS}${tendy}`.replace(/[^a-zA-Z0-9_.-]+/g, "_").slice(0, PROJECT_LENGTH)

export const portBase = (block: number): number => 55_000 + 100 * block

export const rewriteConfig = (config: string, project: string, block: number): string =>
  config
    .split("\n")
    .map((line) => {
      if (PROJECT_LINE.test(line)) return `project_id = "${project}"`
      const port = PORT_LINE.exec(line)
      return port === null ? line : `${port[1]}${portBase(block) + (Number(port[2]) % 100)}${port[3]}`
    })
    .join("\n")

const PORT_KEY = /^[a-z_]*port$/

const PLAINLY = 'write project_id and every port each on a line of its own, like project_id = "shop" at the top and port = 54322 under its section'

const portsIn = (value: unknown, at: string): readonly (readonly [string, unknown])[] => {
  if (typeof value !== "object" || value === null) return []
  return Object.entries(value).flatMap(([key, inner]) => {
    const here = at === "" ? key : `${at}.${key}`
    return PORT_KEY.test(key) ? [[here, inner] as const] : portsIn(inner, here)
  })
}

const tomlOf = (text: string): { readonly [key: string]: unknown } | string => {
  try {
    return Bun.TOML.parse(text) as { readonly [key: string]: unknown }
  } catch (error) {
    return `supabase/config.toml does not read as TOML: ${thrownWords(error)}`
  }
}

export const configProblemOf = (moved: string, project: string, block: number): string | null => {
  const read = tomlOf(moved)
  if (typeof read === "string") return read
  if (read.project_id !== project) return `supabase/config.toml does not name its project on a plain line: ${PLAINLY}`
  const base = portBase(block)
  const stray = portsIn(read, "").find(([, port]) => !(typeof port === "number" && Number.isInteger(port) && port >= base && port < base + 100))
  return stray === undefined ? null : `supabase/config.toml sets ${stray[0]} where the toolkit cannot move it into your own ports: ${PLAINLY}`
}

const movedConfig = (config: string, project: string, block: number): string => {
  const moved = rewriteConfig(config, project, block)
  const problem = configProblemOf(moved, project, block)
  if (problem !== null) throw new Error(problem)
  return moved
}

export const seedPathsOf = (config: string): readonly string[] => {
  const section = /^\[db\.seed\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(config)?.[1] ?? ""
  const listed = /sql_paths\s*=\s*\[([\s\S]*?)\]/.exec(section)
  if (listed === null) return ["./seed.sql"]
  return [...listed[1]!.matchAll(/"([^"]+)"|'([^']+)'/g)].map((match) => match[1] ?? match[2]!)
}

export const contentPathsOf = (config: string): readonly string[] =>
  [...config.matchAll(/^\s*content_path\s*=\s*(?:"([^"]+)"|'([^']+)')/gm)]
    .map((match) => (match[1] ?? match[2]!).replace(/^\.\//, ""))
    .filter((path) => !path.startsWith("/") && !path.split("/").includes("..") && !path.startsWith("supabase/"))

const listOf = (names: readonly string[]): string => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

const byVersion = (left: string, right: string): number => left.length - right.length || left.localeCompare(right)

export const migrationProblemOf = (files: readonly string[]): string | null => {
  const versions = new Map<string, string[]>()
  files.forEach((file) => {
    const version = MIGRATION_FILE.exec(file)?.[1]
    if (version !== undefined) versions.set(version, [...(versions.get(version) ?? []), file])
  })
  const sorted = [...versions.keys()].sort(byVersion)
  const shared = sorted.find((version) => versions.get(version)!.length > 1)
  if (shared === undefined) return null
  return (
    `supabase/migrations has more than one migration with version ${shared}: ${listOf([...versions.get(shared)!].sort())}. ` +
    "Supabase records each version once, so the second one fails with a duplicate key and the database never comes up. " +
    `Give one of them a new, unused version (the newest here is ${sorted.at(-1)}), then ask again.`
  )
}

const linesOf = (text: string): readonly string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")

const clip = (text: string, most: number): string => (text.length <= most ? text : `${text.slice(0, most - 1)}…`)

const clipEnd = (text: string, most: number): string => (text.length <= most ? text : `…${text.slice(-(most - 1))}`)

export const causeOf = (said: string): string => {
  const lines = linesOf(said.replace(/\r\n?/g, "\n"))
  const at = lines.findIndex((line) => ERROR_LINE.test(line))
  if (at !== -1) return clip(lines.slice(Math.max(0, at - 1)).join("\n"), SAID_AT_MOST)
  return clipEnd(lines.join("\n"), SAID_AT_MOST)
}

const isDatabaseTrouble = (line: string): boolean => !CLIENT_LINE.test(line) && SERVER_TROUBLE.some((pattern) => pattern.test(line))

export const databaseLinesOf = (logs: string): string => clip(linesOf(logs).filter(isDatabaseTrouble).slice(-3).join("\n"), DATABASE_SAID_AT_MOST)

export const isPortTaken = (said: string): boolean => PORT_TAKEN.some((words) => said.includes(words))

export const missingOf = (output: Output): Missing | null => {
  if (output.exit.kind === "not-started") return "program"
  const said = saidBy(output).toLowerCase()
  if (said.includes(NO_ROOM)) return "room"
  if (said.includes(RUNTIME_DENIED)) return "denied"
  return RUNTIME_GONE.some((words) => said.includes(words)) ? "runtime" : null
}

const named = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null)

export const connectOf = (status: unknown, needs: Needs): Connect | string => {
  const fields = isRecord(status) ? status : {}
  const listed = Object.keys(fields).sort().join(", ") || "nothing"
  const dbUrl = named(fields.DB_URL)
  if (dbUrl === null) return `supabase status did not name the database URL (it named ${listed})`
  if (needs === "db") return { needs, dbUrl }
  const apiUrl = named(fields.API_URL) ?? named(fields.REST_URL)?.replace(/\/rest\/v1\/?$/, "") ?? null
  const anonKey = named(fields.ANON_KEY) ?? named(fields.PUBLISHABLE_KEY)
  const serviceRoleKey = named(fields.SERVICE_ROLE_KEY) ?? named(fields.SECRET_KEY)
  if (apiUrl === null || anonKey === null || serviceRoleKey === null) return `supabase status did not name the API, its keys and the database URL (it named ${listed})`
  return { needs, dbUrl, apiUrl, anonKey, serviceRoleKey }
}

export const activityOf = (stdout: string): Activity | string => {
  const [transactions, connections] = stdout.trim().split("|").map(Number)
  if (transactions === undefined || connections === undefined || !Number.isSafeInteger(transactions) || !Number.isSafeInteger(connections)) return `pg_stat_database answered "${stdout.trim()}", not its counters`
  return { transactions, connections }
}

export const activityProbeOf = (connect: Connect): { readonly url: string; readonly sql: string } | string => {
  const url = new URL(connect.dbUrl)
  const database = url.pathname.slice(1)
  if (!DATABASE_NAME.test(database)) return `the database name "${database}" is not one whose counters are read`
  url.hostname = "127.0.0.1"
  url.port = "5432"
  url.pathname = "/template1"
  return { url: url.toString(), sql: `select xact_commit + xact_rollback, numbackends from pg_stat_database where datname = '${database}'` }
}

const textOf = (bytes: Uint8Array): string => decoder.decode(bytes)

const saidBy = (output: Output): string => {
  const words = `${textOf(output.stderr)}\n${textOf(output.stdout)}`.trim()
  return output.exit.kind === "not-started" ? `${output.exit.why} ${words}`.trim() : words
}

const envOf = (world: World): readonly (readonly [string, string])[] => handedOn(world.env, PASSED)

const commandOf = (driver: Driver, program: string, args: readonly string[]): Command => ({ program, args, cwd: "/", env: envOf(driver.world), stdin: new Uint8Array() })

const lateWords = (program: string, args: readonly string[], limitMs: number): string => `${[program, ...args.slice(0, 1)].join(" ")} did not finish within ${limitMs / MINUTE} min, so it was stopped`

const ranCommand = async (driver: Driver, command: Command, limitMs: number, late: string): Promise<Output> => {
  const limit = new AbortController()
  const timer = driver.world.clock.setTimeout(() => limit.abort(new Error(late)), limitMs)
  try {
    return await driver.world.processes.run(command, driver.signal === null ? limit.signal : AbortSignal.any([driver.signal, limit.signal]))
  } finally {
    driver.world.clock.clearTimeout(timer)
  }
}

const ran = (driver: Driver, program: string, args: readonly string[], limitMs: number): Promise<Output> => ranCommand(driver, commandOf(driver, program, args), limitMs, lateWords(program, args, limitMs))

const checked = async (driver: Driver, program: string, args: readonly string[]): Promise<string> => {
  const output = await ran(driver, program, args, ANSWER_LIMIT_MS)
  if (!succeeded(output)) throw new Error(`${program} ${args.join(" ")} failed: ${causeOf(saidBy(output))}`)
  return textOf(output.stdout)
}

const docker = (driver: Driver, args: readonly string[]): Promise<string> => checked(driver, "docker", args)

const supabase = (driver: Driver, workdir: string, args: readonly string[], limitMs: number): Promise<Output> => ran(driver, driver.cli, [...args, "--workdir", workdir], limitMs)

const labelled = (project: string): string => `label=${PROJECT_LABEL}=${project}`

const containersOf = async (driver: Driver, project: string): Promise<readonly string[]> => linesOf(await docker(driver, ["ps", "-a", "-q", "--filter", labelled(project)]))

const configOf = (workdir: string): string => `${workdir}/supabase/config.toml`

const exists = async (world: World, path: string): Promise<boolean> => (await world.files.kind(path)).kind !== "missing"

const filesUnder = async (world: World, root: string, at: string): Promise<readonly string[]> => {
  const listed = await world.files.list(at === "" ? root : `${root}/${at}`)
  const found = await Promise.all(
    listed.map(async (path): Promise<readonly string[]> => {
      const relative = at === "" ? nameIn(path) : `${at}/${nameIn(path)}`
      const kind = (await world.files.kind(path)).kind
      if (kind === "folder") return at === "" && NOT_COPIED.has(nameIn(path)) ? [] : filesUnder(world, root, relative)
      return kind === "file" ? [relative] : []
    }),
  )
  return found.flat()
}

const isSeed = (patterns: readonly string[]) => (file: string): boolean => patterns.some((pattern) => new Bun.Glob(pattern.replace(/^\.\//, "")).match(file))

const digestOf = async (world: World, source: string, config: string, files: readonly string[]): Promise<string> => {
  const seeds = isSeed(seedPathsOf(config))
  const hashed = files.filter((file) => file.startsWith("migrations/") || file.startsWith("functions/") || seeds(file)).sort()
  const hash = new Bun.CryptoHasher("sha256")
  hash.update(config.split("\n").filter((line) => !PROJECT_LINE.test(line) && !PORT_LINE.test(line)).join("\n"))
  for (const file of hashed) {
    hash.update(`\0${file}\0`)
    hash.update(await world.files.read(`${source}/${file}`))
  }
  return hash.digest("hex")
}

const INSPECTED = "inspected"

export const LINKED = "is a link or passes through one"

export const throughLink = async (world: World, root: string, relative: string): Promise<boolean> => {
  const parts = relative.split("/").filter((part) => part !== "" && part !== ".")
  const kinds = await Promise.all(parts.map((_, index) => world.files.kind(`${root}/${parts.slice(0, index + 1).join("/")}`)))
  return kinds.some((found) => found.kind === "symlink")
}

export const inspect = async (world: World, worktree: string): Promise<Inspected> => {
  const source = `${worktree}/supabase`
  if (await throughLink(world, worktree, "supabase/config.toml")) return { kind: "refused", why: `supabase/config.toml in your worktree ${worktree} ${LINKED}: a database is built only from plain files and folders of your worktree` }
  if (!(await exists(world, `${source}/config.toml`))) return { kind: "refused", why: `Tend has no database to build for this repository: your worktree ${worktree} holds no supabase/config.toml. Follow the repository's own test instructions, and ask the person with messages.ask before you start, stop or change anything another Tendy on this machine would share, such as a fixed port or a named stack.` }
  const files = await filesUnder(world, source, "")
  const problem = migrationProblemOf(files.filter((file) => file.startsWith("migrations/") && !file.slice("migrations/".length).includes("/")).map((file) => file.slice("migrations/".length)))
  if (problem !== null) return { kind: "refused", why: problem }
  const config = textOf(await world.files.read(`${source}/config.toml`))
  const unmoved = configProblemOf(rewriteConfig(config, INSPECTED, 0), INSPECTED, 0)
  if (unmoved !== null) return { kind: "refused", why: unmoved }
  return { kind: "inspected", digest: await digestOf(world, source, config, files) }
}

const copied = async (world: World, from: string, to: string): Promise<void> => {
  await world.files.createDirAll(parentOf(to))
  await world.files.writeAtomic(to, await world.files.read(from))
}

export const prepare = async (world: World, worktree: string, workdir: string, project: string, block: number): Promise<void> => {
  const source = `${worktree}/supabase`
  const target = `${workdir}/supabase`
  await world.files.remove(target)
  await world.files.createDirAll(target)
  const files = await filesUnder(world, source, "")
  for (const file of files) await copied(world, `${source}/${file}`, `${target}/${file}`)
  const config = textOf(await world.files.read(configOf(workdir)))
  for (const path of contentPathsOf(config)) {
    const plain = !(await throughLink(world, worktree, path)) && (await world.files.kind(`${worktree}/${path}`)).kind === "file"
    if (plain) await copied(world, `${worktree}/${path}`, `${workdir}/${path}`)
  }
  await world.files.writeAtomic(configOf(workdir), encoder.encode(movedConfig(config, project, block)))
}

export const reblock = async (world: World, workdir: string, project: string, block: number): Promise<void> => {
  const config = textOf(await world.files.read(configOf(workdir)))
  await world.files.writeAtomic(configOf(workdir), encoder.encode(movedConfig(config, project, block)))
}

const drained = async (stream: ReadableStream<Uint8Array>): Promise<string> => {
  const chunks: string[] = []
  for await (const chunk of stream) chunks.push(decoder.decode(chunk, { stream: true }))
  return chunks.join("")
}

const followLogs = async (driver: Driver, project: string, watching: AbortSignal): Promise<string> => {
  while (!watching.aborted) {
    const started = await driver.world.processes.pipe(commandOf(driver, "docker", ["logs", "--follow", "--tail", "400", `supabase_db_${project}`]))
    if (started.kind !== "started") return ""
    const piped = started.piped
    const stop = (): void => {
      void piped.group.kill()
    }
    watching.addEventListener("abort", stop, { once: true })
    const [exit, out] = await Promise.all([piped.group.wait(), drained(piped.output)])
    watching.removeEventListener("abort", stop)
    const said = `${out}\n${textOf(piped.errors())}`
    if ((exit.kind === "code" && exit.code === 0) || watching.aborted) return said
    await sleep(driver.world.clock, LOGS_RETRY_MS, watching).catch(() => undefined)
  }
  return ""
}

const graced = async (driver: Driver, logs: Promise<string>): Promise<string> => {
  const grace = new AbortController()
  const late = sleep(driver.world.clock, LOGS_GRACE_MS, grace.signal).then(
    () => "",
    () => "",
  )
  const said = await Promise.race([logs, late])
  grace.abort()
  return said
}

type Status = { readonly kind: "down"; readonly why: string } | { readonly kind: "short"; readonly why: string } | { readonly kind: "up"; readonly connect: Connect }

const status = async (driver: Driver, workdir: string, needs: Needs): Promise<Status> => {
  const output = await supabase(driver, workdir, ["status", "-o", "json"], ANSWER_LIMIT_MS)
  if (!succeeded(output)) return { kind: "down", why: `supabase status failed: ${causeOf(saidBy(output))}` }
  const parsed = ((): Json | string => {
    try {
      return JSON.parse(textOf(output.stdout)) as Json
    } catch {
      return `supabase status did not answer JSON: ${clip(textOf(output.stdout).trim(), SAID_AT_MOST)}`
    }
  })()
  const connect = typeof parsed === "string" ? parsed : connectOf(parsed, needs)
  return typeof connect === "string" ? { kind: "short", why: connect } : { kind: "up", connect }
}

const start = async (driver: Driver, workdir: string, project: string, needs: Needs): Promise<Up | null> => {
  const watching = new AbortController()
  const logs = followLogs(driver, project, watching.signal)
  const excluded = excludedFor(needs)
  try {
    const output = await supabase(driver, workdir, ["start", ...(excluded.length === 0 ? [] : ["-x", excluded.join(",")])], START_LIMIT_MS)
    if (succeeded(output)) return null
    const missing = missingOf(output)
    if (missing !== null) return { kind: "missing", missing }
    const said = saidBy(output)
    const database = databaseLinesOf(await graced(driver, logs))
    if (isPortTaken(said)) return { kind: "port-taken", why: causeOf(said) }
    return { kind: "failed", why: database === "" ? causeOf(said) : `the database said: ${database}` }
  } finally {
    watching.abort()
    await logs
  }
}

export type Serving = { readonly kind: "serving" } | { readonly kind: "missing" | "unknown"; readonly why: string }

const serves = (rows: readonly string[], container: string, address: string, target: number): boolean => {
  const url = URL.parse(address)
  if (url === null || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) || !url.port) return false
  const bindings = rows.find((row) => row.startsWith(`${container}|`))?.split("|")[1]
  if (!bindings) return false
  const hosts = url.hostname === "[::1]" ? ["::", "[::]", "[::1]"] : ["0.0.0.0", "127.0.0.1"]
  return bindings.split(/,\s*/).some((binding) => hosts.some((host) => binding === `${host}:${url.port}->${target}/tcp`))
}

const missingProject = async (driver: Driver, project: string, connect: Connect): Promise<Serving> => {
  const published = linesOf(await docker(driver, ["ps", "--format", "{{.Names}}|{{.Ports}}"]))
  const port = new URL(connect.dbUrl).port
  if (published.some((line) => line.startsWith(`supabase_db_${project}|`))) return { kind: "unknown", why: "the database is running but its project label could not be verified" }
  if (published.some((line) => line.includes(`:${port}->`))) return { kind: "unknown", why: "another stack is using the database port. Do not use the saved address." }
  return { kind: "missing", why: "your database is no longer running" }
}

export const serving = async (driver: Driver, project: string, connect: Connect): Promise<Serving> => {
  try {
    const rows = linesOf(await docker(driver, ["ps", "--filter", labelled(project), "--format", "{{.Names}}|{{.Ports}}"]))
    if (rows.length === 0) return await missingProject(driver, project, connect)
    if (!serves(rows, `supabase_db_${project}`, connect.dbUrl, 5432)) return { kind: "unknown", why: "could not verify the database port for this lease. Do not use the saved address." }
    if (connect.needs !== "db" && !serves(rows, `supabase_kong_${project}`, connect.apiUrl, 8000)) return { kind: "unknown", why: "could not verify the API port for this lease. Do not use the saved address." }
    return { kind: "serving" }
  } catch (error) {
    return { kind: "unknown", why: thrownWords(error) }
  }
}

export type Prior = { readonly kind: "fresh" } | { readonly kind: "resume"; forget(): Promise<void> }

const hasVolume = async (driver: Driver, project: string): Promise<boolean> =>
  linesOf(await docker(driver, ["volume", "ls", "--filter", labelled(project), "--format", "{{.Name}}"])).includes(`supabase_db_${project}`)

export const bringUp = async (driver: Driver, workdir: string, project: string, needs: Needs, prior: Prior): Promise<Up> => {
  try {
    const before = await status(driver, workdir, needs)
    let retained = prior.kind === "resume"
    if (prior.kind === "resume" && before.kind !== "up") {
      try {
        retained = before.kind === "down" && await hasVolume(driver, project)
        if (!retained) await prior.forget()
      } catch (error) {
        return { kind: "uncertain", why: thrownWords(error), retained: true }
      }
    }
    if (!retained && (before.kind !== "down" || await hasResources(driver, project))) await takeDown(driver, project)
    const started = retained && before.kind === "up" ? null : await start(driver, workdir, project, needs)
    if (started !== null) return started
    const ids = await containersOf(driver, project)
    if (ids.length > 0) await docker(driver, ["update", "--restart=no", ...ids])
    const after = await status(driver, workdir, needs)
    if (after.kind !== "up") return { kind: "failed", why: `the database started, but ${after.why}` }
    const live = await serving(driver, project, after.connect)
    if (live.kind !== "serving") return { kind: "uncertain", why: live.why, retained }
    return { ...after, retained }
  } catch (error) {
    return { kind: "failed", why: thrownWords(error) }
  }
}

export const stopKeeping = async (driver: Driver, workdir: string): Promise<void> => {
  const output = await supabase(driver, workdir, ["stop"], STOP_LIMIT_MS)
  if (!succeeded(output)) throw new Error(`supabase stop failed: ${causeOf(saidBy(output))}`)
}

const hasResources = async (driver: Driver, project: string): Promise<boolean> => {
  const filter = labelled(project)
  if ((await docker(driver, ["container", "ls", "-aq", "--filter", filter])).trim() !== "") return true
  return (await docker(driver, ["volume", "ls", "--filter", filter, "-q"])).trim() !== ""
}

export const takeDown = async (driver: Driver, project: string): Promise<void> => {
  const containers = await containersOf(driver, project)
  if (containers.length > 0) await docker(driver, ["rm", "-f", ...containers])
  const volumes = linesOf(await docker(driver, ["volume", "ls", "-q", "--filter", labelled(project)]))
  if (volumes.length > 0) await docker(driver, ["volume", "rm", ...volumes])
  const networks = linesOf(await docker(driver, ["network", "ls", "-q", "--filter", labelled(project)]))
  if (networks.length > 0) await docker(driver, ["network", "rm", ...networks])
  if (await hasResources(driver, project)) throw new Error("the database still has containers or volumes after removal")
}

const HOST_PORT = /:(\d+)->/g

export const blocksHeldIn = (ports: string): readonly number[] => {
  const blocks = [...ports.matchAll(HOST_PORT)].map((match) => Math.floor((Number(match[1]) - portBase(0)) / 100))
  return [...new Set(blocks.filter((block) => block >= 0 && block < BLOCKS))]
}

export const heldBlocks = async (driver: Driver): Promise<readonly number[]> => blocksHeldIn(await docker(driver, ["ps", "--format", "{{.Ports}}"]))

export const ourStacks = async (driver: Driver): Promise<readonly string[]> => {
  const projects = linesOf(await docker(driver, ["ps", "-a", "--filter", `label=${PROJECT_LABEL}`, "--format", `{{.Label "${PROJECT_LABEL}"}}`]))
  return [...new Set(projects.filter((project) => project.startsWith(OURS) && project.length > OURS.length))]
}

export const remove = async (driver: Driver, workdir: string, project: string): Promise<void> => {
  await takeDown(driver, project)
  await driver.world.files.remove(workdir)
}

export const activity = async (driver: Driver, project: string, connect: Connect): Promise<Activity | string> => {
  const probe = activityProbeOf(connect)
  if (typeof probe === "string") return probe
  try {
    const output = await ran(driver, "docker", ["exec", `supabase_db_${project}`, "psql", probe.url, "-tA", "-c", probe.sql], ANSWER_LIMIT_MS)
    return succeeded(output) ? activityOf(textOf(output.stdout)) : `the counters could not be read: ${causeOf(saidBy(output))}`
  } catch (error) {
    return `the counters could not be read: ${thrownWords(error)}`
  }
}

const exitOf = (output: Output): string => {
  if (output.exit.kind === "code") return `exit ${output.exit.code}`
  if (output.exit.kind === "signal") return `signal ${output.exit.signal}`
  return "it did not start"
}

export const seed = async (driver: Driver, worktree: string, words: readonly string[], env: readonly (readonly [string, string])[]): Promise<Seeded> => {
  const said = `the seed (${words.join(" ")})`
  const command: Command = { program: words[0]!, args: words.slice(1), cwd: worktree, env: [...handedOn(driver.world.env, TO_A_SEED), ...env], stdin: new Uint8Array() }
  try {
    const output = await ranCommand(driver, command, SEED_LIMIT_MS, `${said} did not finish within ${SEED_LIMIT_MS / MINUTE} min, so it was stopped`)
    if (succeeded(output)) return { kind: "seeded" }
    const lines = clipEnd(linesOf(saidBy(output)).join("\n"), SAID_AT_MOST)
    return { kind: "failed", why: lines === "" ? `${said} failed with ${exitOf(output)}` : `${said} failed with ${exitOf(output)}: ${lines}` }
  } catch (error) {
    return { kind: "failed", why: thrownWords(error) }
  }
}
