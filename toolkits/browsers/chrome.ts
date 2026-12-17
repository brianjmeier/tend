import {
  command,
  isRecord,
  mintGroupId,
  MINUTE,
  sleep,
  spawnFaultWords,
  struct,
  succeeded,
  text,
  whole,
  words,
  type Command,
  type DriverContext,
  type ResourceDriver,
} from "tend"

export const BROWSER_NEEDS = ["headless", "headed"] as const
export type BrowserNeeds = (typeof BROWSER_NEEDS)[number]

export type BrowserSpec = { readonly needs: BrowserNeeds }

export type BrowserConnect = {
  readonly needs: BrowserNeeds
  readonly port: number
  readonly cdpUrl: string
  readonly wsEndpoint: string
  readonly profileDir: string
}

export type BrowserBuilt = {
  readonly pgid: number
  readonly boot: number
  readonly port: number
  readonly profileDir: string
  readonly leaseId: string
}

export const BROWSER_CLI = "browsers.cli"
export const BROWSER_MEMORY = "browsers.maxMemoryMb"
export const BROWSER_BLOCKS = 32
const BASE_PORT = 19_222
const READY_WAIT_MS = 15_000
const POLL_MS = 250
const MARKER_PREFIX = "--tend-browser-lease="
const MIB = 1024 * 1024
const SYSTEMD_RUN = "/usr/bin/systemd-run"
const SYSTEMD_SENTINEL = "/run/systemd/system"

const CANDIDATES = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
] as const

const decoder = new TextDecoder()

const specDecoder = struct<BrowserSpec>({ needs: words<BrowserNeeds>(BROWSER_NEEDS) })

const connectDecoder = struct<BrowserConnect>({
  needs: words<BrowserNeeds>(BROWSER_NEEDS),
  port: whole,
  cdpUrl: text,
  wsEndpoint: text,
  profileDir: text,
})

const builtDecoder = struct<BrowserBuilt>({
  pgid: whole,
  boot: whole,
  port: whole,
  profileDir: text,
  leaseId: text,
})

const cliFrom = (ctx: DriverContext): string => {
  const setting = ctx.tend.setting(BROWSER_CLI, text)
  return setting.kind === "value" ? setting.value.trim() : ""
}

const memoryMbFrom = (ctx: DriverContext): number => {
  const setting = ctx.tend.setting(BROWSER_MEMORY, whole)
  return setting.kind === "value" ? setting.value : 2048
}

const playwrightBinary = async (ctx: DriverContext): Promise<string | null> => {
  const home = ctx.world.env.var("HOME")
  if (home === null || home === "") return null
  const roots = [`${home}/.cache/ms-playwright`, `${home}/Library/Caches/ms-playwright`]
  const suffixes = [
    "chrome-linux/chrome",
    "chrome-linux64/chrome",
    "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
    "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
  ]
  for (const root of roots) {
    const entries = await ctx.world.files.list(root).catch(() => [] as string[])
    const chromiumDirs = entries
      .filter((dir) => {
        const name = dir.slice(root.length + 1)
        return name.startsWith("chromium-") || name.startsWith("chromium_headless_shell-")
      })
      .sort()
      .reverse()
    for (const dir of chromiumDirs) {
      for (const suffix of suffixes) {
        const candidate = `${dir}/${suffix}`
        if ((await ctx.world.files.kind(candidate)).kind === "file") return candidate
      }
    }
  }
  return null
}

export const resolveBinary = async (ctx: DriverContext): Promise<string | null> => {
  const configured = cliFrom(ctx)
  if (configured !== "") return configured
  for (const path of CANDIDATES) {
    if ((await ctx.world.files.kind(path)).kind === "file") return path
  }
  return playwrightBinary(ctx)
}

const supportsSystemdScope = async (ctx: DriverContext): Promise<boolean> => {
  if (ctx.world.env.var("XDG_RUNTIME_DIR") === null) return false
  if ((await ctx.world.files.kind(SYSTEMD_RUN)).kind !== "file") return false
  return (await ctx.world.files.kind(SYSTEMD_SENTINEL)).kind === "folder"
}

const scopedCommand = async (ctx: DriverContext, base: Command, memoryMb: number): Promise<Command> => {
  if (!(await supportsSystemdScope(ctx))) return base
  return {
    ...command(
      SYSTEMD_RUN,
      ["--user", "--scope", "-p", `MemoryMax=${memoryMb}M`, "-p", "MemorySwapMax=0", "--", base.program, ...base.args],
      base.cwd,
    ),
    env: base.env,
  }
}

