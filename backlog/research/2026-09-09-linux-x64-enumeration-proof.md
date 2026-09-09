# CB-02: Linux x64 source-tree enumeration proof

Status: executed bounded platform proof on Linux x64. It extends the
[first filesystem proof](2026-09-05-context-source-filesystem-proof.md) and the
[filesystem extension proof](2026-09-05-context-source-filesystem-extension-proof.md),
which enabled enumeration and creation for **macOS arm64 only**. Nothing about
`contexts.load`, publication, hosting, the SDK or the remote return path changes
here; this slice only widens the proven platform set by one pair.

## What was actually run

Host: Linux 6.18.44 x86_64, glibc 2.39 (Ubuntu 24.04), gcc 13.3.0, Bun 1.3.11,
uid 0. No dependency installation, no remote machine, no installed Tend
configuration was touched.

`tooling/verification/context-source-dirent.c` now has an explicit Linux branch
beside the existing Darwin one. Neither branch's numbers are derived from the
other: each is taken from the target's own installed headers and then confirmed
against the function that `dlsym` actually returns. The Linux branch resolves
`openat` (glibc declares it variadic) through a **fixed-arity**
`int (*)(int, const char *, int, mode_t)` cast — the same shape Bun FFI emits —
and requires that cast to create an exclusive `O_CLOEXEC` 0600 file. It then
creates a 1-byte and a 255-byte name, enumerates through `fdopendir`/`readdir`,
and requires that the name decoded from the raw record at the printed offsets
equals `d_name` for **every** record. A mismatch, a short record, a missing
`FD_CLOEXEC`, or a missing symbol exits non-zero and prints no layout.

Built with `gcc -O2 -Wall -Wextra -o dirent tooling/verification/context-source-dirent.c -ldl`
(no warnings). Its output on this machine, exit code 0:

```
dirent type offset=18 file=8 directory=4 link=10 unknown=0
{"platform":"linux","library":"libc.so.6","symbol":"readdir64","errnoSymbol":"__errno_location",
 "openAtSymbol":"openat","fixedOpenAt":true,"direntSize":280,"inodeOffset":0,"offsetOffset":8,
 "recordLengthOffset":16,"recordLengthBytes":2,"typeOffset":18,"nameOffset":19,"nameCapacity":256,
 "nameMaximum":255,"modeBytes":4,"observedRecords":5,"shortestRecordLength":24,
 "longestRecordLength":280,"O_CLOEXEC":524288,"O_DIRECTORY":65536,"O_NOFOLLOW":131072,
 "O_NONBLOCK":2048,"AT_REMOVEDIR":512,"LOCK_EX":2,"LOCK_NB":4,"LOCK_UN":8,
 "DT_DIR":4,"DT_REG":8,"DT_LNK":10}
```

