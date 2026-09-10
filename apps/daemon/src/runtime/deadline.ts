/**
 * The one deadline on a foreign wait — `packages/protocol/src/deadline.ts`,
 * re-exported under the daemon's own path. It lives in the protocol package
 * because the relay races the same wrapper against a home's answer and may
 * not take the daemon runtime; the daemon's owners keep importing it here.
 */

export {
  armDeadline,
  DeadlineExceeded,
  withDeadline,
  type ArmedDeadline,
  type DeadlineOptions,
} from "../../../../packages/protocol/src/deadline"
