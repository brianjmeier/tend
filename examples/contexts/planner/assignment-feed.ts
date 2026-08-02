/**
 * The planner's window on Linear — SIMULATED, and labeled so everywhere it
 * shows. This example exists to prove the region can wear an outside world's
 * grouping, not to ship a Linear integration: the feed is a JSON file you
 * edit by hand where a real planner would poll Linear's API. The seam is the
 * same either way — `AssignmentFeed.read` is the only thing `planner.ts`
 * knows, so swapping the file for the API touches nothing else.
 *
 * The file, at `state/planner/assignments.json` under Tend's state root:
 *
 *   {
 *     "version": 1,
 *     "assignments": [
 *       { "id": "MICH-42", "title": "Wheel picker snaps", "project": "Registro" }
 *     ]
 *   }
 */

import { readFile } from "node:fs/promises"
import { Effect } from "effect"

export interface LinearAssignment {
  /** The ticket's own identity, e.g. "MICH-42". */
  readonly id: string
  readonly title: string
  /** The Linear project's name — the grouping the region will wear. */
  readonly project: string
}

export interface AssignmentFeed {
  readonly read: () => Effect.Effect<readonly LinearAssignment[], unknown>
}

const decodeAssignments = (contents: string): readonly LinearAssignment[] => {
  const value: unknown = JSON.parse(contents)
  if (
    typeof value !== "object" ||
    value === null ||
    !("version" in value) ||
    value.version !== 1 ||
    !("assignments" in value) ||
    !Array.isArray(value.assignments)
  ) {
    throw new Error("The assignment feed file is invalid.")
  }
  return value.assignments.map((entry: unknown) => {
    if (
      typeof entry !== "object" ||
      entry === null ||
      !("id" in entry) ||
      typeof entry.id !== "string" ||
      entry.id.length === 0 ||
      !("title" in entry) ||
      typeof entry.title !== "string" ||
      !("project" in entry) ||
      typeof entry.project !== "string" ||
      entry.project.length === 0
    ) {
      throw new Error("The assignment feed file is invalid.")
    }
    return { id: entry.id, title: entry.title, project: entry.project }
  })
}

/** A feed that has not been written yet is an empty feed, not a broken one. */
export const createSimulatedLinearAssignmentFeed = ({
  path,
}: {
  readonly path: string
}): AssignmentFeed => ({
  read: () =>
    Effect.tryPromise({
      try: async () => {
        let contents: string
        try {
          contents = await readFile(path, "utf8")
        } catch (error) {
          if (
            typeof error === "object" &&
            error !== null &&
            "code" in error &&
            error.code === "ENOENT"
          ) {
            return [] as readonly LinearAssignment[]
          }
          throw error
        }
        return decodeAssignments(contents)
      },
      catch: (cause) => cause,
    }),
})
