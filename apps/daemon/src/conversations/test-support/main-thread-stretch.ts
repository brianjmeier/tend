import { mainThreadCpuMs } from "../../runtime/main-thread-cpu"

export const watchLongestStretch = (): { stop(): number } => {
  const read = mainThreadCpuMs(process)
  const cpuMs = (): number => {
    const ms = read()
    if (ms === null) throw new Error("the main thread's CPU time could not be read")
    return ms
  }
  let longest = 0
  let last = cpuMs()
  const beat = setInterval(() => {
    const now = cpuMs()
    longest = Math.max(longest, now - last)
    last = now
  }, 5)
  return {
    stop: () => {
      clearInterval(beat)
      return longest
    },
  }
}
