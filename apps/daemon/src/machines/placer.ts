import { ARCHIVE, MANIFEST, type Archive } from "../../../pack/src/index"
import type { LinkFault, Pipe } from "../../../../packages/pipe/src/index"
import { BuildId, decodeWith, list, refined, struct, text, whole, type MachineStart, type OwnHandOff } from "../../../../packages/protocol/src/index"
import { installForHome, programPlace, type ProgramPlace, type System } from "../../../../packages/world/src/install"
import { shellWord, type Files, type MachineId, type Output } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"
import type { FarFile } from "./far-file"
import type { Reached, Swept } from "./linking"
import { leftWords, OWN_FLAG, type Own, type OwnPacked } from "./own"
import { WORKTREES_FLAG } from "../worktrees/index"

export const SHIPS_FLAG = "--ships"

export type Ships = { readonly folder: string; readonly build: BuildId; readonly archives: readonly Archive[] }

export type ReadShips = { readonly kind: "read"; readonly ships: Ships } | { readonly kind: "refused"; readonly why: string }

export type PlacerOptions = {
  readonly files: Pick<Files, "read">
  readonly ships: Ships
  readonly shell: (alias: string) => Pipe
  readonly lanes: (far: FarFile) => (alias: string) => Pipe
  readonly own: Own
  readonly report: Report
}

export const PLACED = "placed"

const SYSTEMS: Readonly<Record<string, { readonly archive: string; readonly install: System }>> = {
  "Darwin arm64": { archive: "macos-arm64", install: "macos" },
  "Linux x86_64": { archive: "linux-x64", install: "other" },
  "Linux aarch64": { archive: "linux-arm64", install: "other" },
}

export const ASK = `set -eu
printf '%s\\n' "$HOME"
uname -sm
`

export const HELD = `set -eu
if [ -f "$1" ] && [ -f "$2" ]; then cat -- "$2"; fi
`

export const PLACE = `set -eu
umask 077
a=$1
s=$2
f=$3
t="$f.unpacking"
if command -v sha256sum >/dev/null 2>&1; then h=$(sha256sum < "$a"); else h=$(shasum -a 256 < "$a"); fi
h=\${h%% *}
if [ "$h" != "$s" ]; then
  rm -f -- "$a"
  printf 'the archive handed to %s has sha256 %s, where the machine you sit at sent %s\\n' "$a" "$h" "$s" >&2
  exit 1
fi
rm -rf -- "$t"
mkdir -p -- "$t"
tar -xzf "$a" -C "$t"
printf '%s\\n' "$s" > "$t/${PLACED}"
rm -rf -- "$f"
mv -- "$t" "$f"
rm -f -- "$a"
`

export const HANDED = "handed"

export const PLACE_OWN = `set -eu
umask 077
a=$1
s=$2
f=$3
n=$4
if command -v sha256sum >/dev/null 2>&1; then h=$(sha256sum < "$a"); else h=$(shasum -a 256 < "$a"); fi
h=\${h%% *}
if [ "$h" != "$s" ]; then
  rm -f -- "$a"
  printf 'the archive handed to %s has sha256 %s, where the machine you sit at sent %s\\n' "$a" "$h" "$s" >&2
  exit 1
fi
mkdir -p -- "$f"
c=
if [ -f "$f/${HANDED}" ]; then c=$(head -n 1 -- "$f/${HANDED}"); fi
for d in "$f"/*; do
  if [ -d "$d" ] && [ "\${d##*/}" != "$c" ]; then rm -rf -- "$d"; fi
done
x=$(mktemp -d "$f/XXXXXXXXXX")
tar -xzf "$a" -C "$x"
printf '%s\\n%s\\n%s\\n' "\${x##*/}" "$s" "$n" > "$f/${HANDED}.next"
mv -- "$f/${HANDED}.next" "$f/${HANDED}"
rm -f -- "$a"
`

