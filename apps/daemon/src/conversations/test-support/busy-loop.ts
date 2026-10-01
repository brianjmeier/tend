/** The CS-08 busy loop, bound to the test run that started it: it spins
 *  until `run` is gone, then ends, so a crashed or killed run cannot leave
 *  it spinning under launchd. It still outlives its own parent. */
export const busyLoopSource = (run: number) => `for (;;) { try { process.kill(${run}, 0) } catch { process.exit(0) } }`

export const spawnBusyLoop = (run: number) =>
  Bun.spawn([process.execPath, "-e", busyLoopSource(run)], { stdin: "ignore", stdout: "ignore", stderr: "ignore" })

/** Keeps a fixture alive until its parent — the test run — is gone. */
export const holdWhileParentLives = () => {
  const parent = process.ppid
  setInterval(() => { if (process.ppid !== parent) process.exit(0) }, 100)
}
