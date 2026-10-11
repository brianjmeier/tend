import { lstat } from "node:fs/promises"

import { macMaintenanceBoundaryBlocker } from "../../apps/daemon/src/machines/remote-maintenance-mac-boundary"

export const proveMacClientClosed = async (input: {
  readonly allowedControlPath: string
}): Promise<void> => {
  if (process.platform !== "darwin") {
    throw new Error("The one-time maintenance cutover must run from the paired Mac.")
  }
  const child = Bun.spawn(["ps", "-axww", "-o", "command="], {
    stdout: "pipe",
    stderr: "pipe",
  })
  const [status, stdout] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
  ])
  if (status !== 0) {
    throw new Error("The maintenance cutover could not prove Tend is closed.")
  }
  const defaultAppBundlePresent = await lstat("/Applications/Tend.app").then(
    () => true,
    (error) => {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return false
      throw error
    },
  )
  const blocker = macMaintenanceBoundaryBlocker({
    defaultAppBundlePresent,
    processes: stdout,
    allowedControlPath: input.allowedControlPath,
  })
  if (blocker === "process") {
    throw new Error(
      "Preparation is complete. Quit the Tend app completely, then rerun this command.",
    )
  }
  if (blocker === "app-bundle") {
    throw new Error(
      "Preparation is complete. Temporarily move /Applications/Tend.app aside so it cannot relaunch, then rerun this command.",
    )
  }
}
