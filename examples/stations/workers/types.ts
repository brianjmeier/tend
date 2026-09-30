export type LinearTicket = {
  identifier: string
  title: string
  url: string
  project: string | null
}

export type WorkerCard = {
  title?: string
  chips?: string[]
  tone?: "neutral" | "active" | "warning" | "critical"
  /** The ticket's project — the section this worker files under. The
   *  default card ignores it; this station's own view groups by it. */
  project?: string
}
