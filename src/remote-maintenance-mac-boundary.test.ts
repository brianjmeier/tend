import { expect, test } from "bun:test"

import { macMaintenanceBoundaryBlocker } from "./remote-maintenance-mac-boundary"

test("the maintenance boundary requires an absent app bundle and no surviving Tend owner", () => {
  expect(
    macMaintenanceBoundaryBlocker({
      defaultAppBundlePresent: true,
      processes: "",
      allowedControlPath: "/tmp/tend-ssh-501/bootstrap.ctl",
    }),
  ).toBe("app-bundle")
  expect(
    macMaintenanceBoundaryBlocker({
      defaultAppBundlePresent: false,
      processes:
        "123 /Applications/Tend.app.cutover/Contents/MacOS/tend-native\n",
      allowedControlPath: "/tmp/tend-ssh-501/bootstrap.ctl",
    }),
  ).toBe("process")
  expect(
    macMaintenanceBoundaryBlocker({
      defaultAppBundlePresent: false,
      processes:
        "124 ssh -M -N -S /tmp/tend-ssh-501/owner.ctl dev-brian\n",
      allowedControlPath: "/tmp/tend-ssh-501/bootstrap.ctl",
    }),
  ).toBe("process")
  expect(
    macMaintenanceBoundaryBlocker({
      defaultAppBundlePresent: false,
      processes: "125 autossh dev-brian zellij\n",
      allowedControlPath: "/tmp/tend-ssh-501/bootstrap.ctl",
    }),
  ).toBeNull()
  expect(
    macMaintenanceBoundaryBlocker({
      defaultAppBundlePresent: false,
      processes: `126 ssh ${"-o Example=abcdefghijklmnopqrstuvwxyz ".repeat(20)}-M -N -S /tmp/tend-ssh-501/bootstrap.ctl -- dev-brian\n`,
      allowedControlPath: "/tmp/tend-ssh-501/bootstrap.ctl",
    }),
  ).toBeNull()
  expect(
    macMaintenanceBoundaryBlocker({
      defaultAppBundlePresent: false,
      processes: [
        `126 ssh ${"-o Example=abcdefghijklmnopqrstuvwxyz ".repeat(20)}-M -N -S /tmp/tend-ssh-501/bootstrap.ctl -- dev-brian`,
        `127 ssh ${"-o Example=abcdefghijklmnopqrstuvwxyz ".repeat(20)}-M -N -S /tmp/tend-ssh-501/stale.ctl -- dev-brian`,
      ].join("\n"),
      allowedControlPath: "/tmp/tend-ssh-501/bootstrap.ctl",
    }),
  ).toBe("process")
})
