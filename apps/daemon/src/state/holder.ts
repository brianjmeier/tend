import { decodeWith, struct, text, whole } from "../../../../packages/protocol/src/index"
import { stampOf } from "../../../../packages/world/src/index"

export type Holder = { readonly pid: number; readonly words: string }

export const daemonHolder = (pid: number, startedAt: number): Holder => ({ pid, words: `the tend daemon with pid ${pid}, started at ${stampOf(startedAt)}` })

const holderCodec = struct<Holder>({ pid: whole, words: text })

export const holderLine = (holder: Holder): string => JSON.stringify(holder)

const parsed = (line: string): unknown => {
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

export const holderOf = (line: string): Holder | null => {
  const read = decodeWith(holderCodec, parsed(line))
  return read.kind === "decoded" ? read.value : null
}

export const holderWords = (line: string): string => holderOf(line)?.words ?? line
