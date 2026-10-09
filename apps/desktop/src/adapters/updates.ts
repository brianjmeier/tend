import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import type { UpdateSnapshot, UpdatesPort } from "../../../../packages/renderer/src/platform/updates"

const phases = new Set(["unavailable", "idle", "checking", "downloading", "staging", "ready", "staged", "waiting", "installing", "failed", "incomplete"])
const fields = new Set(["revision", "phase", "currentVersion", "version", "token", "downloaded", "total", "message", "notes", "staged", "waiting", "kept"])
const stagedFields = new Set(["buildId", "untested"])
const waitingFields = ["conversations", "remote", "deploy"]
const text = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

const isStagedBuild = (value: unknown): boolean => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const staged = value as Record<string, unknown>
  return Object.keys(staged).every(key => stagedFields.has(key)) && text(staged.buildId) && typeof staged.untested === "boolean"
}

const isWaiting = (value: unknown): boolean => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const waiting = value as Record<string, unknown>
  return Object.keys(waiting).length === waitingFields.length && waitingFields.every(key => key in waiting) &&
    count(waiting.conversations) && count(waiting.remote) && (waiting.deploy === null || text(waiting.deploy))
}

export function decodeUpdateSnapshot(value: unknown): UpdateSnapshot {
  const refused = () => new Error("Tend received an invalid update status. Check for updates again.")
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw refused()
  const row = value as Record<string, unknown>
  if (Object.keys(row).some(key => !fields.has(key)) || !count(row.revision) ||
    typeof row.phase !== "string" || !phases.has(row.phase) || !text(row.currentVersion)) throw refused()
  for (const key of ["version", "token", "message", "notes", "kept"]) if (key in row && !text(row[key])) throw refused()
  for (const key of ["downloaded", "total"]) if (key in row && !count(row[key])) throw refused()
  if (count(row.downloaded) && count(row.total) && row.downloaded > row.total) throw refused()
  if (["downloading", "staging", "ready", "staged", "waiting"].includes(row.phase) && (!text(row.version) || !text(row.token))) throw refused()
  if (row.phase === "ready" && !text(row.message)) throw refused()
  if (row.phase === "installing" && !text(row.version)) throw refused()
  if (row.phase === "failed" && (!text(row.message) || "token" in row)) throw refused()
  if ("staged" in row && !isStagedBuild(row.staged)) throw refused()
  if (row.phase === "staged" && !("staged" in row)) throw refused()
  if ("waiting" in row && (row.phase !== "waiting" || !isWaiting(row.waiting))) throw refused()
  return { ...row } as unknown as UpdateSnapshot
}

type Dependencies = {
  invoke(command: string, args?: Record<string, unknown>): Promise<unknown>
  listen(listener: (payload: unknown) => void): Promise<() => void>
  report(line: string): Promise<void>
}

export const tauriUpdateDependencies = (report: (line: string) => Promise<void>): Dependencies => ({
  invoke,
  listen: callback => listen<unknown>("tend://update-state", event => callback(event.payload)),
  report,
})

export function createTauriUpdatesPort(dependencies: Dependencies): UpdatesPort {
  let latest: UpdateSnapshot | undefined
  const accept = (value: unknown): UpdateSnapshot => {
    const next = decodeUpdateSnapshot(value)
    if (latest === undefined || next.revision > latest.revision) latest = next
    return latest
  }
  const command = async (name: string, args?: Record<string, unknown>) => accept(await dependencies.invoke(name, args))
  return {
    state: () => command("native_update_state"),
    install: token => command("native_update_install", { token }),
    switchNow: () => command("native_update_switch_now"),
    retry: () => command("native_update_check"),
    publish: line => dependencies.report(line),
    subscribe: async listener => {
      let active = true
      let delivered = -1
      const release = await dependencies.listen(payload => {
        if (!active) return
        let next: UpdateSnapshot
        try { next = accept(payload) } catch (error) {
          console.error("[tend] update status refused:", error)
          return
        }
        if (next.revision > delivered) { delivered = next.revision; listener(next) }
      })
      return () => { if (active) { active = false; release() } }
    },
  }
}
