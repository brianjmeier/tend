type Trigger = {
  head_repository: { full_name: string }
  event: string
  path: string
  head_sha: string
  conclusion: string
  display_title: string
}

export const requestedVersion = (run: Trigger, repository: string, main: string) => {
  if (run.event !== "push" || run.conclusion !== "success" || run.path !== ".github/workflows/request-release.yml" ||
      run.head_repository.full_name !== repository || run.head_sha !== main || !/^v\d+\.\d+\.\d+$/.test(run.display_title)) {
    throw new Error("Only a successful version tag request on the current main commit can release")
  }
  return run.display_title
}

type Ruleset = {
  target: string
  enforcement: string
  conditions: { ref_name: { include: string[]; exclude: string[] } }
  rules: { type: string }[]
}
type Protection = {
  main: { protected: boolean }
  rules: Ruleset[]
  environment: {
    can_admins_bypass?: boolean
    deployment_branch_policy: { custom_branch_policies: boolean; protected_branches: boolean }
    protection_rules: { type: string; prevent_self_review: boolean; reviewers: unknown[] }[]
  }
  policies: { total_count: number; branch_policies: { name: string; type: string }[] }
}

export const checkProtection = ({ main, rules, environment, policies }: Protection) => {
  if (main.protected !== true) throw new Error("Protect main before enabling signing")
  const protectedTags = rules.filter(set => {
    if (set.enforcement !== "active" || set.target !== "tag") return false
    const { include, exclude } = set.conditions.ref_name
    return exclude.length === 0 && include.some(pattern => ["~ALL", "refs/tags/v*", "refs/tags/*"].includes(pattern))
  })
  for (const required of ["creation", "update", "deletion"]) {
    if (!protectedTags.some(set => set.rules.some(rule => rule.type === required))) throw new Error("Missing tag protection for " + required)
  }
  if (environment.can_admins_bypass !== false) throw new Error("GitHub must explicitly report administrator bypass disabled (can_admins_bypass: false).")
  const policy = environment.deployment_branch_policy
  const [branch] = policies.branch_policies
  if (!policy || policy.custom_branch_policies !== true || policy.protected_branches !== false ||
      policies.total_count !== 1 || policies.branch_policies.length !== 1 || branch?.type !== "branch" || branch.name !== "main") {
    throw new Error("Only the main branch may deploy to this environment")
  }
  if (!environment.protection_rules.some(rule =>
    rule.type === "required_reviewers" && rule.prevent_self_review === true && rule.reviewers.length > 0)) {
    throw new Error("Require an independent environment reviewer")
  }
}

const phones = ["phone-android", "phone-ios"]
const delivery = [...phones, "release", "deliver-ios", "upgrade-macos-arm64", "upgrade-linux-x64", "upgrade-linux-arm64"]

if (import.meta.main) {
  const which = process.argv[2]
  if (!["phones", "release"].includes(which ?? "") || process.env.GITHUB_REF !== "refs/heads/main") throw new Error("Signing requires main")
  const repo = process.env.GITHUB_REPOSITORY
  const get = async (path: string) => {
    const response = await fetch(`https://api.github.com/repos/${repo}/${path}`, {
      headers: { Authorization: "Bearer " + process.env.CHANNEL_TOKEN, Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(20000), redirect: "error",
    })
    if (!response.ok) throw new Error(`Cannot confirm ${path} (HTTP ${response.status}). Signing disabled.`)
    return response.json()
  }
  const main = await get("branches/main")
  if (main.commit.sha !== process.env.GITHUB_SHA) throw new Error("Main has moved since this run began")
  const sets: { id: number; target: string; enforcement: string }[] = await get("rulesets?per_page=100")
  const rules = await Promise.all(sets.filter(set => set.target === "tag" && set.enforcement === "active").map(set => get("rulesets/" + set.id)))
  for (const name of which === "phones" ? phones : delivery) {
    const path = "environments/" + name
    console.log("Checking deployment protections for " + name)
    checkProtection({ main, rules, environment: await get(path), policies: await get(path + "/deployment-branch-policies") })
  }
}