export const UNPLACE_OWN = `set -eu
rm -f -- "$1/${HANDED}"
rm -rf -- "$1"
`

export const SWEEP = `set -eu
cd -- "$1"
for d in */; do
  d=\${d%/}
  if [ "$d" != "$2" ] && [ "$d" != '*' ]; then rm -rf -- "$d"; fi
done
`

export const wordsOf = (words: readonly string[]): string => `set -- ${words.map(shellWord).join(" ")}`

const scriptOf = (body: string, words: readonly string[]): Uint8Array => new TextEncoder().encode(`${wordsOf(words)}\n${body}`)

const sha256 = refined(text, (value) => (/^[0-9a-f]{64}$/.test(value) ? null : "must be a sha256 in 64 lowercase hex digits"))

const shipped = struct<{ readonly path: string; readonly bytes: number; readonly sha256: string }>({ path: text, bytes: whole, sha256 })

const manifestCodec = struct<{ readonly build: BuildId; readonly files: readonly unknown[]; readonly archives: readonly Archive[] }>({
  build: BuildId,
  files: list(shipped),
  archives: list(struct<Archive>({ system: text, path: text, bytes: whole, sha256 })),
})

const parsed = (bytes: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    return undefined
  }
}

export const readShips = (folder: string, bytes: Uint8Array, build: BuildId): ReadShips => {
  const read = decodeWith(manifestCodec, parsed(bytes))
  if (read.kind === "refused") return { kind: "refused", why: `${SHIPS_FLAG} ${folder}/${MANIFEST} is not a manifest the build command wrote: ${read.why}` }
  const { value } = read
  if (value.build !== build) return { kind: "refused", why: `${SHIPS_FLAG} ${folder} holds Tend ${value.build}, and this daemon is ${build}: the machine you sit at puts its own build on other machines` }
  if (value.archives.length === 0) return { kind: "refused", why: `${SHIPS_FLAG} ${folder} holds no archive for any system: build it with bun run build` }
  return { kind: "read", ships: { folder, build, archives: value.archives } }
}

const decoder = new TextDecoder()

const faultWords = (machine: MachineId, fault: LinkFault): string => {
  if (fault.kind === "signed-out") return `${machine} is signed out: sign in to it again`
  if (fault.kind === "refused") return fault.why
  return `${machine} could not be reached`
}

const said = (output: Output): string => decoder.decode(output.stderr).trim()

const ranOk = (output: Output): boolean => output.exit.kind === "code" && output.exit.code === 0

type Asked = { readonly kind: "asked"; readonly home: string; readonly system: string } | { readonly kind: "refused"; readonly why: string }

type Placed = { readonly place: ProgramPlace; readonly far: FarFile }

type Handing = { readonly folder: string; readonly handedTo: string; readonly sha256: string; readonly bytes: () => Promise<Uint8Array>; readonly what: string }

const ownPlace = (place: ProgramPlace): string => `${place.folder}/own`

const shaHanded = (said: string): string => said.split("\n")[1] ?? ""

type Where = { readonly kind: "where"; readonly home: string; readonly install: System; readonly archive: Archive } | { readonly kind: "refused"; readonly why: string }

const refusal = (why: string): { readonly kind: "refused"; readonly why: string } => ({ kind: "refused", why })

