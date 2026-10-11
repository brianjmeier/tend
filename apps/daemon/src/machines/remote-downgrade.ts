import type { DaemonLog } from "../runtime/daemon-log"
import { isBuildIdentity } from "../../../../packages/protocol/src/wire-vocabulary"
import { describeBuildSkew, isBelowFloor, relateBuilds, type BuildSkew } from "../../../../packages/protocol/src/build-version"

export type DowngradeChoice = Readonly<{
  path: string
  read(): Promise<string | undefined>
  consume(): Promise<void>
  noteRemoteBuild(buildId: string): Promise<void>
}>

export type DowngradeVerdict =
  | { readonly kind: "converge" }
  | { readonly kind: "newer"; readonly skew: BuildSkew }

export type DowngradeAttempt = Readonly<{
  judge(remoteBuildId: string): Promise<DowngradeVerdict>
  prepareDocument(stateDirectory: string): Promise<() => Promise<void>>
}>

export type RemoteDowngrade = Readonly<{
  attempt(): DowngradeAttempt
  noteRemoteBuild(buildId: string): Promise<void>
}>

type RemoteRun = (argv: readonly string[]) => Promise<{ readonly exitCode: number; readonly stdout: string }>

const INSPECT_STATE_BEFORE_SLOT = `
set -eu
directory=$1
document="$directory/state-document.json"
printf 'state-before-v1\n'
written=
if [ -f "$document" ] && [ ! -L "$document" ]; then
  written=$(sed -n '1,5s/^  "buildId": "\\([A-Za-z0-9._+-]*\\)",$/\\1/p' "$document")
fi
printf 'written-by %s\n' "\${written:-none}"
for slot in "$document".before-*; do
  [ -f "$slot" ] && [ ! -L "$slot" ] || continue
  printf 'before %s\n' "\${slot#"$document".before-}"
done
`

const RESTORE_STATE_BEFORE_SLOT = `
set -eu
directory=$1
written=$2
kept=$3
for build in "$written" "$kept"; do
  case "$build" in ''|*[!A-Za-z0-9._+-]*) exit 1 ;; esac
done
document="$directory/state-document.json"
slot="$document.before-$kept"
base="$document.rolled-back-$written"
[ -d "$directory" ] && [ ! -L "$directory" ] && [ -O "$directory" ]
[ -f "$document" ] && [ ! -L "$document" ] && [ -O "$document" ]
[ -f "$slot" ] && [ ! -L "$slot" ] && [ -O "$slot" ]
[ "$(sed -n '1,5s/^  "buildId": "\\([A-Za-z0-9._+-]*\\)",$/\\1/p' "$document")" = "$written" ]
aside=$base
cycle=1
while :; do
  if [ -e "$aside" ] && [ "$aside" -ef "$document" ]; then break; fi
  taken=
  for name in "$aside" "$aside.1" "$aside.2" "$aside.3"; do
    if [ -e "$name" ] || [ -L "$name" ]; then taken=1; fi
  done
  if [ -z "$taken" ]; then break; fi
  cycle=$((cycle + 1))
  aside="$base.~$cycle~"
done
for generation in 1 2 3; do
  if [ -e "$document.$generation" ] || [ -L "$document.$generation" ]; then
    [ ! -e "$aside.$generation" ] && [ ! -L "$aside.$generation" ]
    mv -- "$document.$generation" "$aside.$generation"
  fi
done
[ -e "$aside" ] || ln -- "$document" "$aside"
mv -- "$slot" "$document"
sync -f "$directory"
printf 'restored-v1 %s\\n' "\${aside##*/}"
`

const nothing = async (): Promise<void> => {}

type Judged =
  | { readonly kind: "unjudged" }
  | { readonly kind: "kept" }
  | { readonly kind: "downgraded"; readonly from: string }

