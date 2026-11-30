import { expect, test } from "bun:test"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"

const ROOT = resolve(import.meta.dir, "../../../..")

const PHONE_SPEAKS = ["apps/app/src/phone/phone-app.tsx", "apps/daemon/src/phone/index.ts"]

const SCANNERS = { ts: new Bun.Transpiler({ loader: "ts" }), tsx: new Bun.Transpiler({ loader: "tsx" }) }

const fileAt = (path: string): string | null => [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`].find((one) => /\.tsx?$/.test(one) && existsSync(one) && statSync(one).isFile()) ?? null

const reachedFrom = (starts: readonly string[]): readonly string[] => {
  const seen = new Set<string>()
  const walk = (file: string): void => {
    if (seen.has(file)) return
    seen.add(file)
    const scanner = file.endsWith(".tsx") ? SCANNERS.tsx : SCANNERS.ts
    const near = scanner.scanImports(readFileSync(file, "utf8")).filter((one) => one.path.startsWith("."))
    for (const one of near) {
      const found = fileAt(resolve(dirname(file), one.path))
      if (found !== null) walk(found)
    }
  }
  for (const start of starts) walk(resolve(ROOT, start))
  return [...seen]
}

test("no sentence the phone shows, nor any the computer says to it, calls the paired machine the Mac", () => {
  const saying = reachedFrom(PHONE_SPEAKS).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line, at) => (/\bMac\b/.test(line) ? [`${relative(ROOT, file)}:${at + 1}`] : [])),
  )
  expect(saying).toEqual([])
})
