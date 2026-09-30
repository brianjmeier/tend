export type CheckSummary = {
  state: "passing" | "running" | "failing"
  failing: string[]
}

export type PullRequest = {
  number: number
  title: string
  url: string
  state: "OPEN" | "CLOSED" | "MERGED"
  headRefName: string
  baseRefName: string
  isCrossRepository: boolean
  checks: CheckSummary
}

export type ReviewerRegion = {
  pullRequests: PullRequest[]
}

export type ReviewerCard = {
  title?: "reviewing"
  chips?: string[]
  tone?: "neutral" | "active" | "warning" | "critical"
  /** The pull request number this session serves — the view's join, so a
   *  rename never breaks the pairing (`DefaultCardDraw.key`). */
  key?: string
}
