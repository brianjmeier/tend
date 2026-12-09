import { resolve } from "node:path"

import { succeeded } from "../../../packages/world/src/index"
import { realWorld } from "../../../packages/world/src/real"
import { packApp } from "../../pack/src/app"
import { hostTarget, pack } from "../../pack/src/index"
import { channelOf, type ChannelAsked } from "./run"
import { LOCAL_UPDATES_HOSTNAME, LOCAL_UPDATES_PORT, publish, recordLanded, testMode, uninstallServer, type Built } from "./index"
import { listenLoopback, updatesServed } from "./server"

const USAGE = "usage: bun run apps/channel/src/main.ts publish <version> [--full | --untested] | landed | serve --directory <folder> | serve --uninstall"

const world = realWorld()
const repo = resolve(import.meta.dir, "../../..")
const say = (line: string): void => {
  process.stdout.write(`${line}\n`)
}
const asked: ChannelAsked = { repo, platform: process.platform, arch: process.arch, uid: process.getuid?.() ?? -1, bun: process.execPath, bunVersion: Bun.version }
const channel = channelOf(world, asked)
if (typeof channel === "string") {
  process.stderr.write(`${channel}\n`)
  process.exit(2)
}

const [verb, ...args] = process.argv.slice(2)

const build = async (): Promise<Built> => {
  const page = await world.processes.run({ program: channel.bun, args: ["run", "build:page"], cwd: repo, env: channel.env, stdin: new Uint8Array() }, null)
  if (!succeeded(page)) return { kind: "refused", why: `the page did not build: ${new TextDecoder().decode(page.stderr).trim().split("\n").slice(-12).join("\n")}` }
  const packed = await pack(world, { repo, out: `${repo}/.cache/tend/build`, bun: channel.bun, dirty: false })
  if (packed.kind === "refused") return packed
  const target = hostTarget(process.platform, process.arch)
  if (target === null) return { kind: "refused", why: `unsupported platform ${process.platform}-${process.arch}` }
  const app = await packApp(world, packed, { repo, target: target.folder, cargo: Bun.which("cargo"), codesign: "/usr/bin/codesign" })
  if (app.kind === "refused") return app
  return { kind: "built", build: app.manifest.build, app: app.app }
}

if (verb === "publish" && args[0] !== undefined) {
  const mode = testMode(args.slice(1))
  if (mode !== "changed" && mode !== "full" && mode !== "untested") {
    process.stderr.write(`${mode}\n`)
    process.exit(2)
  }
  process.exit((await publish(world, channel, args[0], mode, build, say)) ? 0 : 1)
} else if (verb === "landed" && args.length === 0) {
  process.exit((await recordLanded(world, channel, say)) ? 0 : 1)
} else if (verb === "serve" && args.length === 1 && args[0] === "--uninstall") {
  say(await uninstallServer({ world, launchctl: channel.tools.launchctl, uid: channel.machine.uid, home: channel.machine.home, env: channel.env }))
} else if (verb === "serve" && args.length === 2 && args[0] === "--directory") {
  const bound = listenLoopback(LOCAL_UPDATES_HOSTNAME, LOCAL_UPDATES_PORT, updatesServed(world.files, args[1]!))
  if (bound.kind === "refused") {
    process.stderr.write(`${bound.why}\n`)
    process.exit(2)
  }
  say(`Serving ${args[1]} at http://${LOCAL_UPDATES_HOSTNAME}:${bound.port}`)
} else {
  process.stderr.write(`${USAGE}\n`)
  process.exit(2)
}