export const createRemoteDowngrade = (options: {
  readonly buildId: string
  readonly cutoverFloor: string
  readonly label: string
  readonly choice: DowngradeChoice | undefined
  readonly log: Pick<DaemonLog, "warn">
  readonly run: RemoteRun
  readonly unavailable: () => Error
  readonly converging: (convergence: { readonly from: string; readonly to: string }) => void
}): RemoteDowngrade => {
  const { buildId, label, choice, log } = options

  const readChoice = async (held: DowngradeChoice, unreadable: string): Promise<string | undefined> => {
    try {
      return await held.read()
    } catch (error) {
      log.warn(`The downgrade choice at ${held.path} could not be read; ${unreadable}`, error)
      return undefined
    }
  }

  const spend = async (held: DowngradeChoice, remoteBuildId: string): Promise<boolean> => {
    try {
      await held.consume()
    } catch (error) {
      log.warn(`The downgrade choice at ${held.path} could not be consumed; ${label} keeps Tend ${remoteBuildId}.`, error)
      return false
    }
    log.warn(`Downgrading ${label} from Tend ${remoteBuildId} to ${buildId}, as chosen in ${held.path}.`)
    options.converging({ from: remoteBuildId, to: buildId })
    return true
  }

  const inspect = async (stateDirectory: string, unread: string): Promise<{ written: string; befores: readonly string[] }> => {
    const answer = await options.run(["sh", "-c", INSPECT_STATE_BEFORE_SLOT, "tend-state-before-inspect", stateDirectory])
    const lines = answer.stdout.split("\n").filter((line) => line.length > 0)
    if (answer.exitCode !== 0 || lines[0] !== "state-before-v1" || !lines[1]?.startsWith("written-by ")) {
      log.warn(`Could not read which Tend wrote the state document on ${label}; ${unread}`)
      throw options.unavailable()
    }
    return {
      written: lines[1].slice("written-by ".length),
      befores: lines.slice(2).filter((line) => line.startsWith("before ")).map((line) => line.slice("before ".length)),
    }
  }

  const isNewer = (build: string): boolean => isBuildIdentity(build) && relateBuilds(buildId, build) === "remote-newer"

  const restoreFrom = (stateDirectory: string, written: string, befores: readonly string[]): (() => Promise<void>) => {
    const kept = befores
      .filter((build) => isBuildIdentity(build) && !isNewer(build))
      .sort((left, right) => (left === buildId ? -1 : right === buildId ? 1 : 0))[0]
    if (kept === undefined) {
      log.warn(`${label} keeps no state document older than Tend ${written}; Tend ${buildId} will refuse the one it has.`)
      return nothing
    }
    return async () => {
      const restored = await options.run(["sh", "-c", RESTORE_STATE_BEFORE_SLOT, "tend-state-before-restore", stateDirectory, written, kept])
      const aside = /^restored-v1 (state-document\.json\.rolled-back-[A-Za-z0-9._+~-]+)\n$/.exec(restored.stdout)?.[1]
      if (restored.exitCode !== 0 || aside === undefined) {
        log.warn(
          `Could not restore the state document Tend ${kept} kept on ${label}; Tend ${buildId} will refuse the one Tend ${written} wrote. ` +
            `Run tend rollback again to choose the downgrade once more, or on ${label} move state-document.json.before-${kept} over state-document.json.`,
        )
        throw options.unavailable()
      }
      log.warn(`Restored the state document Tend ${kept} kept on ${label}; the one Tend ${written} wrote is set aside as ${aside}.`)
    }
  }

  return {
    attempt: () => {
      let judged: Judged = { kind: "unjudged" }
      return {
        judge: async (remoteBuildId) => {
          if (relateBuilds(buildId, remoteBuildId) !== "remote-newer") {
            judged = { kind: "kept" }
            if (remoteBuildId !== buildId) options.converging({ from: remoteBuildId, to: buildId })
            return { kind: "converge" }
          }
          if (isBelowFloor(buildId, options.cutoverFloor)) {
            judged = { kind: "kept" }
            log.warn(`${label} keeps Tend ${remoteBuildId}: Tend ${buildId} predates ${options.cutoverFloor}, which moved phones to the new relay.`)
            const skew: BuildSkew = { remoteBuildId, localBuildId: buildId, ...(choice === undefined ? {} : { choicePath: choice.path }) }
            return { kind: "newer", skew }
          }
          const chosen = choice === undefined ? undefined : await readChoice(choice, `${label} keeps Tend ${remoteBuildId}.`)
          if (choice !== undefined && chosen === remoteBuildId && (await spend(choice, remoteBuildId))) {
            judged = { kind: "downgraded", from: remoteBuildId }
            return { kind: "converge" }
          }
          judged = { kind: "kept" }
          const skew: BuildSkew = { remoteBuildId, localBuildId: buildId, ...(choice === undefined ? {} : { choicePath: choice.path }) }
          log.warn(describeBuildSkew({ machineLabel: label, ...skew }))
          return { kind: "newer", skew }
        },
        prepareDocument: async (stateDirectory) => {
          if (judged.kind === "kept") return nothing
          if (judged.kind === "downgraded") {
            const { written, befores } = await inspect(stateDirectory, `it keeps Tend ${judged.from}. Run tend rollback again to choose the downgrade once more.`)
            return isNewer(written) ? restoreFrom(stateDirectory, written, befores) : nothing
          }
          if (choice === undefined) return nothing
          if (isBelowFloor(buildId, options.cutoverFloor)) return nothing
          const chosen = await readChoice(choice, "no downgrade is made.")
          if (chosen === undefined || !isNewer(chosen)) return nothing
          const { written, befores } = await inspect(stateDirectory, `the downgrade from Tend ${chosen} chosen in ${choice.path} waits for the next deploy.`)
          if (written !== chosen || !(await spend(choice, written))) return nothing
          return restoreFrom(stateDirectory, written, befores)
        },
      }
    },
    noteRemoteBuild: async (remoteBuildId) => {
      if (choice === undefined) return
      try {
        await choice.noteRemoteBuild(remoteBuildId)
      } catch (error) {
        log.warn(`Could not record that ${label} runs Tend ${remoteBuildId}; tend rollback will not downgrade it.`, error)
      }
    },
  }
}
