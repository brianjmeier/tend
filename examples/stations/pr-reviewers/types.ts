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
  key?: string
}
