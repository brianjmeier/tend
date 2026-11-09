import { hostProcessGroupSignals } from "../apps/daemon/src/conversations/process-groups"
import { realTimers } from "../packages/protocol/src/timers"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { codex, opencode } from "../packages/tend/src/agents"
import { discoverModelInventory } from "../apps/daemon/src/conversations/managed-model-discovery"
import { directoryExists } from "../apps/daemon/src/runtime/spawn-folder"
import { discoveryFileLeases } from "../apps/daemon/src/conversations/launch-files"
import { launchEnvironmentOf } from "../apps/daemon/src/runtime/launch-environment"

const root = await mkdtemp(join(tmpdir(), "tend-model-smoke-"))
const environment = {
  PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
  HOME: root,
  CODEX_HOME: join(root, "codex"),
  XDG_CONFIG_HOME: join(root, "config"),
  XDG_DATA_HOME: join(root, "data"),
  XDG_CACHE_HOME: join(root, "cache"),
  OPENCODE_DISABLE_AUTOUPDATE: "1",
  OPENCODE_DISABLE_MODELS_FETCH: "1",
  OPENCODE_DISABLE_DEFAULT_PLUGINS: "1",
  OPENCODE_CONFIG_CONTENT: "{}",
}

try {
  for (const program of [codex(), opencode()]) {
    try {
      const inventory = await discoverModelInventory(program, root, new AbortController().signal,
        { files: discoveryFileLeases(join(root, "sources"), () => crypto.randomUUID()), spawn: (command, options) => Bun.spawn(command, { ...options, env: environment }), timers: realTimers, launchEnvironment: launchEnvironmentOf(environment), folderExists: directoryExists, groupSignals: hostProcessGroupSignals })
      console.log(`${program.id}: ${inventory.rows.length} catalog rows with an isolated, empty profile`)
    } catch {
      console.log(`${program.id}: catalog unavailable with an isolated, empty profile`)
      process.exitCode = 1
    }
  }
} finally {
  await rm(root, { recursive: true, force: true })
}