const cdpJson = async (ctx: DriverContext, url: string): Promise<unknown | null> => {
  const answer = await ctx.world.http
    .send({ method: "GET", url, socket: null, headers: [], body: new Uint8Array(), redirects: "follow" }, ctx.signal)
    .catch(() => null)
  if (answer === null || answer.kind !== "response" || answer.status !== 200) return null
  try {
    return JSON.parse(decoder.decode(answer.body)) as unknown
  } catch {
    return null
  }
}

const readRssBytes = async (ctx: DriverContext, pgid: number): Promise<number | null> => {
  const out = await ctx.world.processes.run(command("ps", ["-o", "rss=", "-g", String(pgid)], "/"), ctx.signal).catch(() => null)
  if (out === null || !succeeded(out)) return null
  const kb = decoder
    .decode(out.stdout)
    .trim()
    .split(/\s+/)
    .reduce((sum, token) => {
      const value = Number.parseInt(token, 10)
      return Number.isFinite(value) && value > 0 ? sum + value : sum
    }, 0)
  return kb > 0 ? kb * 1024 : null
}

const launchAndWait = async (
  ctx: DriverContext,
  cmd: Command,
  port: number,
): Promise<
  | { readonly kind: "ready"; readonly pgid: number; readonly boot: number; readonly wsEndpoint: string }
  | { readonly kind: "exited"; readonly why: string }
  | { readonly kind: "failed"; readonly why: string }
> => {
  const spawned = await ctx.world.processes.group(cmd)
  if (spawned.kind !== "started") return { kind: "failed", why: spawnFaultWords(spawned) }

  const group = spawned.group
  let exited = false
  void group.wait().then(() => {
    exited = true
  })

  const cdpUrl = `http://127.0.0.1:${port}`
  const deadline = ctx.world.clock.now() + READY_WAIT_MS
  await Promise.resolve()
  while (!ctx.signal.aborted && !exited && ctx.world.clock.now() <= deadline) {
    const version = await cdpJson(ctx, `${cdpUrl}/json/version`)
    if (!exited && isRecord(version) && typeof version.webSocketDebuggerUrl === "string") {
      return { kind: "ready", pgid: group.id.pgid, boot: group.id.boot, wsEndpoint: version.webSocketDebuggerUrl }
    }
    if (exited) break
    await sleep(ctx.world.clock, POLL_MS, ctx.signal).catch(() => undefined)
  }

  await group.kill().catch(() => undefined)
  if (exited) return { kind: "exited", why: `browser on port ${port} exited before CDP became ready` }
  return { kind: "failed", why: `browser did not answer on ${cdpUrl}/json/version within ${READY_WAIT_MS / 1000} s` }
}

