ID: CONTRIB-1
Status: in-review
Type: task
Created: 2026-12-22
Project: contributing

# A fresh clone runs from the README's commands alone, and contributing takes as few steps as possible

**Why**: a newcomer who follows the README today does not get a running Tend.

What happens from a fresh clone of main at `18b746db`:

- **On a Mac, never.** `bun run install:local` publishes to a maintainer's
  update channel. It stops at `~/.tauri/tend.key is missing; install:local
signs the update with it`, a private key only the maintainer has. With a
  key it would go on to commit a version, tag it and push both to `origin`.
- **On Linux, one stop at a time.** The README names Bun and an agent
  program. The build also needs Rust, a C compiler, pkg-config, the
  WebKitGTK development files and ssh. The first stop reads
  `rustc --version failed in <clone>: rustc: ENOENT`. The next three are
  compiler output, after the daemon is built each time: `linker cc not
found`, then pkg-config, then `glib-2.0`.
- **Rust downloads twice.** `rustup` installs its default Rust, then the
  repository's pin downloads another one while the installer says nothing.
- **The checks need Rust too.** With only Bun, `bun run verify --changed`
  crashes with `Executable not found in $PATH: "rustc"`, only to print its
  version.
- **After the first edit** the build refuses the checkout: `The source has
changes not committed (...): commit them, or build with --dirty`.
- **An open Tend** is only noticed after the whole build, with `Quit Tend
first.`
- **There is a way to run a change without installing, and nobody is told.**
  `bun run dev` ends in a stack trace that asks for `TEND_DEV_SOCKET` and
  `TEND_DEV_CREDENTIAL`.
- The README puts CI internals, benchmarks and fixture notes between the
  clone and the first pull request.

**What**:

- `bun run dev` is the way in. It starts a daemon of the checkout's own and
  the page, with only Bun and Git, and leaves an installed Tend alone.
- `bun run install:local` builds the checkout and installs it, on Linux and
  on a Mac, uncommitted changes included. It replaces an installed Tend and
  keeps its data.
- Before it builds, it names everything missing in one answer, each with the
  command that fixes it, and asks for an open Tend to be quit.
- `bun run verify --changed main` runs with only Bun and Git.
- Publishing to the Mac's local update channel is its own command,
  `bun run publish:local`. `install:local` never commits, tags or pushes.
- The README goes from clone to a running change to a pull request. What only
  a maintainer needs is in `docs/maintaining.md`.

**How**:

- `apps/app/dev.ts` starts the daemon in `installForCheckout`'s place, which
  already gave each checkout its own folder and socket.
- `apps/install/src/needs.ts` holds what the build needs and the fix for each.
- `apps/install/src/host.ts` builds once for both systems, then places.
- `planHere` in `apps/pack/src/index.ts` lets a local install take a checkout
  with changes, and names that build `-dirty`. `bun run build` still refuses
  one unless told `--dirty`, because the release scripts build with it.

**Done when**: in a new Linux container with a systemd user session, the
README's commands alone go from a clone to a running Tend, both with
`bun run dev` and with `bun run install:local`; a bare container gets one
answer that names everything missing, and running the commands it prints is
enough; an edited checkout installs; tests cover the missing pieces, the open
app, and a Mac install that leaves git alone.

**Ref**: `README.md`; `docs/maintaining.md`; `apps/install/src`;
`apps/app/dev.ts`.
