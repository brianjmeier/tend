import { describe, expect, test } from "bun:test"

import { GLIBC_LOADER_VERSION_AWK } from "./machine-provisioner"

const parseGlibcLoaderBanner = (banner: string) =>
  Bun.spawnSync({
    cmd: [
      "/bin/sh",
      "-c",
      'printf %s "$1" | exec "$2" "$3"',
      "tend-test-glibc-loader-banner",
      banner,
      Bun.which("awk") ?? "awk",
      GLIBC_LOADER_VERSION_AWK,
    ],
    env: { ...process.env, LC_ALL: "C" },
    stdout: "pipe",
    stderr: "pipe",
  })

describe("remote glibc loader compatibility", () => {
  test.each([
    "ld.so (GNU libc) stable release version 2.25.\nCopyright notice\n",
    "ld.so (Ubuntu GLIBC 2.39-0ubuntu8) stable release version 2.39.\n",
    "ld.so (GNU libc) stable release version 10.0.\n",
  ])("accepts a supported exact bounded loader banner: %s", (banner) => {
    const parsed = parseGlibcLoaderBanner(banner)

    expect({
      exitCode: parsed.exitCode,
      stderr: new TextDecoder().decode(parsed.stderr),
    }).toEqual({ exitCode: 0, stderr: "" })
  })

  test.each([
    "ld.so (GNU libc) stable release version 2.24.\n",
    "ld.so (GNU libc) stable release version 2.25. trailing\n",
    "not the loader version 99.99\n",
    "ld.so\tstable release version 2.25.\n",
    "ld.so stable release version 02.25.\n",
    `ld.so stable release version ${"9".repeat(33)}.0.\n`,
    `ld.so stable release version 2.25.\n${"x".repeat(4096)}`,
  ])("refuses a malformed or unsupported loader banner", (banner) => {
    expect(parseGlibcLoaderBanner(banner).exitCode).not.toBe(0)
  })
})
