import { createHash } from "node:crypto"
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "bun:test"

import { INSPECT_LONE_PREVIOUS_BUILD, RECOVER_TRANSACTION_STATE } from "./provision-transaction-recovery"
import {
  CLEAR_ORPHAN_PREVIOUS_BUILDS,
  CLEAR_PERSISTENT_CANDIDATE_START,
  decodePersistentActiveCustody,
  INSPECT_PERSISTENT_ACTIVE_CUSTODY,
  MARK_PERSISTENT_CANDIDATE_START,
  persistentStartIntentLine,
} from "./persistent-active-custody"
import { deriveArtifactGeneration, LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES } from "./artifact-generation"

const writeGeneration = async (
  directory: string,
  label: string,
): Promise<void> => {
  const runtime = `runtime-${label}\n`
  const bundle = `daemon-${label}\n`
  const runtimeDigest = createHash("sha256").update(runtime).digest("hex")
  const bundleDigest = createHash("sha256").update(bundle).digest("hex")
  await mkdir(directory, { mode: 0o700 })
  await Promise.all([
    writeFile(join(directory, "runtime"), runtime, { mode: 0o700 }),
    writeFile(join(directory, "daemon.mjs"), bundle, { mode: 0o600 }),
    writeFile(
      join(directory, "manifest"),
      `runtime ${runtimeDigest}\ndaemon ${bundleDigest}\n`,
      { mode: 0o600 },
    ),
  ])
}

const generationBytes = (directory: string): Promise<readonly Buffer[]> =>
  Promise.all(
    ["runtime", "daemon.mjs", "manifest"].map((name) =>
      readFile(join(directory, name)),
    ),
  )

const generationIdentity = async (directory: string) => {
  const [runtime, bundle] = await Promise.all([
    readFile(join(directory, "runtime")),
    readFile(join(directory, "daemon.mjs")),
  ])
  return {
    runtimeDigest: createHash("sha256").update(runtime).digest("hex"),
    runtimeBytes: runtime.byteLength,
    bundleDigest: createHash("sha256").update(bundle).digest("hex"),
    bundleBytes: bundle.byteLength,
  }
}

const directorySnapshot = async (
  directory: string,
): Promise<readonly (readonly [string, Buffer])[]> =>
  Promise.all(
    (await readdir(directory)).sort().map(
      async (name) => [name, await readFile(join(directory, name))] as const,
    ),
  )

const exists = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false
      throw error
    },
  )

