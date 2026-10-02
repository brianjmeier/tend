import type { Timers } from "../../../protocol/src/timers"

/** One owner for the visible draft and its serialized, debounced persistence.
 * A write acknowledgement is not a stream acknowledgement: local edits stay
 * protected until the matching snapshot has also arrived. */
export function createChatDraft(
  save: (text: string) => Promise<void>,
  failed: (error: unknown) => void,
  timers: Timers,
  debounceMs = 350,
) {
  let value = ""
  let version = 0
  let dirty = false
  let observed = ""
  let saved: string | undefined = ""
  let timer: unknown
  let queued: { value: string; version: number } | undefined
  let writing = false
  let connected = true
  let connectionVersion = 0

  const drain = async (): Promise<void> => {
    if (writing) return
    writing = true
    try {
      while (connected && queued !== undefined) {
        const edit = queued
        queued = undefined
        const connection = connectionVersion
        try {
          if (edit.value !== saved) await save(edit.value)
          if (connection !== connectionVersion) continue
          saved = edit.value
          if (edit.version === version && observed === value) dirty = false
        } catch (error) {
          if (connection !== connectionVersion) continue
          // A lost acknowledgement cannot justify skipping the next write.
          saved = undefined
          failed(error)
        }
      }
    } finally {
      writing = false
    }
  }

  const flush = (): void => {
    if (timer !== undefined) timers.clearTimeout(timer)
    timer = undefined
    if (!dirty || !connected) return
    queued = { value, version }
    void drain()
  }

  return {
    get value() { return value },
    get version() { return version },
    edit(next: string) {
      value = next
      version += 1
      dirty = true
      if (timer !== undefined) timers.clearTimeout(timer)
      timer = undefined
      if (next === "") flush()
      else timer = timers.setTimeout(flush, debounceMs)
    },
    observe(next: string) {
      observed = next
      if (dirty) {
        if (!writing && timer === undefined && queued === undefined && saved === value && next === value) dirty = false
        return
      }
      saved = next
      if (next !== value) {
        value = next
        version += 1
      }
    },
    disconnect() {
      connected = false
      connectionVersion += 1
      // The old channel's acknowledgement cannot establish the new daemon's
      // saved state. Keep unsynchronized local words until a fresh write/echo.
      saved = undefined
      if (timer !== undefined) timers.clearTimeout(timer)
      timer = undefined
      queued = undefined
    },
    reconnect() {
      if (connected) return
      connected = true
      flush()
    },
    flush,
  }
}
