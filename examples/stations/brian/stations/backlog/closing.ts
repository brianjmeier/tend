import { engineFor, type Shown } from "./lib/rules-engine"
import { isRunning } from "./lib/lanes/memory"
import type { Subject } from "./memory"

/** What becomes of a gone ticket's builder: carried onto the ticket it was squashed into, told its ticket closed, or nothing when none runs. */
export type Closing = "carry" | "tell" | "none"

const small = engineFor<Subject>()
const hasRunningBuilder = small.check("hasRunningBuilder", "No builder runs on it.", (subject) => isRunning(subject.memory.sessions.start))
const isSquashed = small.check("isSquashed", "It was not closed as a duplicate of another ticket.", (subject) => subject.ticket.duplicateOf !== null && subject.ticket.duplicateOf.of !== subject.ticket.id)

const CLOSING = small.table<Closing>([
  small.branch("squashed under its builder", [hasRunningBuilder, isSquashed], () => "carry"),
  small.branch("closed under its builder", [hasRunningBuilder], () => "tell"),
], small.otherwise("no builder", () => "none"))

export const closingOf = (subject: Subject): Shown<Closing> => small.show(CLOSING, subject)
