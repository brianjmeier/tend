import type { Project } from "./lib/projects"

/** Brian's standing word on who reviews his ready, green PRs: the logins to request, optionally only on one project's PRs. */
export type ReviewerRule = { logins: readonly string[]; project: Project | null; setAt: number; setBy: string }

const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/

export const isGithubLogin = (login: string): boolean => GITHUB_LOGIN.test(login)

/** The logins typed, without @ or separators: "@tarun, alice" reads ["tarun", "alice"]. */
export const loginsOf = (text: string): string[] =>
  [...new Set(text.split(/[\s,;]+/).map((word) => word.replace(/^@/, "")).filter((word) => word !== ""))]

export class RuleRefused extends Error {}

/** A rule from what Brian set: every login a GitHub login, the project one Backlog's index knows. */
export const ruleOf = (input: { logins: readonly string[]; project: string | null }, projects: readonly Project[], setAt: number, setBy: string): ReviewerRule => {
  const logins = loginsOf(input.logins.join(" "))
  if (logins.length === 0) throw new RuleRefused("A reviewer rule needs at least one GitHub login.")
  const bad = logins.filter((login) => !isGithubLogin(login))
  if (bad.length > 0) throw new RuleRefused(`${bad.map((login) => `“${login}”`).join(", ")} ${bad.length === 1 ? "is not a GitHub login" : "are not GitHub logins"}: letters, digits and single hyphens, at most 39.`)
  if (input.project === null) return { logins, project: null, setAt, setBy }
  const project = projects.find((each) => each.id === input.project)
  if (project === undefined) throw new RuleRefused(`No Linear project “${input.project}” in Backlog's index. Known: ${projects.map((each) => `${each.id} (${each.name})`).join(", ") || "none"}.`)
  return { logins, project: { id: project.id, name: project.name }, setAt, setBy }
}

/** Who the rule asks to review a PR: none when no rule stands or the PR is outside its project, and never the PR's own author. */
export const reviewersByRuleOf = (rule: ReviewerRule | null, author: string, project: string): readonly string[] => {
  if (rule === null) return []
  if (rule.project !== null && rule.project.id !== project) return []
  return rule.logins.filter((login) => login.toLowerCase() !== author.toLowerCase())
}

/** The page's standing line for a rule, without its Clear. */
export const ruleWords = (rule: ReviewerRule): string =>
  [`Reviewer rule: ${rule.logins.map((login) => `@${login}`).join(", ")}`, "your ready, green PRs", ...(rule.project === null ? [] : [`project ${rule.project.name}`])].join(" · ")

export const reviewerRulePath = (statePath: string) => `${statePath}.reviewer-rule.json`

export const reviewerRuleText = (rule: ReviewerRule | null): string => JSON.stringify({ version: 1, rule })

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const isProject = (value: unknown): value is Project => isRecord(value) && typeof value.id === "string" && typeof value.name === "string"
const isRule = (value: unknown): value is ReviewerRule =>
  isRecord(value) && Array.isArray(value.logins) && value.logins.every((login) => typeof login === "string" && isGithubLogin(login)) && (value.project === null || isProject(value.project)) && typeof value.setAt === "number" && typeof value.setBy === "string"

export const readReviewerRule = (text: string | null): ReviewerRule | null => {
  if (text === null) return null
  const value: unknown = JSON.parse(text)
  if (!isRecord(value) || value.version !== 1 || !(value.rule === null || isRule(value.rule))) throw new Error("Invalid PR reviewer rule file.")
  return value.rule
}
