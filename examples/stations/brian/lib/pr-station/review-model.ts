import type { PullRequest } from "./memory"

/** The model a review of someone else's PR launches on. `shortcut: one answer for every PR (the station's ladder), until Brian decides how a PR's complexity is measured.` */
export const reviewLaunchOf = (_pr: PullRequest): { model?: string; thinkingLevel?: string } => ({})
