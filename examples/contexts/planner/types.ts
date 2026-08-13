export type LinearTicket = {
  identifier: string
  title: string
  url: string
  project: string | null
}

/**
 * The planner draws the default components' own region shape
 * (`DefaultRegionDraw` in tend/ui), declared structurally here because
 * context code imports only `tend`: the compiler checks the loop against
 * this declaration, and the default view reads the same fields by
 * convention. Owning the declaration is the deal — change it and ship a
 * view, or keep it and ship none.
 */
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
