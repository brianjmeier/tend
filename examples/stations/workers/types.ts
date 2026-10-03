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
  project?: string
}