const gnuImage = process.env.TEND_GNU_FILESYSTEM_IMAGE ?? process.env.TEND_LINUX_SHELL_IMAGE
const hasGnuFixture = process.platform === "linux" || gnuImage !== undefined
const shellQuote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`
const recoveryFixture = (body: string): string => `
set -eu
root=$(mktemp -d /tmp/tend-recovery-probe-XXXXXX)
trap 'rm -rf -- "$root"' EXIT
chmod 700 "$root"
expected_uid=$(id -u)
gate="$root/provision.gate"
touch "$gate"
chmod 600 "$gate"
active="$root/active"
previous="$root/active.previous-${"a".repeat(16)}"
incoming="$root/active.incoming-${"b".repeat(16)}"
generation() {
  directory=$1
  label=$2
  mkdir -m700 "$directory"
  printf 'runtime-%s\\n' "$label" > "$directory/runtime"
  printf 'daemon-%s\\n' "$label" > "$directory/daemon.mjs"
  chmod 700 "$directory/runtime"
  chmod 600 "$directory/daemon.mjs"
  runtime_digest=$(sha256sum "$directory/runtime"); runtime_digest=\${runtime_digest%% *}
  daemon_digest=$(sha256sum "$directory/daemon.mjs"); daemon_digest=\${daemon_digest%% *}
  printf 'runtime %s\\ndaemon %s\\n' "$runtime_digest" "$daemon_digest" > "$directory/manifest"
  chmod 600 "$directory/manifest"
}
probe() {
  printf '// probe-%s\\n' "$2" > "$1/phone-probe.mjs"
  chmod 600 "$1/phone-probe.mjs"
}
snapshot() {
  find "$root" -printf '%P %y %m %U %n %s %D %i %T@ %C@ %l\\n' | sort
  find "$root" -type f -print | sort | while IFS= read -r file; do
    if [ -r "$file" ]; then sha256sum "$file"; fi
  done
}
recover() {
  /bin/sh -c ${shellQuote(RECOVER_TRANSACTION_STATE)} tend-recovery-probe "$root" "$expected_uid" unused-holder "$gate" "$1"
}
record() {
  printf '%s\\n' "$1" > "$root/previous-build-${"a".repeat(16)}"
  chmod 600 "$root/previous-build-${"a".repeat(16)}"
}
orphans() {
  /bin/sh -c ${shellQuote(CLEAR_ORPHAN_PREVIOUS_BUILDS)} tend-previous-build-orphans "$root" "$expected_uid"
}
${body}
`

const runGnuFixture = async (source: string) => {
  const argv = gnuImage === undefined ? ["/bin/sh", "-s"] : [
    "docker", "run", "--rm", "-i", "--pull=never", "--network=none", "--read-only",
    "--memory=256m", "--cpus=1", "--cap-drop=ALL", "--cap-add=CHOWN", "--user=0:0",
    "--tmpfs", "/tmp:rw,exec,mode=1777", "--entrypoint", "/bin/sh", gnuImage, "-s",
  ]
  const child = Bun.spawn(argv, { stdin: new Blob([source]), stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
  ])
  return { exitCode, stdout, stderr }
}

test.skipIf(!hasGnuFixture).each([
  { activeProbe: true, previousProbe: true },
  { activeProbe: true, previousProbe: false },
  { activeProbe: false, previousProbe: true },
])("real GNU recovery preserves started active and predecessor with optional probes %o", async ({ activeProbe, previousProbe }) => {
  const identity = (label: string) => {
    const runtime = `runtime-${label}\n`
    const bundle = `daemon-${label}\n`
    return { runtimeDigest: createHash("sha256").update(runtime).digest("hex"), runtimeBytes: Buffer.byteLength(runtime),
      bundleDigest: createHash("sha256").update(bundle).digest("hex"), bundleBytes: Buffer.byteLength(bundle) }
  }
  const current = identity("current")
  const intent = persistentStartIntentLine({ buildId: "0.0.1-alpha.71",
    generation: deriveArtifactGeneration(current.runtimeDigest, current.bundleDigest), candidateIdentity: current,
    previous: { path: `/fixture/active.previous-${"a".repeat(16)}`, identity: identity("previous") }, unit: { kind: "unchanged" } })
  const result = await runGnuFixture(recoveryFixture(`
