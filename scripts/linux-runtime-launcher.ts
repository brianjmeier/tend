import { isAbsolute } from "node:path"

const bundlePath = Bun.argv[2]
if (bundlePath === undefined || !isAbsolute(bundlePath)) {
  throw new Error("The Tend Linux runtime needs an absolute daemon bundle path.")
}

await import(bundlePath)
