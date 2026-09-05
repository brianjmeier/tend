/** Evidence that the sole D037 Mac cannot reacquire legacy provisioning. */

export type MacMaintenanceBoundaryBlocker = "app-bundle" | "process"

export const macMaintenanceBoundaryBlocker = (input: {
  readonly defaultAppBundlePresent: boolean
  readonly processes: string
  readonly allowedControlPath: string
}): MacMaintenanceBoundaryBlocker | null => {
  const processOwnsTend = input.processes.split("\n").some((line) =>
    line.includes("/Contents/MacOS/tend-native") ||
    line.includes("/Contents/MacOS/tend-daemon") ||
    (
      /\/tmp\/tend-ssh-[0-9]+\//.test(line) &&
      !line.includes(`-S ${input.allowedControlPath} `)
    )
  )
  if (processOwnsTend) return "process"
  if (input.defaultAppBundlePresent) return "app-bundle"
  return null
}