(The JSON is one line in the program's output; it is wrapped here only to fit.)

The Darwin arm64 record from the extension proof is unchanged and was **not**
re-run here: record length offset 16 width 2, name offset 21, name capacity
1,024, `NAME_MAX` 255, `mode_t` 2 bytes, `__openat`, `__error`.

### What the numbers settle

- `d_reclen` is a `u16` at offset **16** on both targets. That is the only field
  position the two share, and it is still read per target rather than assumed.
- Linux x64 `struct dirent`: `d_ino` 0, `d_off` 8, `d_reclen` 16, `d_type` 18,
  `d_name` **19**, `sizeof` 280, `d_name` capacity 256. So the "Linux dirent
  layout d_reclen u16 @16, d_name @19, no d_namlen" expectation is **confirmed
  by execution**, not taken on trust.
- Record lengths are 8-byte aligned: the shortest observed record (`.`) is 24
  and the longest (a 255-byte name) is 280. The adapter's Linux record bounds
  are therefore `[20, 280]` — 20 is `d_name` + one NUL, a safe lower bound below
  the 24 the kernel actually emits; 280 is the exact maximum a 255-byte
  component can produce. A record outside that range is refused loudly as an
  invalid ABI rather than decoded or truncated.
- `mode_t` is **4 bytes** on Linux and 2 on Darwin, so the mode argument is
  `u32` here and `u16` there. Passing mode through glibc's variadic `openat` via
  the fixed-arity declaration works: the harness's exclusive 0600 close-on-exec
  creation succeeds through exactly that cast, and the daemon suite separately
  asserts 0600 files and 0700 directories after a real `createTree`.
- `dlsym(RTLD_DEFAULT, "readdir")` is the same address the header's `readdir`
  resolves to; `dladdr` names it `readdir64`. The 64-bit `struct dirent` and
  `struct dirent64` are the same layout here, so one `readdir` FFI declaration
  is correct.
- `O_CLOEXEC` 0x80000, `O_DIRECTORY` 0x10000, `O_NOFOLLOW` 0x20000,
  `O_NONBLOCK` 0x800, `AT_REMOVEDIR` 0x200 — the values already hard-coded for
  Linux in `context-source-filesystem.ts` and now in `rooted-read.ts`. Node's
  `fs.constants` on this runtime reports the same `O_DIRECTORY`/`O_NOFOLLOW`/
  `O_NONBLOCK`, so only `O_CLOEXEC` needs the literal.

## What was enabled

1. `apps/daemon/src/contexts/context-source-filesystem.ts` — the enumeration and
   creation capability is now acquired for macOS arm64 **and** Linux x64. The
   record layout is a per-platform table; the streaming symbols
   (`fdopendir`/`readdir`/`closedir`) come from `libc.so.6` on Linux and
   `libSystem.B.dylib` on Darwin. Darwin still acquires Apple's fixed-arity
   `__openat`; Linux uses the already-declared fixed-arity `openat`. Read, open
   and no-clobber rename remain available on every platform, as before.
2. `examples/file-authoring/rooted-read.ts` — the copy-owned helper now
   `dlopen`s `libc.so.6` on Linux with the same surface
   (`openat`/`renameat`/`unlinkat`/`flock`/`fdopendir`/`readdir`/`closedir`),
   swapping `__error` for `__errno_location` and Apple's `__openat` for the
   fixed-arity `openat`. `O_CLOEXEC` and the record offsets are per target.
   **The Darwin path is behaviourally unchanged**: same library, same symbols,
   same flags, same offsets, same order of operations.
3. One shared predicate, `isVerifiedPlatform`, is exported from `rooted-read.ts`
   and used by the pairing backend and the example/acceptance guards, so a
   future third target is enabled in one place. The daemon keeps its own
   equivalent constant because it must not import from `examples/`
   (`bun run check-deps` enforces that boundary).

**linux-arm64 and every other pair stay refused**, with one message per owner:
`Source tree enumeration is unverified on this platform; only macOS arm64 and
Linux x64 are supported.` in the daemon, and `Unsupported platform: verified
Darwin arm64 and Linux x64 only` in the example helper. No neighbouring
architecture is inferred from a proven one.

## Adversarial coverage added

In `apps/daemon/src/contexts/context-source-filesystem.test.ts`:

- **255-byte components round-trip; 256 is refused twice.** A tree whose
  directory name is 255 bytes and whose file name is 255 bytes is created,
  enumerated and removed, and the decoded names are byte-exact — this is the
  case where the Linux record is at its 280-byte maximum and the read is clamped
  to the 256-byte `d_name` capacity. A 256-byte component is refused by the
  adapter's own component rule *and* by the kernel (`ENAMETOOLONG`), so no such
  record can exist to be decoded.
- **Unsupported entry kinds and spellings.** A symlink pointing at a *real*
  directory (not just a dangling one) is refused rather than walked, and the
  target's contents are untouched; a FIFO is refused as a special file; and
  `a b.ts`, `café.ts`, `.hidden.ts`, `value.ts.bak` and `node_modules` are each
  refused during enumeration before any content is read.
- **>8,192 entries.** A directory with exactly 8,192 entries is enumerable (the
  file/byte bound decides); at 8,193 the entry bound refuses first, so a flood
  cannot be walked into the content limits.
- **An unverified pair still refuses.** With `process.arch` temporarily set to
  `arm64` on this Linux host, a real adapter is constructed and
  `inspectTree`/`createTree`/`adoptTree`/`removeOwnedTree` all throw the single
  refusal message, while `readFile`, `openDirectory` and `renameAbsent` keep
  working and actually move a file.

In `examples/file-authoring/file-authoring.test.ts`:

- The verified set is asserted directly — `darwin-arm64` and `linux-x64` only;
  `linux-arm64`, `darwin-x64`, `win32-x64`, `freebsd-x64` and `linux-ia32` are
  all unverified — so the predicate is proved on whichever platform runs it.
- The 255-byte file and 254-byte-plus-prefix directory are listed and read
  through the real helper, exercising the maximum-length record end to end.

The pre-existing listing test (unicode, hidden, symlink, non-regular kinds, the
500-entry and 32 KiB bounds, 200-byte names) now executes on Linux unchanged and
passes, including `d_type` classification from offset 18.

## Suite movement on this machine

| Suite | Before | After |
| --- | --- | --- |
| `context-source-filesystem.test.ts` | 6 pass, 42 fail (48) | **52 pass, 0 fail** (52; +4 new tests) |
| `context-source-snapshot.test.ts` | not measured separately | 8 pass, 0 fail |
| `context-load.test.ts` | 2 pass, 40 fail (42) | **42 pass, 0 fail** |
| `context-source-journal.test.ts` | 10 pass, 59 fail (69) | **69 pass, 0 fail** |
| `context-source-generation.test.ts` | 27 pass, 41 fail (68) | **68 pass, 0 fail** |
| `context-hosting.test.ts` | 98 pass, 0 fail | 98 pass, 0 fail |
| `install-context-types.test.ts` | 6 pass (needs `--timeout`) | 6 pass (needs `--timeout`) |
| `bun test examples/file-authoring` | 3 pass, 27 skip (30) | **28 pass, 4 skip, 0 fail** (32) |
| `bun test examples/contexts/pairing` | 34 pass, 3 skip (37) | **37 pass, 0 fail** |
| acceptance `worker-context-continuation` | 9 pass, 8 fail (17) | **17 pass, 0 fail** |
| acceptance `remote-source-publication` | 0 pass, 1 fail (1) | **1 pass, 0 fail** |
| acceptance `pairing` | 0 pass, 1 skip | **1 pass, 1 fail** (see below) |
| acceptance `file-authoring` | 0 pass, 1 skip | **1 pass, 1 fail** (see below) |
| `bun run check-types` | pass | pass |
| `bun run check-deps` | pass, 324 modules | pass, 324 modules |

## What is still red here, and why

None of these are enumeration failures; each is named with its cause.

1. **`tests/acceptance/pairing.test.ts` — "two real editors complete independent
   versions through one TypeScript owner"**, and **`tests/acceptance/file-authoring.test.ts`
   — "real TS and TSX completions become revision-checked saved excerpts"**.
   Both fail in setup with *"Existing Node and TypeScript language server are
   required; no installation is performed"*. `typescript-language-server` is not
   on this machine's `PATH` and the suite deliberately refuses to install it
   (`examples/file-authoring/README.md`). This is an **environment gap, not a
   Linux behaviour difference**: the identical failure occurs on a Mac without
   that executable. The tests were not weakened to skip, so the missing
   prerequisite stays visible. The non-LSP test in each file — the one that
   actually drives the file ABI through real daemon RPC — passes on Linux.
2. **`context-discovery.test.ts` — "an unreadable root is a loud failure, never
   an empty board"**. `chmod 000` does not deny **uid 0**, so the discovery read
   succeeds and the expected rejection never happens. Pre-existing and unrelated
   to this slice — `context-discovery.ts` is untouched — and it is an
   environment property (running as root), not a Linux kernel difference.
3. **`install-context-types.test.ts`** passes 6/6 but only with an explicit
   `--timeout`; at Bun's 5-second default its `beforeAll` (a real TypeScript
   program over the installed tsconfig) times out on this machine. Slowness,
   not behaviour.
