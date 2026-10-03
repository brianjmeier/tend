export type LinearTicket = {
  identifier: string
  title: string
  url: string
  project: string | null
}

export type PlannerRegion = {
  note?: string
  sections?: Array<{
    label?: string
    items?: Array<{
      key?: string
      title: string
      chips?: string[]
      tone?: "neutral" | "active" | "warning" | "critical"
      href?: string
      action?: { label: string; name: string; input?: object }
      sessionId?: string
    }>
  }>
}
