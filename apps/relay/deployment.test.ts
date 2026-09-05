import { test, expect } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, relative, resolve } from "node:path"

test("the relay Docker filesystem contains every runtime import", async () => {
  const repository = resolve(import.meta.dir, "../..")
  const recipe = await readFile(join(import.meta.dir, "Dockerfile"), "utf8")
  const rules = (await readFile(join(import.meta.dir, "Dockerfile.dockerignore"), "utf8"))
    .split("\n").filter(Boolean).map(rule => ({
      include: rule.startsWith("!"), glob: new Bun.Glob(rule.replace(/^!/, "")),
    }))
  const included = async (source: string) => {
    const path = relative(repository, source) + ((await stat(source)).isDirectory() ? "/" : "")
    return rules.reduce((include, rule) => rule.glob.match(path) ? rule.include : include, true)
  }
  const root = await mkdtemp(join(tmpdir(), "tend-relay-image-"))
  let working = root
  try {
    for (const line of recipe.split("\n")) {
      if (line.startsWith("WORKDIR ")) {
        working = join(root, line.slice("WORKDIR ".length))
        await mkdir(working, { recursive: true })
      }
      if (line.startsWith("COPY ")) {
        const fields = line.slice("COPY ".length).trim().split(/\s+/)
        const destination = resolve(working, fields.pop()!)
        await mkdir(destination, { recursive: true })
        for (const source of fields) {
          const path = join(repository, source)
          if ((await stat(path)).isFile()) await cp(path, join(destination, source.split("/").pop()!), { filter: included })
          else await cp(path, destination, { recursive: true, filter: included })
        }
      }
    }
    const result = await Bun.build({
      entrypoints: [join(working, "relay-entry.ts")], target: "bun",
    })
    if (!result.success) throw new AggregateError(result.logs, "Relay image imports do not resolve")
    expect(result.outputs).toHaveLength(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
