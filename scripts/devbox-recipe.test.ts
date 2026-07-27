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

/* Comments stripped, because this file compares *recipes* and a recipe lives in
   code. The original tunnel-path pin matched the raw Rust source and stayed
   green through the very fix it existed to catch, satisfied by a doc comment
   quoting the string it was pinning. Anything that reads a source file for a
   constant has to read the code, or it is checking that somebody once wrote
   the words down. */
const rustCode = (source: string): string =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .filter((line) => !/^\s*\/\//.test(line))
    .join("\n")

const shellCode = (source: string): string =>
  source
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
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
    const shell = await read("scripts/devbox-provision.sh")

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
    const shell = await read("scripts/devbox-provision.sh")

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
    const shell = await read("scripts/devbox-provision.sh")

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
    // ── the divergence, now closed ───────────────────────────────────────
    // This block used to pin a deliberate disagreement: homes.rs forwarded to
    // the RELATIVE `.tend/tend.sock`, on the phase-1 brief's stated assumption
    // that it resolves against the remote home directory. Measured against this
    // container (Debian bookworm, OpenSSH 9.2) it does not — sshd resolves a
    // relative remote socket path against `/`. The local bind still succeeds so
    // ExitOnForwardFailure never trips, every connection through the forward is
    // closed, and the home sits on `home-daemon-unreachable` with a perfectly
    // healthy daemon behind it.
    //
    // homes.rs now resolves $HOME over ssh and forwards absolutely, exactly as
    // the shell does, so the two agree and the pin becomes an equality.
    //
    // WHY THIS READS CODE AND NOT PROSE: the original pin was
    // `expect(homes).toContain(":.tend/tend.sock")` against the raw file, and
    // when homes.rs was fixed it **stayed green** — satisfied by a single line
    // of the doc comment that explains why the relative form is wrong. A
    // tripwire a comment can disarm is not a tripwire. Comments come out first
    // now, on both sides.
    expect(rustCode(homes)).not.toContain(":.tend/tend.sock")
    expect(shellCode(shell)).not.toContain(":.tend/tend.sock")
    // Both sides build the same absolute path, each from a $HOME it asked the
    // host for rather than guessed.
    expect(rustCode(homes)).toContain('"{}:{}/.tend/tend.sock"')
    expect(shellCode(shell)).toContain('-L "$SOCKET:$remote_home/.tend/tend.sock"')
    // Both resolve $HOME over a NON-login ssh, and that is load-bearing rather
    // than incidental: this container's login profile prints `[profile] nvm
    // loaded` on stdout, and the shell's original login-shell resolve returned
    // the banner *and* the path, so the forward became `<banner>/.tend/tend.sock`
    // and the harness's own tunnel stage failed. A non-login shell runs no
    // profile. Each side additionally takes the last non-empty line, because the
    // next host's rc may print from somewhere this one does not.
    expect(rustCode(homes)).toContain('"echo", "\\"$HOME\\""')
    expect(rustCode(homes)).toContain(".rev()")
    expect(shellCode(shell)).toContain("remote echo '\"$HOME\"'")
    expect(shellCode(shell)).toContain("tail -1")
    expect(shellCode(shell)).not.toContain("login_shell 'printf %s")
  })

  test("the health probe asks for the path daemon.rs probes", async () => {
    const daemon = await read("src-tauri/src/daemon.rs")
    const shell = await read("scripts/devbox-provision.sh")
    expect(daemon).toContain('"/v1/health"')
    expect(shell).toContain("/v1/health")
  })
})
