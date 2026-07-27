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
    // ── one pinned, deliberate divergence ────────────────────────────────
    // homes.rs forwards to the RELATIVE remote path `.tend/tend.sock` on the
    // stated assumption that it resolves against the remote home directory.
    // Measured against the container (Debian bookworm, OpenSSH 9.2) it does
    // not: sshd resolves it against `/`, the local bind still succeeds so
    // ExitOnForwardFailure never trips, and every connection through the
    // forward is closed — a home stuck on `home-daemon-unreachable` with a
    // healthy daemon behind it. The harness therefore resolves $HOME over ssh
    // and forwards to an absolute path.
    //
    // This assertion pins the divergence rather than hiding it. When homes.rs
    // stops building the relative form, this fails — which is the signal to
    // re-align the two and delete this block.
    expect(homes).toContain(":.tend/tend.sock")
    expect(shell).not.toContain(':.tend/tend.sock"')
    expect(shell).toContain('$remote_home/.tend/tend.sock"')
    expect(shell).toContain('printf "TEND_HOME=%s')
  })

  test("the health probe asks for the path daemon.rs probes", async () => {
    const daemon = await read("src-tauri/src/daemon.rs")
    const shell = executable(await read("scripts/devbox-provision.sh"))
    expect(daemon).toContain('"/v1/health"')
    expect(shell).toContain("/v1/health")
  })
})
