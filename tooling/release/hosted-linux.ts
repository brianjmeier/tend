import { existsSync } from "node:fs";

import { $ } from "bun";

import { Failed, onHostedRunner, Refused, runCheck } from "./gate";
import { retrying } from "./transient";

/** Give a hosted Linux runner what a desktop has: its libraries, and a session under the user manager. */

const PACKAGES = [
  ...["libwebkit2gtk-4.1-dev", "libayatana-appindicator3-dev", "librsvg2-dev"],
  ...["libssl-dev", "openssh-server", "dbus-x11", "dbus-user-session"],
  ...["xvfb", "xauth"],
];

if (import.meta.main)
  await runCheck("hosted-linux", async () => {
    onHostedRunner();
    const uid = process.getuid!();
    if (process.platform !== "linux" || uid === 0)
      throw new Refused("run this on Linux, as the runner user");
    await retrying(["sudo", "apt-get", "update"]);
    await retrying(["sudo", "apt-get", "install", "-y", ...PACKAGES]);
    await $`sudo mkdir -p /run/sshd`;
    await $`sudo systemctl start ${`user@${uid}.service`}`;
    const runtime = `/run/user/${uid}`;
    const session = {
      ...process.env,
      XDG_RUNTIME_DIR: runtime,
      DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtime}/bus`,
    };
    await $`systemctl --user start dbus.socket`.env(session);
    if (!existsSync(`${runtime}/bus`))
      throw new Failed("the user manager gave no session bus");
    await $`systemd-run --user --wait --collect /usr/bin/true`.env(session);
  });
