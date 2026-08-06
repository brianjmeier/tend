import { expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

test("the linux runtime launcher loads an external bundle that retains Bun.build", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-linux-launcher-test-"))
  try {
    const inputPath = join(root, "input.ts")
    const bundlePath = join(root, "daemon.mjs")
    const answerPath = join(root, "answer.json")
    await writeFile(inputPath, "export default 42\n")
    await writeFile(
      bundlePath,
      [
        "const built = await Bun.build({",
        "  entrypoints: [Bun.argv[3]],",
        "  target: 'bun',",
        "  write: false,",
        "})",
        "await Bun.write(Bun.argv[4], JSON.stringify({",
        "  success: built.success,",
        "  bundlePath: Bun.argv[2],",
        "}))",
      ].join("\n"),
    )

    const launched = Bun.spawnSync({
      cmd: [
        process.execPath,
        new URL("./linux-runtime-launcher.ts", import.meta.url).pathname,
        bundlePath,
        inputPath,
        answerPath,
      ],
      stderr: "pipe",
      stdout: "pipe",
    })

    expect(launched.exitCode).toBe(0)
    expect(await Bun.file(answerPath).json()).toEqual({
      success: true,
      bundlePath,
    })
  } finally {
    await rm(root, { recursive: true })
  }
})
