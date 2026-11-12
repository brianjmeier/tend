import { mainThreadCpuMs } from "../../runtime/main-thread-cpu"

export const watchLongestStretch = (): { stop(): number } => {
  const cpuMs = mainThreadCpuMs(process)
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
