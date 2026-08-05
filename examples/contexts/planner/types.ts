export type LinearTicket = {
  identifier: string
  title: string
  url: string
  project: string | null
}

export type PlannerRegion = {
  tickets: LinearTicket[]
}
