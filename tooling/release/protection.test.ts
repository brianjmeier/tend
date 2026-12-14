import { expect, test } from "bun:test"
import { requiredEnvironments, checkProtection, requestedVersion } from "./protection"

const sha = "a".repeat(40)
const source = "team/tend"
const request = { head_repository: { full_name: source }, event: "push", path: ".github/workflows/request-release.yml", head_sha: sha, conclusion: "success", display_title: "v0.1.78" }

test("a tag only requests delivery of the exact reviewed default branch commit", () => {
  expect(requestedVersion(request, source, sha)).toBe("v0.1.78")
  for (const change of [{ head_repository: { full_name: "fork/tend" } }, { head_sha: "b".repeat(40) }, { event: "pull_request" }, { path: "other.yml" }, { conclusion: "skipped" }, { display_title: "v0.1.78-alpha" }]) {
    expect(() => requestedVersion({ ...request, ...change }, source, sha)).toThrow()
  }
})

const config = {
  main: { protected: true },
  rules: [{ target: "tag", enforcement: "active", conditions: { ref_name: { include: ["refs/tags/v*"], exclude: [] } }, rules: ["creation", "update", "deletion"].map(type => ({ type })) }],
  environment: { can_admins_bypass: false, deployment_branch_policy: { custom_branch_policies: true, protected_branches: false }, protection_rules: [{ type: "required_reviewers", prevent_self_review: true, reviewers: [{ type: "User" }] }] },
  policies: { total_count: 1, branch_policies: [{ type: "branch", name: "main" }] },
}
test("the release gate fails closed for unprotected tags, missing reviews or a signing environment usable from other refs", () => {
  expect(() => checkProtection(config)).not.toThrow()
  for (const patch of [
    { main: { protected: false } }, { rules: [] },
    { rules: [{ ...config.rules[0]!, rules: [{ type: "creation" }] }] },
    { rules: [{ ...config.rules[0]!, enforcement: "evaluate" }] },
    { rules: [{ ...config.rules[0]!, conditions: { ref_name: { include: ["refs/tags/v*"], exclude: ["refs/tags/v1*"] } } }] },
    { environment: { ...config.environment, protection_rules: [] } },
    { environment: { ...config.environment, protection_rules: [{ ...config.environment.protection_rules[0]!, reviewers: [] }] } },
    { environment: { ...config.environment, protection_rules: [{ ...config.environment.protection_rules[0]!, prevent_self_review: false }] } },
    { policies: { total_count: 1, branch_policies: [{ name: "main", type: "tag" }] } },
    { policies: { ...config.policies, total_count: 2 } },
  ]) expect(() => checkProtection({ ...config, ...patch })).toThrow()
})

test("signing requires explicit evidence that administrators cannot bypass approval", () => {
  const { can_admins_bypass, ...omitted } = config.environment
  expect(can_admins_bypass).toBe(false)
  expect(() => checkProtection({ ...config, environment: omitted })).toThrow("bypass")
  expect(() => checkProtection({ ...config, environment: { ...omitted, can_admins_bypass: true } })).toThrow("bypass")
})

test("unsigned Apple mode still protects the Android key, updater and every remote target", () => {
  const wanted = ["phone-android", "release", "upgrade-macos-arm64", "upgrade-linux-x64", "upgrade-linux-arm64"]
  expect(requiredEnvironments("release", "unsigned")).toEqual(wanted)
  expect(requiredEnvironments("phones", "android")).toEqual(["phone-android"])
  expect(requiredEnvironments("phones", "ios")).toEqual(["phone-ios"])
  expect(requiredEnvironments("phones", "both")).toEqual(["phone-android", "phone-ios"])
  for (const expected of [...wanted, "deliver-ios", "phone-ios"]) expect(requiredEnvironments("release", "signed")).toContain(expected)
  for (const mode of ["", "adhoc", "unknown", "false"]) expect(() => requiredEnvironments("release", mode)).toThrow()
  expect(() => requiredEnvironments("phones", "unsigned")).toThrow()
})
