import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join } from "node:path"

/*
 * `scripts/devbox-provision.sh` runs Settings → "Set up" without the GUI, which
 * is only useful while it runs the SAME flow. The Rust owns the recipe; the
 * shell script restates it; nothing but this file connects the two.
 *
 * That is the shape of a claim nothing checks. A copied constant that silently
 * stops matching its original is worse than no stand-in at all: the container
 * would keep reporting a healthy provision of a recipe the app no longer uses,
 * and the divergence would surface on the real devbox, once, at the worst
 * moment. So a change to the Rust recipe fails here, naming the constant.
 */

const root = join(import.meta.dir, "..")

const read = (path: string): Promise<string> =>
  readFile(join(root, path), "utf8")

/*
 * Shell source with its comment lines removed.
 *
 * Every assertion below asks whether a literal appears in the script, and a
 * comment explaining a literal contains that literal. This file passed once on
 * exactly that: the harness's `$HOME` resolution changed, and the assertion
 * pinning the old form stayed green because the new code's comment quoted the
 * old form while explaining why it had been replaced. A ratchet satisfied by
 * prose is worse than none — it reports that it is watching something it is
 * not.
 */
/*
 * The format string inside `tunnel_arguments` that composes the `-L` value,
 * with comment lines removed first so a doc comment quoting the old form
 * cannot be mistaken for the code.
 */
const tunnelForwardFormat = (homes: string): string => {
  const from = homes.indexOf("pub(crate) fn tunnel_arguments")
  if (from < 0) throw new Error("homes.rs no longer defines tunnel_arguments")
  const body = homes.slice(from, homes.indexOf("\nfn ", from))
  const code = body
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n")
  const literal = /"([^"\n]*\.tend\/tend\.sock)"/.exec(code)?.[1]
  if (literal === undefined) {
    throw new Error("tunnel_arguments no longer composes a .tend/tend.sock path")
  }
  return literal
}

const executable = (source: string): string =>
  source
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n")

// The literal between the first pair of double quotes on a `const NAME: &str =`
// line, un-escaped back to what Rust actually holds.
const rustStringConstant = (source: string, name: string): string => {
  const line = source
    .split("\n")
    .find((candidate) => candidate.includes(`${name}: &str =`))
  if (line === undefined) {
    throw new Error(`provision.rs no longer defines ${name}`)
  }
  const literal = /=\s*"((?:[^"\\]|\\.)*)"\s*;/.exec(line)?.[1]
  if (literal === undefined) {
    throw new Error(`${name} is no longer a plain string literal`)
  }
  return literal.replace(/\\(.)/g, "$1")
}

// The value assigned to a shell variable, from a single-quoted assignment.
const shellSingleQuoted = (source: string, name: string): string => {
  const match = new RegExp(`^${name}='([^']*)'$`, "m").exec(source)
  if (match?.[1] === undefined) {
    throw new Error(`devbox-provision.sh no longer sets ${name}`)
  }
  return match[1]
}

