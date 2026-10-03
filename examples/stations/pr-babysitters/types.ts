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

export type BabysitterRegion = {
  pullRequests: PullRequest[]
}

export type BabysitterCard = {
  title?: string
  chips?: string[]
  tone?: "neutral" | "active" | "warning" | "critical"
  key?: string
}
