import { afterEach, beforeEach, expect, test } from "bun:test"
import { chmod, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { temporaryDirectories } from "../test-support/temporary-directories"
import { materializeProgramAdapters } from "./source"
import { PI_SIGN_IN_SCRIPT } from "./pi-sign-in"

const temporary = temporaryDirectories()
const URL = "https://auth.openai.com/oauth/authorize?state=fake"

const FAKE_RUNTIME = `import { writeFileSync } from "node:fs"
export class ModelRuntime {
  static async create(options) { return new ModelRuntime(options.authPath) }
  constructor(authPath) { this.authPath = authPath }
  async login(provider, type, interaction) {
    const method = await interaction.prompt({ type: "select", message: "Select a login method:", options: [{ id: "browser", label: "Browser" }, { id: "device", label: "Device" }] })
    interaction.notify({ type: "auth_url", url: "${URL}" })
    const code = await interaction.prompt({ type: "text", message: "Paste the code:" })
    if (code !== "good-code") throw new Error("Invalid code")
    writeFileSync(this.authPath, JSON.stringify({ [provider]: { type, method } }))
  }
}
`

let root: string
let script: string
let path: string
let home: string

beforeEach(async () => {
  root = await temporary.create("tend-pi-sign-in-")
  const piPackage = join(root, "lib", "node_modules", "@earendil-works", "pi-coding-agent")
  await mkdir(join(piPackage, "dist"), { recursive: true })
  await writeFile(join(piPackage, "package.json"), JSON.stringify({ name: "@earendil-works/pi-coding-agent", type: "module" }))
  await writeFile(join(piPackage, "dist", "index.js"), FAKE_RUNTIME)
  await writeFile(join(piPackage, "dist", "cli.js"), "#!/usr/bin/env node\n")
  await chmod(join(piPackage, "dist", "cli.js"), 0o755)
  const shim = join(root, "shim")
  await mkdir(shim)
  await writeFile(join(shim, "pi"), "#!/bin/sh\nexit 126\n")
  await chmod(join(shim, "pi"), 0o755)
  const bin = join(root, "bin")
  await mkdir(bin)
  await symlink(join(piPackage, "dist", "cli.js"), join(bin, "pi"))
  path = `${shim}:${bin}:/usr/bin:/bin`
  home = join(root, "accounts", "pi", "chatgpt")
  await mkdir(home, { recursive: true })
  await mkdir(join(root, "state"))
  script = (await materializeProgramAdapters({ stateDirectory: join(root, "state") })).piSignInPath
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const signIn = (code: string) => {
  const child = Bun.spawn([process.execPath, script, "openai-codex"], {
    env: { PATH: path, PI_CODING_AGENT_DIR: home },
    stdin: "pipe",
    stdout: "pipe",
    stderr: "pipe",
  })
  child.stdin.write(`${code}\n`)
  void child.stdin.end()
  return Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
}

test("the materialized sign-in is the embedded script, private to its owner", async () => {
  expect(await readFile(script, "utf8")).toBe(PI_SIGN_IN_SCRIPT)
})

test("finds pi's own package past a shim on PATH, prints the browser address, and a good code signs the home in by browser", async () => {
  const [exitCode, stdout] = await signIn("good-code")

  expect(stdout).toContain(`Open this address to sign in to openai-codex:\n${URL}\n`)
  expect(exitCode).toBe(0)
  expect(JSON.parse(await readFile(join(home, "auth.json"), "utf8"))).toEqual({ "openai-codex": { type: "oauth", method: "browser" } })
})

test("a refused code fails with pi's words and writes no sign-in", async () => {
  const [exitCode, , stderr] = await signIn("bad-code")

  expect(exitCode).toBe(1)
  expect(stderr).toBe("Invalid code\n")
  expect(await Bun.file(join(home, "auth.json")).exists()).toBe(false)
})
