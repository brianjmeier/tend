/**
 * The order of Tend builds.
 *
 * `TEND_BUILD_ID` names a build; this module says which of two is newer, so
 * a remote daemon is upgraded and never silently downgraded (CS-04). The
 * order is SemVer 2.0 precedence, prerelease-aware: `0.0.1-alpha.15` <
 * `0.0.1-alpha.16` < `0.0.1` < `1.0.0`. Build metadata after `+` never
 * orders — two rebuilds of one version are the same build here, exactly as
 * they are to the handshake; the artifact generation tells them apart.
 *
 * Shared by the daemon's provisioner, channel client, state writer and
 * snapshot merger, so every judgement of skew is one rule. It imports only
 * the vocabulary and does nothing but compare.
 */

import { isBuildIdentity } from "./wire-vocabulary"

export type BuildVersion = Readonly<{
  major: number
  minor: number
  patch: number
  /** Dot-separated prerelease identifiers; empty for a release. */
  prerelease: readonly (number | string)[]
}>

const NUMERIC = /^(0|[1-9][0-9]*)$/
const IDENTIFIER = /^[0-9A-Za-z-]+$/
const SHAPE =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

/** The version a build identity spells, or undefined when it is not SemVer. */
export const parseBuildVersion = (value: unknown): BuildVersion | undefined => {
  if (!isBuildIdentity(value)) return undefined
  const match = SHAPE.exec(value)
  if (match === null) return undefined
  const prerelease: (number | string)[] = []
  if (match[4] !== undefined) {
    for (const identifier of match[4].split(".")) {
      if (!IDENTIFIER.test(identifier)) return undefined
      if (/^[0-9]+$/.test(identifier)) {
        if (!NUMERIC.test(identifier)) return undefined
        prerelease.push(Number(identifier))
      } else {
        prerelease.push(identifier)
      }
    }
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease,
  }
}

const compareNumbers = (left: number, right: number): -1 | 0 | 1 =>
  left < right ? -1 : left > right ? 1 : 0

const compareIdentifiers = (
  left: number | string,
  right: number | string,
): -1 | 0 | 1 => {
  if (typeof left === "number" && typeof right === "number") {
    return compareNumbers(left, right)
  }
  /* Numeric identifiers always have lower precedence than alphanumeric. */
  if (typeof left === "number") return -1
  if (typeof right === "number") return 1
  return left < right ? -1 : left > right ? 1 : 0
}

/** SemVer precedence of two build identities; undefined when either is not
 *  a version, so a caller never mistakes nonsense for an old build. */
export const compareBuildVersions = (
  left: string,
  right: string,
): -1 | 0 | 1 | undefined => {
  const a = parseBuildVersion(left)
  const b = parseBuildVersion(right)
  if (a === undefined || b === undefined) return undefined
  for (const [x, y] of [
    [a.major, b.major],
    [a.minor, b.minor],
    [a.patch, b.patch],
  ] as const) {
    const order = compareNumbers(x, y)
    if (order !== 0) return order
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0
  /* A release outranks every prerelease of the same version. */
  if (a.prerelease.length === 0) return 1
  if (b.prerelease.length === 0) return -1
  const shared = Math.min(a.prerelease.length, b.prerelease.length)
  for (let index = 0; index < shared; index += 1) {
    const order = compareIdentifiers(a.prerelease[index]!, b.prerelease[index]!)
    if (order !== 0) return order
  }
  return compareNumbers(a.prerelease.length, b.prerelease.length)
}

const LAST_DEVELOPMENT_PATCH = 96

const isDevelopmentBuild = (version: BuildVersion): boolean =>
  version.major === 0 &&
  version.minor === 1 &&
  version.patch <= LAST_DEVELOPMENT_PATCH &&
  version.prerelease.length === 0

/** The order in which Tend actually shipped its builds. The development line
 *  `0.1.0`…`0.1.96` came before the public version restarted at
 *  `0.0.1-alpha.1` (adr/2026-09-04-alpha-versioning.md), so it is older than
 *  every later build; SemVer precedence orders the rest. */
export const compareTendBuilds = (
  left: string,
  right: string,
): -1 | 0 | 1 | undefined => {
  const a = parseBuildVersion(left)
  const b = parseBuildVersion(right)
  if (a === undefined || b === undefined) return undefined
  const lineage = compareNumbers(Number(!isDevelopmentBuild(a)), Number(!isDevelopmentBuild(b)))
  if (lineage !== 0) return lineage
  return compareBuildVersions(left, right)
}

/** A newer remote build that was adopted rather than replaced. */
export type BuildSkew = Readonly<{
  remoteBuildId: string
  localBuildId: string
  /** Where the person writes the remote build to choose the downgrade,
   *  when the reading daemon offers a place for it. */
  choicePath?: string
}>

export type BuildRelation =
  | "same"
  | "remote-newer"
  | "remote-older"
  | "incomparable"

/** Where a remote build stands beside this one. */
export const relateBuilds = (
  localBuildId: string,
  remoteBuildId: string,
): BuildRelation => {
  const order = compareBuildVersions(localBuildId, remoteBuildId)
  if (order === undefined) return "incomparable"
  return order === 0 ? "same" : order < 0 ? "remote-newer" : "remote-older"
}

/** The one sentence about a newer remote, with both versions named. */
export const describeBuildSkew = (skew: {
  readonly machineLabel: string
  readonly remoteBuildId: string
  readonly localBuildId: string
  /** Where the person writes the remote build to choose the downgrade. */
  readonly choicePath?: string
}): string =>
  `${skew.machineLabel} runs Tend ${skew.remoteBuildId}; this Tend is ${skew.localBuildId} and did not downgrade it. ` +
  (skew.choicePath === undefined
    ? "Upgrade this Tend, or choose the downgrade explicitly."
    : `Upgrade this Tend, or write ${skew.remoteBuildId} to ${skew.choicePath} to choose the downgrade.`)
