import { $ } from "bun";

import { onHostedRunner, Refused, runCheck } from "./gate";

/** Select the Xcode every Apple build uses, and install what Tauri would otherwise try to by itself. */

const XCODE = "/Applications/Xcode_27.2.app/Contents/Developer";
const FORMULAS = {
  xcodegen: "xcodegen",
  idevice_id: "libimobiledevice",
  "ios-deploy": "ios-deploy",
} as const;

if (import.meta.main)
  await runCheck("apple-tools", async () => {
    const [verb, ...rest] = process.argv.slice(2);
    if ((verb !== "xcode" && verb !== "all") || rest.length > 0)
      throw new Refused(
        "usage: bun tooling/release/apple-tools.ts xcode or all",
      );
    onHostedRunner();
    if (process.platform !== "darwin") throw new Refused("run this on a Mac");
    await $`sudo xcode-select -s ${XCODE}`;
    await $`xcodebuild -version`;
    await $`echo iOS SDK $(xcrun --sdk iphoneos --show-sdk-version)`;
    if (verb === "xcode") return;
    const missing = Object.entries(FORMULAS)
      .filter(([program]) => Bun.which(program) === null)
      .map(([, formula]) => formula);
    if (missing.length > 0)
      await $`brew install --formula ${missing}`.env({
        ...process.env,
        HOMEBREW_NO_AUTO_UPDATE: "1",
        HOMEBREW_NO_INSTALL_CLEANUP: "1",
      });
    await $`which ${[...Object.keys(FORMULAS), "pod"]}`;
  });