export const placer = ({ files, ships, shell, lanes, own, report }: PlacerOptions) => (machine: MachineId, alias: string): Reached => {
  const sh = shell(alias)
  let placed: Placed | null = null
  let opens: Pipe | null = null
  let owning: Promise<unknown> = Promise.resolve()
  let handOff: OwnHandOff = { kind: "clear" }
  let nothingThere = false

  const ran = async (script: Uint8Array, signal: AbortSignal): Promise<{ readonly kind: "ran"; readonly output: Output } | { readonly kind: "refused"; readonly why: string }> => {
    const answer = await sh.run(machine, script, signal)
    return answer.kind === "ran" ? answer : refusal(faultWords(machine, answer))
  }

  const asked = async (signal: AbortSignal): Promise<Asked> => {
    const answer = await ran(new TextEncoder().encode(ASK), signal)
    if (answer.kind === "refused") return answer
    if (!ranOk(answer.output)) return refusal(`${machine} did not say where its home folder is: ${said(answer.output)}`)
    const [home = "", system = ""] = decoder.decode(answer.output.stdout).split("\n")
    if (!home.startsWith("/")) return refusal(`${machine} did not say where its home folder is: it said ${JSON.stringify(home)}`)
    return { kind: "asked", home: home.replace(/\/+$/, "") || "/", system }
  }

  const put = async (program: string, handing: Handing, signal: AbortSignal): Promise<string | null> => {
    const held = await ran(scriptOf(HELD, [program, `${handing.folder}/${PLACED}`]), signal)
    if (held.kind === "refused") return held.why
    if (ranOk(held.output) && decoder.decode(held.output.stdout).trim() === handing.sha256) return null
    const handed = await sh.hand(machine, await handing.bytes(), handing.handedTo, signal)
    if (handed.kind !== "handed") return faultWords(machine, handed)
    const unpacked = await ran(scriptOf(PLACE, [handing.handedTo, handing.sha256, handing.folder]), signal)
    if (unpacked.kind === "refused") return unpacked.why
    return ranOk(unpacked.output) ? null : `${handing.what} could not be put on ${machine}: ${said(unpacked.output)}`
  }

  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = owning.then(work)
    owning = next.catch(() => undefined)
    return next
  }

  const handedThere = async (place: ProgramPlace, signal: AbortSignal): Promise<{ readonly kind: "read"; readonly sha256: string } | { readonly kind: "refused"; readonly why: string }> => {
    const held = await ran(scriptOf(HELD, [place.program, `${ownPlace(place)}/${HANDED}`]), signal)
    if (held.kind === "refused") return held
    return { kind: "read", sha256: ranOk(held.output) ? shaHanded(decoder.decode(held.output.stdout)) : "" }
  }

  const takenOff = async (place: ProgramPlace, signal: AbortSignal): Promise<string | null> => {
    if (nothingThere) return null
    const there = await handedThere(place, signal)
    if (there.kind === "refused") return there.why
    const taken = there.sha256 === "" ? null : await ran(scriptOf(UNPLACE_OWN, [ownPlace(place)]), signal)
    if (taken?.kind === "refused") return taken.why
    if (taken !== null && !ranOk(taken.output)) return said(taken.output)
    nothingThere = true
    return null
  }

  const takeOwn = async (place: ProgramPlace, signal: AbortSignal): Promise<string | null> => {
    const why = await takenOff(place, signal)
    return why === null ? null : `your folder could not be taken off ${machine}: ${why}`
  }

  const given = async (place: ProgramPlace, packed: Extract<OwnPacked, { readonly kind: "packed" }>, signal: AbortSignal): Promise<string | null> => {
    nothingThere = false
    const there = await handedThere(place, signal)
    if (there.kind === "refused") return there.why
    if (there.sha256 === packed.sha256) return null
    const handedTo = `${place.folder}/own-${packed.sha256}${ARCHIVE}`
    const handed = await sh.hand(machine, packed.bytes, handedTo, signal)
    if (handed.kind !== "handed") return faultWords(machine, handed)
    const unpacked = await ran(scriptOf(PLACE_OWN, [handedTo, packed.sha256, ownPlace(place), packed.folder]), signal)
    if (unpacked.kind === "refused") return unpacked.why
    return ranOk(unpacked.output) ? null : said(unpacked.output)
  }

  const giveOwn = async (place: ProgramPlace, packed: Extract<OwnPacked, { readonly kind: "packed" }>, signal: AbortSignal): Promise<string | null> => {
    const why = await given(place, packed, signal)
    return why === null ? null : `your folder ${packed.folder} could not be put on ${machine}: ${why}`
  }

  const ownPut = async (place: ProgramPlace, signal: AbortSignal): Promise<string | null> => {
    const packed = await own(signal)
    if (packed.kind === "none") return takeOwn(place, signal)
    if (packed.kind === "refused") return packed.why
    if (packed.left.length > 0) report(`your folder was put on ${machine} without what it links to outside itself`, new Error(leftWords(packed)))
    return giveOwn(place, packed, signal)
  }

  const putOwn = (place: ProgramPlace, signal: AbortSignal): Promise<string | null> =>
    inTurn(async () => {
      const why = await ownPut(place, signal)
      handOff = why === null ? { kind: "clear" } : { kind: "failed", why }
      if (why !== null && !signal.aborted) report(`your folder was not put on ${machine}`, new Error(why))
      return why
    })

  const where = async (signal: AbortSignal): Promise<Where> => {
    const told = await asked(signal)
    if (told.kind === "refused") return told
    const system = SYSTEMS[told.system]
    const archive = system === undefined ? undefined : ships.archives.find((one) => one.system === system.archive)
    if (system === undefined || archive === undefined) return refusal(`${machine} runs ${told.system}, and the machine you sit at has Tend for ${ships.archives.map((one) => one.system).join(", ")} only`)
    return { kind: "where", home: told.home, install: system.install, archive }
  }

  return {
    pipe: {
      open: (to, lane, signal) => (opens === null ? Promise.resolve({ kind: "unreachable" }) : opens.open(to, lane, signal)),
      run: (to, script, signal) => sh.run(to, script, signal),
      hand: (to, bytes, path, signal) => sh.hand(to, bytes, path, signal),
    },
    otherBuild: "replaced",
    ready: async (doing: (start: MachineStart) => void, signal) => {
      const found = await where(signal)
      if (found.kind === "refused") return found
      const { archive } = found
      const install = installForHome(found.home, found.install)
      if (install.kind === "refused") return install
      const place = programPlace(found.home, ships.build)
      doing({ kind: "placing", build: ships.build })
      const why = await put(place.program, { folder: place.folder, handedTo: `${place.folder}${ARCHIVE}`, sha256: archive.sha256, bytes: () => files.read(`${ships.folder}/${archive.path}`), what: "Tend" }, signal)
      if (why !== null) return refusal(why)
      nothingThere = false
      await putOwn(place, signal)
      const far: FarFile = { helper: [place.program, "helper"], daemon: [place.program, "--under", install.install.dataDir, WORKTREES_FLAG, install.install.worktrees, "--code", place.code, OWN_FLAG, ownPlace(place)], log: place.log, socket: install.install.linkSocket }
      placed = { place, far }
      opens = lanes(far)(alias)
      return { kind: "ready", far: { helper: far.helper, daemon: far.daemon, log: far.log } }
    },
    stopping: async (signal) => {
      const found = await where(signal)
      if (found.kind === "refused") return found
      const install = installForHome(found.home, found.install)
      if (install.kind === "refused") return install
      return { kind: "ready", stopper: { helper: [programPlace(found.home, ships.build).program, "helper"], state: `${install.install.dataDir}/state` } }
    },
    linked: async (signal): Promise<Swept> => {
      if (placed === null) return refusal(`Tend was not put on ${machine} from the machine you sit at yet, so nothing there is removed`)
      const swept = await ran(scriptOf(SWEEP, [placed.place.root, ships.build]), signal)
      if (swept.kind === "refused") return swept
      return ranOk(swept.output) ? { kind: "done" } : refusal(`the builds the machine you sit at no longer runs could not be removed from ${machine}: ${said(swept.output)}`)
    },
    handOwn: async (signal): Promise<Swept> => {
      if (placed === null) return { kind: "done" }
      const why = await putOwn(placed.place, signal)
      return why === null ? { kind: "done" } : refusal(why)
    },
    ownHandOff: () => handOff,
  }
}
