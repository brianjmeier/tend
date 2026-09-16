// landing-judgment.ts — the one prompt every lane brief carries in place of a leash: how a worker decides whether its finished work lands or holds for a person's eyes. Imports nothing; safe anywhere.

/** The judgment as the briefs carry it. L2 (briefs) writes the ruling's text here; until then the seam stands with its name. */
export const LANDING_JUDGMENT = "When your work is ready, decide whether to land it or hold it for human eyes, and file the report with `land` and a one-sentence `why`."

export const landingJudgment = (): string => LANDING_JUDGMENT