export const browserDriver: ResourceDriver<BrowserSpec, BrowserConnect, BrowserBuilt> = {
  label: { singular: "browser", plural: "browsers", group: "Browsers" },
  blocks: BROWSER_BLOCKS,
  idlePolicy: "release",
  defaultMaxRunning: 4,
  defaultIdleLimitMs: 15 * MINUTE,
  sweepGraceMs: 2 * MINUTE,
  specDecoder,
  connectDecoder,
  builtDecoder,

  inspect: async (ctx, _entry, spec) => {
    const binary = await resolveBinary(ctx)
    if (binary === null) {
      return {
        kind: "refused",
        why: `no Chrome or Chromium binary was found on this machine; set ${BROWSER_CLI} to its path`,
      }
    }
    return { kind: "ok", wanted: `${spec.needs}:${binary}` }
  },

  bringUp: async (ctx, lease, block) => {
    const binary = await resolveBinary(ctx)
    if (binary === null) return { kind: "failed", why: `no Chrome or Chromium binary was found; set ${BROWSER_CLI}` }
    const port = BASE_PORT + block
    const profileDir = `${lease.workdir}/profile`
    const leaseId = lease.tendy
    await ctx.world.files.createDirAll(profileDir)
    const args = [
      `--remote-debugging-address=127.0.0.1`,
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-background-networking",
      "--disable-dev-shm-usage",
      `${MARKER_PREFIX}${leaseId}`,
      ...(lease.spec.needs === "headless" ? ["--headless=new"] : []),
      "about:blank",
    ]
    const direct = command(binary, args, lease.workdir)
    const wrapped = await scopedCommand(ctx, direct, memoryMbFrom(ctx))
    let launched = await launchAndWait(ctx, wrapped, port)
    // If systemd-run --user failed (e.g. no user D-Bus session), fall back to direct process group.
    if (wrapped !== direct && launched.kind !== "ready") {
      launched = await launchAndWait(ctx, direct, port)
    }

    if (launched.kind === "ready") {
      const cdpUrl = `http://127.0.0.1:${port}`
      const built: BrowserBuilt = { pgid: launched.pgid, boot: launched.boot, port, profileDir, leaseId }
      const connect: BrowserConnect = {
        needs: lease.spec.needs,
        port,
        cdpUrl,
        wsEndpoint: launched.wsEndpoint,
        profileDir,
      }
      return { kind: "ready", connect, built }
    }
    if (launched.kind === "exited") return { kind: "port-busy", why: launched.why }
    return { kind: "failed", why: launched.why }
  },

  verify: async (ctx, _lease, connect) => {
    const version = await cdpJson(ctx, `${connect.cdpUrl}/json/version`)
    if (isRecord(version) && typeof version.webSocketDebuggerUrl === "string") return { kind: "serving" }
    return { kind: "missing", why: `browser on ${connect.cdpUrl} is no longer answering` }
  },

  probe: async (ctx, lease, connect) => {
    const targets = await cdpJson(ctx, `${connect.cdpUrl}/json/list`)
    const activeCount = Array.isArray(targets) ? targets.length : null
    const rssBytes = lease.built === null ? null : await readRssBytes(ctx, lease.built.pgid)
    return { activeCount, rssBytes }
  },

  remove: async (ctx, lease) => {
    if (lease.built !== null) {
      ctx.world.processes.kill(mintGroupId(lease.built.pgid, lease.built.boot))
      await ctx.world.files.remove(lease.built.profileDir).catch(() => undefined)
    }
    await ctx.world.files.remove(lease.workdir).catch(() => undefined)
  },

  listLive: async (ctx) => {
    const out = await ctx.world.processes.run(command("ps", ["-ax", "-o", "pgid=,command="], "/"), ctx.signal).catch(() => null)
    if (out === null || !succeeded(out)) return []
    const found = new Set<string>()
    for (const line of decoder.decode(out.stdout).split("\n")) {
      const idx = line.indexOf(MARKER_PREFIX)
      if (idx === -1) continue
      const rest = line.slice(idx + MARKER_PREFIX.length)
      const id = rest.split(/\s+/)[0]
      if (id) found.add(id)
    }
    return [...found]
  },

  ownerKeyOf: (lease) => lease.built?.leaseId ?? lease.tendy,

  sweepOrphan: async (ctx, orphanId) => {
    const out = await ctx.world.processes.run(command("ps", ["-ax", "-o", "pgid=,command="], "/"), ctx.signal).catch(() => null)
    if (out === null || !succeeded(out)) return
    const pgids = new Set<number>()
    const marker = `${MARKER_PREFIX}${orphanId}`
    for (const line of decoder.decode(out.stdout).split("\n")) {
      if (!line.includes(marker)) continue
      const pgid = Number.parseInt(line.trim().split(/\s+/)[0] ?? "", 10)
      if (Number.isFinite(pgid) && pgid > 0) pgids.add(pgid)
    }
    for (const pgid of pgids) {
      await ctx.world.processes.run(command("kill", ["-9", `-${pgid}`], "/"), ctx.signal).catch(() => undefined)
    }
    if (ctx.tend.folder.kind === "folder") {
      await ctx.world.files.remove(`${ctx.tend.folder.path}/${orphanId}`).catch(() => undefined)
    }
  },

  describeSpec: (spec) => (spec.needs === "headed" ? "headed Chrome" : "headless Chrome"),

  addressOf: (connect) => `127.0.0.1:${connect.port}`,

  maxMemoryBytes: (ctx) => memoryMbFrom(ctx) * MIB,

  readyWords: (_lease, connect) =>
    `Your browser (${connect.needs}) is ready at ${connect.cdpUrl} (WebSocket: ${connect.wsEndpoint}). Connect over CDP (e.g. chromium.connectOverCDP("${connect.cdpUrl}")) and create a BrowserContext rather than launching Chrome yourself. Give it back with browsers.release when done.`,
}