4. **Three `typescript-completion.test.ts` process-group tests stay Darwin-only**
   and are *deliberately not* moved to the verified-platform predicate, because
   they test detached process-group retirement rather than the file ABI, and
   Linux differs twice:
   - `kill(-pgid, 0)` against a **zombie-only** group returns `ESRCH` on Linux,
     never `EPERM`. The two EPERM tests build a fixture that waits for `EPERM`
     and so cannot even be constructed here.
   - After `SIGKILL`, a group stays *present* until its reaper collects the
     zombies. Measured on this host: a SIGKILLed grandchild reparented to PID 1
     stayed `Z` for roughly **1.25–1.5 s** before the container's init reaped it,
     against `retireProcessGroup`'s 2 s budget measured from *before* its 500 ms
     SIGTERM wait — about 1.5 s of headroom. It therefore fails intermittently
     under load with "TypeScript descendants did not exit".
   This is a real Linux behaviour difference in `retireProcessGroup`'s timing
   assumption, not a defect introduced here, and it is an **open question**: the
   helper is Darwin-tuned and needs its own proof (and probably a reap-aware
   waiting rule) before a Linux devbox can be trusted to retire an LSP process
   group. The three LSP fault-fixture tests in the same file *do* use the file
   ABI and now run on Linux.

## Explicitly not established

This proof is one platform pair, not a portability claim. `renameat2`'s
`RENAME_NOREPLACE`/`RENAME_EXCHANGE` are exercised here on this machine's
filesystem only; a filesystem that refuses them still refuses the operation with
no fallback, by design. Linux arm64 remains unproven and refused. Nothing about
publication, hosting, activation, the SDK surface, or the remote return path is
changed, and the concurrency limitation recorded in the extension proof — that
identity checks around `unlinkat` are guarded observations, not inode-CAS —
is unchanged.