describe("the containerized devbox runs the app's own provisioning recipe", () => {
  test("every remote script matches src-tauri/src/provision.rs verbatim", async () => {
    const rust = await read("src-tauri/src/provision.rs")
    const shell = executable(await read("scripts/devbox-provision.sh"))

    for (const name of [
      "CREATE_ROOT_SCRIPT",
      "PUSH_BINARY_SCRIPT",
      "START_DAEMON_SCRIPT",
    ]) {
      expect({ name, script: shellSingleQuoted(shell, name) }).toEqual({
        name,
        script: rustStringConstant(rust, name),
      })
    }
  })

  test("the arch mapping covers exactly the unames the Rust accepts", async () => {
    const rust = await read("src-tauri/src/provision.rs")
    const shell = executable(await read("scripts/devbox-provision.sh"))

    // Every uname the Rust maps must be a case the shell also maps, to the
    // same triple. A new supported architecture that only lands in one of them
    // is the drift this catches.
    const pairs = [
      ...rust.matchAll(/"(Linux [a-z0-9_]+)"(?:\s*\|\s*"(Linux [a-z0-9_]+)")?\s*=>\s*Ok\("([a-z0-9_-]+)"\)/g),
    ].flatMap((match) => {
      const triple = match[3]!
      return [match[1], match[2]]
        .filter((uname): uname is string => uname !== undefined)
        .map((uname) => ({ uname, triple }))
    })

    expect(pairs.length).toBeGreaterThanOrEqual(3)
    for (const { uname, triple } of pairs) {
      expect({ uname, mapped: shell.includes(`"${uname}"`) }).toEqual({
        uname,
        mapped: true,
      })
      expect({ triple, mapped: shell.includes(`"${triple}"`) }).toEqual({
        triple,
        mapped: true,
      })
    }
    // …and it has to compose the file name the way daemon_binary_name does.
    expect(rust).toContain('format!("tend-daemon-{triple}")')
    expect(shell).toContain("tend-daemon-$triple")
  })

  test("the tunnel carries the same ssh options homes.rs builds", async () => {
    const homes = await read("src-tauri/src/homes.rs")
    const shell = executable(await read("scripts/devbox-provision.sh"))
    // The Rust asks for $HOME somewhere in the home-resolution path; which file
    // owns that script is cap's business, so accept either.
    const rustAsksForHome = [
      await read("src-tauri/src/homes.rs"),
      await read("src-tauri/src/provision.rs"),
    ].some((source) => executable(source).includes("$HOME"))

    // The options are what make the tunnel behave the way the ensure loop
    // expects — ExitOnForwardFailure so a dead forward is a dead process,
    // StreamLocalBindUnlink so a stale socket does not block the bind.
    for (const option of [
      "ExitOnForwardFailure=yes",
      "ServerAliveInterval=15",
      "ServerAliveCountMax=2",
      "StreamLocalBindUnlink=yes",
    ]) {
      expect({ option, inRust: homes.includes(option) }).toEqual({
        option,
        inRust: true,
      })
      expect({ option, inShell: shell.includes(option) }).toEqual({
        option,
        inShell: true,
      })
    }
    // ── the forward itself: both sides absolute, and both must ask ─────────
    //
    // This assertion used to be `homes.includes(":.tend/tend.sock")` — a
    // substring match over the whole file. It could not tell code from
    // commentary, so when the relative-path bug was fixed the guard stayed
    // GREEN, satisfied by the doc comment the fix added *explaining the bug*.
    // The better the next person documents a defect, the more securely a
    // text-matching guard reports that the defect is gone.
    //
    // So it reads the format string that actually composes the `-L` value, and
    // asks the one question that matters: is what follows the colon
    // interpolated, or is it a bare relative path? A comment cannot answer
    // that, because a comment is not the format string.
    const forwardFormat = tunnelForwardFormat(homes)
    expect({ format: forwardFormat, interpolatedAfterColon: /:\{/.test(forwardFormat) })
      .toEqual({ format: forwardFormat, interpolatedAfterColon: true })
    expect(forwardFormat).toContain("/.tend/tend.sock")

    // The shell side composes the same path from the same answer.
    expect(shell).toContain('$remote_home/.tend/tend.sock"')
    expect(shell).not.toMatch(/-L "\$SOCKET:\.tend/)

    // And both ask the far side rather than guessing — that is the whole fix.
    expect(homes.includes('$HOME') || rustAsksForHome).toBe(true)
    expect(shell).toContain('"$HOME"')
  })

  test("the health probe asks for the path daemon.rs probes", async () => {
    const daemon = await read("src-tauri/src/daemon.rs")
    const shell = executable(await read("scripts/devbox-provision.sh"))
    expect(daemon).toContain('"/v1/health"')
    expect(shell).toContain("/v1/health")
  })
})
