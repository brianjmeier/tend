
import { isBuildIdentity } from "./wire-vocabulary"

export type BuildVersion = Readonly<{
  major: number
  minor: number
  patch: number
  prerelease: readonly (number | string)[]
}>

const NUMERIC = /^(0|[1-9][0-9]*)$/
const IDENTIFIER = /^[0-9A-Za-z-]+$/
const SHAPE =
  /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/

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
  if (typeof left === "number") return -1
  if (typeof right === "number") return 1
  return left < right ? -1 : left > right ? 1 : 0
}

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

export const isBelowFloor = (buildId: string, floor: string): boolean => {
  const order = compareTendBuilds(buildId, floor)
  return order === undefined || order < 0
}

export type BuildSkew = Readonly<{
  remoteBuildId: string
  localBuildId: string
  choicePath?: string
}>

export type BuildRelation =
  | "same"
  | "remote-newer"
  | "remote-older"
  | "incomparable"

export const relateBuilds = (
  localBuildId: string,
  remoteBuildId: string,
): BuildRelation => {
  const order = compareBuildVersions(localBuildId, remoteBuildId)
  if (order === undefined) return "incomparable"
  return order === 0 ? "same" : order < 0 ? "remote-newer" : "remote-older"
}

export type BuildRule = (localBuildId: string, remoteBuildId: string) => boolean

export const sameBuild: BuildRule = (localBuildId, remoteBuildId) =>
  localBuildId === remoteBuildId

export const sameVersion: BuildRule = (localBuildId, remoteBuildId) =>
  relateBuilds(localBuildId, remoteBuildId) === "same"

const SKEW_REMEDY = {
  "remote-newer": "Update this app, then open it again.",
  "remote-older": "Update Tend there, then open this app again.",
  same: "Install the same Tend build on both, then open this app again.",
  incomparable: "Install the same Tend build on both, then open this app again.",
} as const

export const buildSkewSentence = (localBuildId: string, remoteBuildId: string): string =>
  `This app runs Tend ${localBuildId}; the Tend it reached runs ${remoteBuildId}. ${SKEW_REMEDY[relateBuilds(localBuildId, remoteBuildId)]}`

export const describeBuildSkew = (skew: {
  readonly machineLabel: string
  readonly remoteBuildId: string
  readonly localBuildId: string
  readonly choicePath?: string
}): string =>
  `${skew.machineLabel} runs Tend ${skew.remoteBuildId}; this Tend is ${skew.localBuildId} and did not downgrade it. ` +
  (skew.choicePath === undefined
    ? "Upgrade this Tend, or choose the downgrade explicitly."
    : `Upgrade this Tend, or write ${skew.remoteBuildId} to ${skew.choicePath} to choose the downgrade.`)
