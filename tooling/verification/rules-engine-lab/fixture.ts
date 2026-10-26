import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

const config = 'project_id = "fixture"\n[db]\nport = 5432\n'
const history = [
  "commit refs/heads/main", "committer Fixture <fixture@example.invalid> 1700000000 +0000", "data 4", "main",
  "M 100644 inline README.md", "data 19", "fixture repository", "",
  "M 100644 inline supabase/config.toml", `data ${Buffer.byteLength(config)}`, config,
  "commit refs/heads/feature/pr-101", "committer Fixture <fixture@example.invalid> 1700000001 +0000", "data 2", "PR",
  "from refs/heads/main", "M 100644 inline CHANGE.md", "data 17", "the pull request", "", "",
].join("\n")
const git = async (args: string[], cwd: string, stdin?: string): Promise<string> => {
  const child = Bun.spawn(["/usr/bin/git", ...args], { cwd, env: { HOME: cwd, PATH: "/usr/bin:/bin", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" }, stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin), stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (exitCode !== 0) throw new Error(`Fixture Git failed (${exitCode}): ${stderr}`)
  return stdout.trim()
}
export const prepareFixture = async (root: string): Promise<void> => {
  const origins = join(root, "origins"), external = join(root, "external")
  await Promise.all([mkdir(origins, { recursive: true }), mkdir(external, { recursive: true })])
  const bare = join(origins, "fixture-repo.git")
  await git(["init", "-q", "--bare", "-b", "main", bare], root)
  await git(["-C", bare, "fast-import", "--quiet"], root, history)
  const base = await git(["-C", bare, "rev-parse", "refs/heads/main"], root)
  const head = await git(["-C", bare, "rev-parse", "refs/heads/feature/pr-101"], root)
  const node = { number: 101, title: "Fixture pull request", url: "https://github.com/fixture-org/fixture-repo/pull/101",
    createdAt: "2023-11-14T22:10:00.000Z", author: { login: "fixture-dev" }, headRefOid: head, headRefName: "feature/pr-101", baseRefName: "main", baseRefOid: base,
    baseRef: { target: { oid: base } }, isDraft: false, isCrossRepository: false, mergeable: "MERGEABLE", reviewDecision: "REVIEW_REQUIRED",
    autoMergeRequest: null, mergeQueueEntry: null, queueEvents: { nodes: [] }, reviewRequestEvents: { pageInfo: { hasPreviousPage: false }, nodes: [] }, labels: { pageInfo: { hasNextPage: false }, nodes: [] }, reviewRequests: { pageInfo: { hasNextPage: false }, nodes: [] },
    commits: { nodes: [{ commit: { committedDate: "2023-11-14T22:15:00.000Z", statusCheckRollup: { state: "SUCCESS", checks: { pageInfo: { hasNextPage: false }, nodes: [] } }, author: { user: { login: "fixture-dev" } } } }] },
    myReviews: { nodes: [] }, myVerdicts: { nodes: [] }, botReviews: { nodes: [] }, latestReviews: { pageInfo: { hasNextPage: false }, nodes: [] }, reviewHistory: { pageInfo: { hasPreviousPage: false }, nodes: [] }, comments: { pageInfo: { hasPreviousPage: false }, nodes: [] }, reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] },
  }
  await Promise.all([
    writeFile(join(external, "github.json"), JSON.stringify({ pulls: { "101": node }, closed: [] }, null, 2) + "\n", { mode: 0o600 }),
    writeFile(join(external, "linear.json"), JSON.stringify({ tickets: {} }, null, 2) + "\n", { mode: 0o600 }),
  ])
}
