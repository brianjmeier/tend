/** Drives pi's own `/login <provider>` through pi's ModelRuntime for the
 *  home PI_CODING_AGENT_DIR names: the browser address goes to stdout, and
 *  the pasted code or landing address is read from stdin. */
export const PI_SIGN_IN_SCRIPT = `#!/usr/bin/env node
import { accessSync, constants, existsSync, readFileSync, realpathSync } from "node:fs"
import { delimiter, dirname, join } from "node:path"
import { createInterface } from "node:readline"
import { pathToFileURL } from "node:url"

const PI_PACKAGE = "@earendil-works/pi-coding-agent"

const fail = (words) => {
  process.stderr.write(words + "\\n")
  process.exit(1)
}

const isExecutable = (path) => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

const isPiPackage = (directory) => {
  const manifest = join(directory, "package.json")
  if (!existsSync(manifest)) return false
  try {
    return JSON.parse(readFileSync(manifest, "utf8")).name === PI_PACKAGE
  } catch {
    return false
  }
}

const packageRootOf = (executable) => {
  let directory = dirname(realpathSync(executable))
  while (!isPiPackage(directory)) {
    const parent = dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
  return directory
}

const piPackageRoot = () => {
  for (const directory of (process.env.PATH ?? "").split(delimiter)) {
    const candidate = join(directory, "pi")
    if (directory === "" || !isExecutable(candidate)) continue
    const root = packageRootOf(candidate)
    if (root !== undefined) return root
  }
  return undefined
}

const provider = process.argv[2]
if (provider === undefined || provider === "") fail("Name the provider to sign in to.")
const home = process.env.PI_CODING_AGENT_DIR
if (home === undefined || home === "") fail("PI_CODING_AGENT_DIR names no home to sign in.")
const root = piPackageRoot()
if (root === undefined) fail("pi is not installed on this machine.")

const { ModelRuntime } = await import(pathToFileURL(join(root, "dist", "index.js")).href)
const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const runtime = await ModelRuntime.create({ authPath: join(home, "auth.json") })
try {
  await runtime.login(provider, "oauth", {
    notify: (event) => {
      if (event.type === "auth_url") process.stdout.write("Open this address to sign in to " + provider + ":\\n" + event.url + "\\n")
      if (event.type === "device_code") process.stdout.write("Open " + event.verificationUri + " and enter " + event.userCode + "\\n")
    },
    prompt: async (prompt) => {
      if (prompt.type === "select") return prompt.options[0].id
      process.stdout.write(prompt.message + " ")
      const line = await lines.next()
      if (line.done) throw new Error("Login cancelled")
      return line.value
    },
  })
} catch (error) {
  fail(error instanceof Error ? error.message : String(error))
}
process.stdout.write("Signed in to " + provider + ".\\n")
process.exit(0)
`
