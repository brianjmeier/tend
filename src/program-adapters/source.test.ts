import { describe, expect, test } from "bun:test"
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  assertEmbeddedProgramAdapterSources,
  INTERNAL_PROGRAM_ADAPTER_SOURCES,
} from "./source"

describe("the internal program-adapter source seam", () => {
  test("embeds the exact tested Pi extension bytes", async () => {
    const file = new URL("./pi-extension.ts", import.meta.url)
    const source = readFileSync(file, "utf8")

    expect(INTERNAL_PROGRAM_ADAPTER_SOURCES.pi).toEqual({
      file: "src/program-adapters/pi-extension.ts",
      source,
    })
    expect(assertEmbeddedProgramAdapterSources()).toBe(
      INTERNAL_PROGRAM_ADAPTER_SOURCES,
    )
    expect(() =>
      new Bun.Transpiler({ loader: "ts" }).transformSync(source),
    ).not.toThrow()

    const directory = mkdtempSync(join(tmpdir(), "tend-pi-source-"))
    const copied = join(directory, "pi-extension.ts")
    writeFileSync(copied, source)
    const loaded = (await import(`${copied}?load=${crypto.randomUUID()}`)) as {
      default?: unknown
      createTendPiExtension?: unknown
    }
    expect(typeof loaded.default).toBe("function")
    expect(typeof loaded.createTendPiExtension).toBe("function")
  })

  test("survives compilation and is referenced by the daemon entry", async () => {
    const directory = mkdtempSync(join(tmpdir(), "tend-pi-compiled-"))
    const entry = join(directory, "read-adapter.ts")
    const executable = join(directory, "read-adapter")
    const accessor = new URL("./source.ts", import.meta.url).pathname
    writeFileSync(
      entry,
      [
        `import { assertEmbeddedProgramAdapterSources } from ${JSON.stringify(accessor)}`,
        `process.stdout.write(assertEmbeddedProgramAdapterSources().pi.source)`,
      ].join("\n"),
    )
    const built = await Bun.build({
      entrypoints: [entry],
      compile: {
        target:
          process.arch === "arm64" ? "bun-darwin-arm64" : "bun-darwin-x64",
        outfile: executable,
      },
      minify: true,
    })
    expect(built.success).toBe(true)

    const child = Bun.spawn([executable], {
      cwd: directory,
      stdout: "pipe",
      stderr: "pipe",
    })
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    expect(exitCode, stderr).toBe(0)
    expect(stdout).toBe(
      readFileSync(new URL("./pi-extension.ts", import.meta.url), "utf8"),
    )

    const daemonEntry = readFileSync(
      new URL("../daemon-sidecar.ts", import.meta.url),
      "utf8",
    )
    expect(daemonEntry).toContain("assertEmbeddedProgramAdapterSources()")
  })
})
