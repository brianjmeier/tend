import { describe, expect, test } from "bun:test"

import { readingOfMeminfo, readingOfMemoryLevel, residentOfPs, residentOfStatus } from "./memory-probe"

describe("reading a machine's memory", () => {
  test("Linux: what the kernel says new work can have without swapping", () => {
    const meminfo = "MemTotal:       32857332 kB\nMemFree:        12893480 kB\nMemAvailable:   20384648 kB\nBuffers:          123 kB\n"
    expect(readingOfMeminfo(meminfo)).toEqual({ totalBytes: 32857332 * 1024, availableBytes: 20384648 * 1024 })
  })

  test("Linux: a meminfo without MemAvailable is refused, not guessed", () => {
    expect(() => readingOfMeminfo("MemTotal: 1 kB\n")).toThrow("/proc/meminfo has no MemAvailable.")
  })

  test("macOS: the system-wide free percentage of the machine", () => {
    expect(readingOfMemoryLevel("38\n", 48 * 1024 ** 3)).toEqual({ totalBytes: 48 * 1024 ** 3, availableBytes: Math.floor(48 * 1024 ** 3 * 0.38) })
  })

  test("macOS: a level that is not a percentage is refused", () => {
    expect(() => readingOfMemoryLevel("high", 1)).toThrow('kern.memorystatus_level read "high", not a percentage.')
  })

  test("Linux: a process's resident memory is its VmRSS", () => {
    expect(residentOfStatus("Name:\tpi\nVmRSS:\t  276480 kB\nThreads:\t9\n")).toBe(276480 * 1024)
    expect(residentOfStatus("Name:\tpi\n")).toBeNull()
  })

  test("macOS: a process's resident memory is ps's rss, and a gone process reads nothing", () => {
    expect(residentOfPs(" 276480\n")).toBe(276480 * 1024)
    expect(residentOfPs("")).toBeNull()
  })
})
