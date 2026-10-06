import type { SessionSummary } from "tend"

import { ASSISTANT_REF_KIND } from "./assistant"
import { DOUBLE_REF_KIND } from "./doubles/dispatch"
import { REVIEW_REF_KIND } from "./doubles/review-run"

const ROLE_REFS = new Set([ASSISTANT_REF_KIND, DOUBLE_REF_KIND, REVIEW_REF_KIND])

/** Day's existing assistant, double and checker keep their restricted mail boundary. */
export const dayMailPolicy = (session: Pick<SessionSummary, "refs">): "base" | "granted" =>
  session.refs?.some(ref => ROLE_REFS.has(ref.kind)) ? "granted" : "base"
