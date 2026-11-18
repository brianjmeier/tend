import type { Random } from "../../world/src/index"

const SERVER_PREFIX = "tend_"

const SERVER_BYTES = 8

export const serverName = (random: Random): string => {
  const bytes = new Uint8Array(SERVER_BYTES)
  random.fill(bytes)
  return `${SERVER_PREFIX}${[...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`
}

const TENDS = /^mcp__tend_[0-9a-f]{16}__(.+)$/

export const tendTool = (name: string): string | null => TENDS.exec(name)?.[1] ?? null
