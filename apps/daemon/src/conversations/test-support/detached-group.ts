import { busyLoopSource } from "./busy-loop"

/** What a dead daemon leaves behind (CS-08): a detached leader that has
 *  backgrounded a busy loop in its own group. Resolves once the loop
 *  exists — the leader announces its pid — so a test never guesses. Both
 *  end with the test run that spawned them. */
export const spawnDetachedGroup = async (): Promise<{ leader: number; loop: number; end(): void }> => {
  const run = process.pid
  const leader = Bun.spawn([process.execPath, "-e",
    `const loop = Bun.spawn([process.execPath, "-e", ${JSON.stringify(busyLoopSource(run))}], { stdin: "ignore", stdout: "ignore", stderr: "ignore" }); process.stdout.write(String(loop.pid) + "\\n"); setInterval(() => { if (process.ppid !== ${run}) process.exit(0) }, 100)`],
    { detached: true, stdin: "ignore", stdout: "pipe", stderr: "ignore" })
  const reader = leader.stdout.getReader()
  const { value } = await reader.read()
  reader.releaseLock()
  const loop = Number(new TextDecoder().decode(value).trim())
  if (!Number.isSafeInteger(loop) || loop <= 1) throw new Error("The detached leader did not announce its loop.")
  return { leader: leader.pid, loop, end: () => { try { process.kill(-leader.pid, 9) } catch { /* reaped */ } } }
}

export const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
