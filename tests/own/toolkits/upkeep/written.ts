export const WRITTEN = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "in-review", "done", "wontfix"] as const

export type Written = (typeof WRITTEN)[number]

export type Read = { readonly kind: "written"; readonly written: Written } | { readonly kind: "unreadable"; readonly status: string }

export const writtenOf = (status: string | null): Read => {
  if (status === null) return { kind: "written", written: "needs-triage" }
  const found = WRITTEN.find((word) => word === status)
  return found === undefined ? { kind: "unreadable", status } : { kind: "written", written: found }
}
