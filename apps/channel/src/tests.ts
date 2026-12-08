import type { Files } from "../../../packages/world/src/index"
import { SOURCE_FOLDERS } from "../../pack/src/index"

export type TestMode = "changed" | "full" | "untested"

export type TestGroup = { readonly name: string; readonly roots: readonly string[]; readonly args: readonly string[] }

export type Receipt = { readonly digest: string; readonly commit: string; readonly at: string; readonly untested: boolean; readonly groups: readonly string[] }

export const RECEIPTS = ".cache/tend/receipts"

const DAEMON_TESTS = ["packages", "apps/daemon", "apps/helper", "tests", "roles", "toolkits", "apps/pack", "apps/install", "apps/desktop", "apps/channel"] as const

const APP_TESTS = ["apps/app", "packages/view", "packages/client"] as const

const SOURCE = SOURCE_FOLDERS.map((folder) => `${folder}/`)

const folders = (paths: readonly string[]): readonly string[] => paths.map((path) => `./${path}`)

const TEST_FLAGS = ["--parallel=8", "--no-isolate", "--timings=.cache/tend/test-timings.json", "--update-timings"] as const

export const TEST_GROUPS: readonly TestGroup[] = [
  { name: "types", roots: [...SOURCE, "tooling/", "tsconfig.json", "package.json", "bun.lock"], args: ["run", "check-types"] },
  { name: "checks", roots: [...SOURCE, "tooling/", "tsconfig.json", "package.json"], args: ["run", "check-deps"] },
  { name: "app", roots: [...APP_TESTS, "package.json", "bun.lock"], args: ["test", ...TEST_FLAGS, ...folders(APP_TESTS)] },
  { name: "daemon", roots: [...DAEMON_TESTS, "package.json", "bun.lock"], args: ["test", ...TEST_FLAGS, "--path-ignore-patterns=**/*.lane.test.ts", ...folders(DAEMON_TESTS)] },
  { name: "lane", roots: [...DAEMON_TESTS, "package.json", "bun.lock"], args: ["run", "test:lane"] },
]

export const receiptPath = (repo: string, digest: string): string => `${repo}/${RECEIPTS}/${digest}.json`

const under = (path: string, root: string): boolean => (root.endsWith("/") ? path.startsWith(root) : path === root || path.startsWith(`${root}/`))

export const touchedBy = (changed: readonly string[]): readonly TestGroup[] => TEST_GROUPS.filter((group) => changed.some((path) => group.roots.some((root) => under(path, root))))

export const receiptOf = (bytes: Uint8Array): Receipt | null => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as Receipt
  } catch {
    return null
  }
}

const lastReceipt = async (files: Files, repo: string): Promise<Receipt | null> => {
  const folder = `${repo}/${RECEIPTS}`
  if ((await files.kind(folder)).kind !== "folder") return null
  const receipts: Receipt[] = []
  for (const path of (await files.list(folder)).filter((one) => one.endsWith(".json"))) {
    const receipt = receiptOf(await files.read(path))
    if (receipt !== null && !receipt.untested && receipt.groups.length > 0) receipts.push(receipt)
  }
  return receipts.sort((one, other) => one.at.localeCompare(other.at)).at(-1) ?? null
}

export const selectedGroups = async (files: Files, git: (args: readonly string[]) => Promise<string>, repo: string, mode: "changed" | "full"): Promise<readonly TestGroup[]> => {
  if (mode === "full") return TEST_GROUPS
  const receipt = await lastReceipt(files, repo)
  if (receipt === null) return TEST_GROUPS
  const changed = await git(["diff", "--name-only", "--no-renames", receipt.commit]).then(
    (text) => text,
    () => null,
  )
  if (changed === null) return TEST_GROUPS
  const untracked = await git(["ls-files", "--others", "--exclude-standard"])
  const paths = [...changed.split("\n"), ...untracked.split("\n")].map((line) => line.trim()).filter((line) => line !== "")
  return touchedBy(paths)
}