generation "$active" current
generation "$previous" previous
${activeProbe ? 'probe "$active" current' : ""}
${previousProbe ? 'probe "$previous" previous' : ""}
printf '%s\\n' ${shellQuote(intent)} > "$root/active.start-intent"
chmod 600 "$root/active.start-intent"
before=$(snapshot)
[ "$(recover skip)" = valid ]
[ "$before" = "$(snapshot)" ]
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(!hasGnuFixture)("real GNU recovery restores predecessor manifest and keeps its optional probe inode", async () => {
  const result = await runGnuFixture(recoveryFixture(`
generation "$previous" previous
generation "$incoming" disposable
probe "$previous" previous
probe "$incoming" disposable
mv "$previous/manifest" "$previous/manifest.incoming"
record 0.1.7
probe_before=$(stat -c '%d %i %u %a %h %s %y %z' "$previous/phone-probe.mjs")
manifest_before=$(cat "$previous/manifest.incoming")
[ "$(recover restore:active.previous-${"a".repeat(16)}:0.1.7)" = valid ]
[ ! -e "$previous" ]
[ ! -e "$incoming" ]
[ ! -e "$active/manifest.incoming" ]
[ "$manifest_before" = "$(cat "$active/manifest")" ]
[ "$probe_before" = "$(stat -c '%d %i %u %a %h %s %y %z' "$active/phone-probe.mjs")" ]
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(!hasGnuFixture)("real GNU recovery leaves the promoted predecessor's record for orphan clearing", async () => {
  const result = await runGnuFixture(recoveryFixture(`
generation "$previous" previous
generation "$incoming" disposable
mv "$previous/manifest" "$previous/manifest.incoming"
record 0.1.7
[ "$(recover restore:active.previous-${"a".repeat(16)}:0.1.7)" = valid ]
[ ! -e "$previous" ]
[ -e "$root/previous-build-${"a".repeat(16)}" ]
[ "$(orphans)" = previous-build-orphans-cleared-v1 ]
[ ! -e "$root/previous-build-${"a".repeat(16)}" ]
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(!hasGnuFixture).each([
  { argument: "skip", outcome: "missing", promoted: false },
  { argument: `restore:active.previous-${"a".repeat(16)}:0.0.1-alpha.94`, outcome: "missing", promoted: false },
  { argument: `restore:active.previous-${"a".repeat(16)}:0.0.1-alpha.93`, outcome: "valid", promoted: true },
])("real GNU recovery restores a lone predecessor only with a recorded build the Mac allowed %o", async ({ argument, outcome, promoted }) => {
  const result = await runGnuFixture(recoveryFixture(`
generation "$previous" previous
record 0.0.1-alpha.93
[ "$(recover ${argument})" = ${outcome} ]
[ ! -e "$previous" ]
[ ! -e "$incoming" ]
${promoted ? '[ -e "$active" ]' : '[ ! -e "$active" ]'}
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(!hasGnuFixture)("real GNU recovery prefers incoming over a refused predecessor", async () => {
  const result = await runGnuFixture(recoveryFixture(`
generation "$previous" previous
generation "$incoming" candidate
incoming_before=$(sha256sum "$incoming/daemon.mjs" | cut -d' ' -f1)
[ "$(recover skip)" = valid ]
[ ! -e "$previous" ]
[ ! -e "$incoming" ]
[ "$incoming_before" = "$(sha256sum "$active/daemon.mjs" | cut -d' ' -f1)" ]
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(!hasGnuFixture)("the lone-previous inspect reports what recovery will see", async () => {
  const result = await runGnuFixture(recoveryFixture(`
inspect() {
  /bin/sh -c ${shellQuote(INSPECT_LONE_PREVIOUS_BUILD)} tend-recovery-previous-inspect "$root" "$expected_uid"
}
generation "$active" current
[ "$(inspect)" = active-present ]
rm -rf "$active"
[ "$(inspect)" = no-previous ]
generation "$previous" previous
[ "$(inspect)" = "lone-previous active.previous-${"a".repeat(16)} none" ]
record 0.0.1-alpha.93
[ "$(inspect)" = "lone-previous active.previous-${"a".repeat(16)} 0.0.1-alpha.93" ]
chmod 644 "$root/previous-build-${"a".repeat(16)}"
if inspect; then exit 90; fi
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(!hasGnuFixture)("real GNU recovery normalizes only active manifest with five-entry optional probe custody", async () => {
  const result = await runGnuFixture(recoveryFixture(`
generation "$active" current
generation "$previous" previous
probe "$active" current
probe "$previous" previous
cp "$active/manifest" "$active/manifest.incoming"
cp "$previous/manifest" "$previous/manifest.incoming"
chmod 600 "$active/manifest.incoming" "$previous/manifest.incoming"
previous_before=$(find "$previous" -printf '%P %y %m %U %n %s %D %i %T@ %C@\\n' | sort)
probe_before=$(stat -c '%d %i %u %a %h %s %y %z' "$active/phone-probe.mjs")
[ "$(recover skip)" = valid ]
[ ! -e "$active/manifest.incoming" ]
[ -e "$previous/manifest.incoming" ]
[ "$previous_before" = "$(find "$previous" -printf '%P %y %m %U %n %s %D %i %T@ %C@\\n' | sort)" ]
[ "$probe_before" = "$(stat -c '%d %i %u %a %h %s %y %z' "$active/phone-probe.mjs")" ]
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(!hasGnuFixture)("real GNU recovery removes safe abandoned probe with its generation and retains live probes", async () => {
  const result = await runGnuFixture(recoveryFixture(`
generation "$active" current
generation "$previous" previous
generation "$incoming" abandoned
probe "$active" current
probe "$previous" previous
probe "$incoming" abandoned
active_before=$(find "$active" -printf '%P %y %m %U %n %s %D %i %T@ %C@\\n' | sort)
previous_before=$(find "$previous" -printf '%P %y %m %U %n %s %D %i %T@ %C@\\n' | sort)
[ "$(recover skip)" = valid ]
[ ! -e "$incoming" ]
[ "$active_before" = "$(find "$active" -printf '%P %y %m %U %n %s %D %i %T@ %C@\\n' | sort)" ]
[ "$previous_before" = "$(find "$previous" -printf '%P %y %m %U %n %s %D %i %T@ %C@\\n' | sort)" ]
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

const maliciousProbes = [
  { kind: "symlink", command: 'rm "$target/phone-probe.mjs"; ln -s "$active/runtime" "$target/phone-probe.mjs"' },
  { kind: "hardlink", command: 'ln "$target/phone-probe.mjs" "$root/probe-alias"' },
  { kind: "mode", command: 'chmod 644 "$target/phone-probe.mjs"' },
  { kind: "empty", command: ': > "$target/phone-probe.mjs"' },
  { kind: "oversize", command: `truncate -s ${LINUX_PHONE_PROBE_BUNDLE_MAX_BYTES + 1} "$target/phone-probe.mjs"` },
  { kind: "directory", command: 'rm "$target/phone-probe.mjs"; mkdir "$target/phone-probe.mjs"' },
  { kind: "extra", command: 'printf unexpected > "$target/extra"' },
  { kind: "foreign", command: 'chown 1 "$target/phone-probe.mjs"' },
] as const

for (const location of ["active", "previous", "incoming"] as const) {
  for (const { kind, command } of maliciousProbes) {
    test.skipIf(!hasGnuFixture || (kind === "foreign" && gnuImage === undefined && process.getuid?.() !== 0))(
      `real GNU recovery refuses ${location} ${kind} probe before any cleanup mutation`, async () => {
        const result = await runGnuFixture(recoveryFixture(`
generation "$active" current
generation "$previous" previous
generation "$incoming" disposable
target="$${location}"
probe "$target" malicious
${command}
owner="$root/provision.owner-${"c".repeat(32)}"
touch "$owner"
chmod 600 "$owner"
before=$(snapshot)
if recover skip; then exit 90; fi
[ "$before" = "$(snapshot)" ]
`))
        expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
      }, 30_000,
    )
  }
}

test.skipIf(!hasGnuFixture).each([
  { location: "active", change: "replacement", present: true },
  { location: "incoming", change: "replacement", present: true },
  { location: "incoming", change: "appearance", present: false },
  { location: "active", change: "disappearance", present: true },
])("real GNU recovery pins optional probe before later inventory %o", async ({ location, change, present }) => {
  const mutation = change === "replacement"
    ? 'cp "$TEND_FIXTURE_PROBE" "$TEND_FIXTURE_BIN/replacement"; chmod 600 "$TEND_FIXTURE_BIN/replacement"; mv -T "$TEND_FIXTURE_BIN/replacement" "$TEND_FIXTURE_PROBE"'
    : change === "appearance"
      ? 'printf "// appeared\\n" > "$TEND_FIXTURE_PROBE"; chmod 600 "$TEND_FIXTURE_PROBE"'
      : 'rm "$TEND_FIXTURE_PROBE"'
  const result = await runGnuFixture(recoveryFixture(`
generation "$active" current
generation "$incoming" disposable
target="$${location}"
${present ? 'probe "$target" initial' : ""}
owner="$root/provision.owner-${"c".repeat(32)}"
touch "$owner"
chmod 600 "$owner"
cp "$active/manifest" "$active/manifest.incoming"
chmod 600 "$active/manifest.incoming"
manifest_before=$(sha256sum "$active/manifest" "$active/manifest.incoming")
aux_bin=$(mktemp -d /tmp/tend-recovery-find-XXXXXX)
trap 'rm -rf -- "$root" "$aux_bin"' EXIT
export TEND_FIXTURE_ROOT="$root" TEND_FIXTURE_BIN="$aux_bin" TEND_FIXTURE_PROBE="$target/phone-probe.mjs"
cat > "$aux_bin/find" <<'TEND_FIND'
#!/bin/sh
if [ "$1" = "$TEND_FIXTURE_ROOT" ]; then
  count=0
  if [ -e "$TEND_FIXTURE_BIN/count" ]; then count=$(cat "$TEND_FIXTURE_BIN/count"); fi
  count=$((count + 1))
  printf '%s\\n' "$count" > "$TEND_FIXTURE_BIN/count"
  if [ "$count" = 3 ]; then
    ${mutation}
    touch "$TEND_FIXTURE_BIN/triggered"
  fi
fi
exec /usr/bin/find "$@"
TEND_FIND
chmod 700 "$aux_bin/find"
if PATH="$aux_bin:$PATH" recover skip; then exit 90; fi
[ -e "$aux_bin/triggered" ]
[ -e "$owner" ]
[ -d "$incoming" ]
[ "$manifest_before" = "$(sha256sum "$active/manifest" "$active/manifest.incoming")" ]
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(!hasGnuFixture)("real GNU recovery rechecks probe before artifact-stage deletion", async () => {
  const result = await runGnuFixture(recoveryFixture(`
generation "$active" current
probe "$active" current
artifacts="$root/artifacts"
stage="$artifacts/bun-1.4.2-${"d".repeat(64)}.incoming-${"e".repeat(16)}"
mkdir -m700 "$artifacts" "$stage"
printf 'fixture-archive\\n' > "$stage/runtime.gz"
chmod 600 "$stage/runtime.gz"
archive_before=$(sha256sum "$stage/runtime.gz")
aux_bin=$(mktemp -d /tmp/tend-recovery-artifact-find-XXXXXX)
trap 'rm -rf -- "$root" "$aux_bin"' EXIT
export TEND_FIXTURE_ARTIFACTS="$artifacts" TEND_FIXTURE_BIN="$aux_bin" TEND_FIXTURE_PROBE="$active/phone-probe.mjs"
cat > "$aux_bin/find" <<'TEND_FIND'
#!/bin/sh
if [ "$1" = "$TEND_FIXTURE_ARTIFACTS" ]; then
  count=0
  if [ -e "$TEND_FIXTURE_BIN/count" ]; then count=$(cat "$TEND_FIXTURE_BIN/count"); fi
  count=$((count + 1))
  printf '%s\\n' "$count" > "$TEND_FIXTURE_BIN/count"
  if [ "$count" = 4 ]; then
    cp "$TEND_FIXTURE_PROBE" "$TEND_FIXTURE_BIN/replacement"
    chmod 600 "$TEND_FIXTURE_BIN/replacement"
    mv -T "$TEND_FIXTURE_BIN/replacement" "$TEND_FIXTURE_PROBE"
    touch "$TEND_FIXTURE_BIN/triggered"
  fi
fi
exec /usr/bin/find "$@"
TEND_FIND
chmod 700 "$aux_bin/find"
if PATH="$aux_bin:$PATH" recover skip; then exit 90; fi
[ -e "$aux_bin/triggered" ]
[ "$archive_before" = "$(sha256sum "$stage/runtime.gz")" ]
`))
  expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" })
}, 30_000)

test.skipIf(process.platform !== "linux").each([
  { kind: "unchanged" },
  { kind: "moving", fromDigest: "1".repeat(64), toDigest: "2".repeat(64) },
] as const)(
  "start intent binds exact candidate and source, then clears after health custody (unit %o)",
  async (unit) => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-start-intent-"))
    const uid = String(process.getuid?.() ?? 0)
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"a".repeat(16)}`)
    const marker = join(root, "active.start-intent")
    try {
      await chmod(root, 0o700)
      await Promise.all([
        writeGeneration(active, "candidate"),
        writeGeneration(previous, "predecessor"),
      ])
      const candidateIdentity = await generationIdentity(active)
      const previousIdentity = await generationIdentity(previous)
      const line = persistentStartIntentLine({
        buildId: "0.1.8",
        generation: deriveArtifactGeneration(
          candidateIdentity.runtimeDigest,
          candidateIdentity.bundleDigest,
        ),
        candidateIdentity,
        previous: { path: previous, identity: previousIdentity },
        unit,
      })
      const marked = Bun.spawnSync([
        "/bin/sh", "-c", MARK_PERSISTENT_CANDIDATE_START,
        "tend-test-start-intent", root, uid, previous, line,
      ], { stdout: "pipe", stderr: "pipe" })
      expect({ exitCode: marked.exitCode, stdout: marked.stdout.toString() })
        .toEqual({ exitCode: 0, stdout: "start-intent-v1\n" })
      expect(await readFile(marker, "utf8")).toBe(`${line}\n`)
      const inspected = Bun.spawnSync([
        "/bin/sh", "-c", INSPECT_PERSISTENT_ACTIVE_CUSTODY,
        "tend-test-start-intent-inspect", root, uid,
      ], { stdout: "pipe", stderr: "pipe" })
      expect(decodePersistentActiveCustody(root, {
        exitCode: inspected.exitCode,
        stdout: inspected.stdout.toString(),
      })).toMatchObject({
        activeIdentity: candidateIdentity,
        startIntent: { line, unit, previous: { identity: previousIdentity } },
      })

      await rm(previous, { recursive: true })
      const cleared = Bun.spawnSync([
        "/bin/sh", "-c", CLEAR_PERSISTENT_CANDIDATE_START,
        "tend-test-start-intent-clear", root, uid, line,
      ], { stdout: "pipe", stderr: "pipe" })
      expect({ exitCode: cleared.exitCode, stdout: cleared.stdout.toString() })
        .toEqual({ exitCode: 0, stdout: "start-intent-cleared-v1\n" })
      expect(await exists(marker)).toBe(false)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "recovery retains a valid predecessor until active health commits it",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-custody-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"a".repeat(16)}`)
    const incoming = join(root, `active.incoming-${"c".repeat(16)}`)

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(active, "candidate"),
        writeGeneration(previous, "predecessor"),
        writeGeneration(incoming, "unpromoted-candidate"),
      ])
      const activeBefore = await generationBytes(active)
      const previousBefore = await generationBytes(previous)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-custody",
          root,
          uid,
          "unused-holder-script",
          gate,
          "skip",
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await generationBytes(active)).toEqual(activeBefore)
      expect(await generationBytes(previous)).toEqual(previousBefore)
      expect({
        validPrevious: await exists(previous),
        incoming: await exists(incoming),
      }).toEqual({
        validPrevious: true,
        incoming: false,
      })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "retaining a recoverable predecessor never normalizes its temporary manifest",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-readonly-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"b".repeat(16)}`)

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(active, "candidate"),
        writeGeneration(previous, "predecessor"),
      ])
      await rename(
        join(previous, "manifest"),
        join(previous, "manifest.incoming"),
      )
      const previousBefore = await directorySnapshot(previous)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-readonly",
          root,
          uid,
          "unused-holder-script",
          gate,
          "skip",
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await directorySnapshot(previous)).toEqual(previousBefore)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "start intent refuses predecessor promotion when active is missing",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-intent-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const previous = join(root, `active.previous-${"d".repeat(16)}`)
    const intent = join(root, "active.start-intent")

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await writeFile(intent, "intent-v1\n", { mode: 0o600 })
      await writeGeneration(previous, "predecessor")
      const before = await generationBytes(previous)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-intent",
          root,
          uid,
          "unused-holder-script",
          gate,
          "skip",
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect(executed.exitCode).not.toBe(0)
      expect(await exists(join(root, "active"))).toBe(false)
      expect(await generationBytes(previous)).toEqual(before)
      expect(await exists(intent)).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "recovery accepts a start intent longer than the old 512-byte bound",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-intent-size-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const intent = join(root, "active.start-intent")

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await writeGeneration(active, "candidate")
      const file = `v2 ${"a".repeat(700)}\n`
      expect(Buffer.byteLength(file)).toBeGreaterThan(512)
      expect(Buffer.byteLength(file)).toBeLessThanOrEqual(1024)
      await writeFile(intent, file, { mode: 0o600 })

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-intent-size",
          root,
          uid,
          "unused-holder-script",
          gate,
          "skip",
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await exists(intent)).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "missing active restores its one valid predecessor ahead of incoming",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-restore-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"d".repeat(16)}`)
    const incoming = join(root, `active.incoming-${"e".repeat(16)}`)

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(previous, "predecessor"),
        writeGeneration(incoming, "unpromoted-candidate"),
        writeFile(join(root, `previous-build-${"d".repeat(16)}`), "0.1.7\n", { mode: 0o600 }),
      ])
      const previousBefore = await generationBytes(previous)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-restore",
          root,
          uid,
          "unused-holder-script",
          gate,
          `restore:active.previous-${"d".repeat(16)}:0.1.7`,
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await generationBytes(active)).toEqual(previousBefore)
      expect({
        previous: await exists(previous),
        incoming: await exists(incoming),
      }).toEqual({ previous: false, incoming: false })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "a previous with only the daemon digest matching cannot outrank valid incoming",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-digest-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const active = join(root, "active")
    const previous = join(root, `active.previous-${"f".repeat(16)}`)
    const incoming = join(root, `active.incoming-${"0".repeat(16)}`)

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(previous, "corrupt-predecessor"),
        writeGeneration(incoming, "valid-incoming"),
      ])
      const previousManifest = await readFile(
        join(previous, "manifest"),
        "utf8",
      )
      await writeFile(
        join(previous, "manifest"),
        previousManifest.replace(
          /^runtime [0-9a-f]{64}$/m,
          `runtime ${"0".repeat(64)}`,
        ),
        { mode: 0o600 },
      )
      const incomingBefore = await generationBytes(incoming)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-digest",
          root,
          uid,
          "unused-holder-script",
          gate,
          "skip",
        ],
        { stdout: "pipe", stderr: "pipe" },
      )

      expect({
        exitCode: executed.exitCode,
        stdout: executed.stdout.toString(),
        stderr: executed.stderr.toString(),
      }).toEqual({ exitCode: 0, stdout: "valid\n", stderr: "" })
      expect(await generationBytes(active)).toEqual(incomingBefore)
      expect({
        previous: await exists(previous),
        incoming: await exists(incoming),
      }).toEqual({ previous: false, incoming: false })
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "missing active refuses ambiguous valid recovery custody without mutation",
  async () => {
    for (const kind of ["previous", "incoming"] as const) {
      const root = await mkdtemp(
        join(tmpdir(), `tend-live-recovery-ambiguous-${kind}-`),
      )
      const uid = String(process.getuid?.() ?? 0)
      const gate = join(root, "provision.gate")
      const first = join(root, `active.${kind}-${"1".repeat(16)}`)
      const second = join(root, `active.${kind}-${"2".repeat(16)}`)

      try {
        await chmod(root, 0o700)
        await writeFile(gate, "", { mode: 0o600 })
        await Promise.all([
          writeGeneration(first, "first"),
          writeGeneration(second, "second"),
        ])
        await Promise.all([
          rename(join(first, "manifest"), join(first, "manifest.incoming")),
          rename(join(second, "manifest"), join(second, "manifest.incoming")),
        ])
        const firstBefore = await directorySnapshot(first)
        const secondBefore = await directorySnapshot(second)

        const executed = Bun.spawnSync(
          [
            "/bin/sh",
            "-c",
            RECOVER_TRANSACTION_STATE,
            `tend-live-recovery-ambiguous-${kind}`,
            root,
            uid,
            "unused-holder-script",
            gate,
            "skip",
          ],
          { stdout: "pipe", stderr: "pipe" },
        )

        expect({ kind, exitCode: executed.exitCode }).toEqual({
          kind,
          exitCode: 1,
        })
        expect(executed.stdout.toString()).toBe("")
        expect(executed.stderr.toString()).toBe("")
        expect(await exists(join(root, "active"))).toBe(false)
        expect(await directorySnapshot(first)).toEqual(firstBefore)
        expect(await directorySnapshot(second)).toEqual(secondBefore)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "incomplete generation inventory refuses before recovery mutation",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-live-recovery-find-"))
    const fakeBin = await mkdtemp(join(tmpdir(), "tend-live-recovery-bin-"))
    const uid = String(process.getuid?.() ?? 0)
    const gate = join(root, "provision.gate")
    const first = join(root, `active.previous-${"3".repeat(16)}`)
    const second = join(root, `active.previous-${"4".repeat(16)}`)
    const shadowFind = join(fakeBin, "find")

    try {
      await chmod(root, 0o700)
      await writeFile(gate, "", { mode: 0o600 })
      await Promise.all([
        writeGeneration(first, "first"),
        writeGeneration(second, "second"),
        writeFile(
          shadowFind,
          `#!/bin/sh
target=false
for argument in "$@"; do
  if [ "$argument" = 'active.incoming-*' ]; then target=true; fi
done
if [ "$target" = true ]; then
  /usr/bin/find "$@" | /usr/bin/sed -n '1p'
  exit 41
fi
exec /usr/bin/find "$@"
`,
          { mode: 0o700 },
        ),
      ])
      const firstBefore = await directorySnapshot(first)
      const secondBefore = await directorySnapshot(second)

      const executed = Bun.spawnSync(
        [
          "/bin/sh",
          "-c",
          RECOVER_TRANSACTION_STATE,
          "tend-live-recovery-find",
          root,
          uid,
          "unused-holder-script",
          gate,
          "skip",
        ],
        {
          env: { PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
          stdout: "pipe",
          stderr: "pipe",
        },
      )

      expect(executed.exitCode).not.toBe(0)
      expect(executed.stdout.toString()).toBe("")
      expect(await exists(join(root, "active"))).toBe(false)
      expect(await directorySnapshot(first)).toEqual(firstBefore)
      expect(await directorySnapshot(second)).toEqual(secondBefore)
    } finally {
      await Promise.all([
        rm(root, { recursive: true, force: true }),
        rm(fakeBin, { recursive: true, force: true }),
      ])
    }
  },
)
