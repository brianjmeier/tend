import { watch } from "node:fs"
import { readFile } from "node:fs/promises"
import { basename, dirname } from "node:path"

import type { Timers } from "../runtime/timers"

export const PID_FILE_BOUND_MS = 60_000

export const writesPidFile = (file: string): string =>
  `echo $$ > ${JSON.stringify(`${file}.partial`)}\n/bin/mv ${JSON.stringify(`${file}.partial`)} ${JSON.stringify(file)}`

const readPid = async (file: string): Promise<number | undefined> => {
  try {
    const pid = Number.parseInt((await readFile(file, "utf8")).trim(), 10)
    return Number.isInteger(pid) && pid > 0 ? pid : undefined
  } catch {
    return undefined
  }
}

export const pidFileArrives = (file: string, timers: Timers, bound = PID_FILE_BOUND_MS): Promise<number> =>
  new Promise((resolve, reject) => {
    let settled = false
    const finish = (outcome: () => void) => {
      if (settled) return
      settled = true
      timers.clearTimeout(guard)
      watcher.close()
      outcome()
    }
    const guard = timers.setTimeout(() => finish(() => reject(new Error(`No pid arrived in ${basename(file)} within ${bound}ms.`))), bound)
    const probe = () => void readPid(file).then((pid) => { if (pid !== undefined) finish(() => resolve(pid)) })
    const watcher = watch(dirname(file), probe)
    probe()
  })
