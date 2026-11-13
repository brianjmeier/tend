export const READ_DECISIONS_ACTION = "actions.safety.decisions";
export const PROPOSE_DECISION_ACTION = "actions.safety.proposeDecision";
export const DECISIONS_LINE = `Check \`${READ_DECISIONS_ACTION}\` before asking Brian to repeat himself; never tell a Worker to treat a decision as wider than its text.`;
export const LEAD_DECISIONS_LINE = `${DECISIONS_LINE} When Brian tells you to make a decision, restate it with \`${PROPOSE_DECISION_ACTION}\` \`{text, expiresAt, scope, replaces}\`, widening a decision in force (named in replaces) before adding one; the safety-decisions skill shows the shapes. It grants nothing until he presses Save on the Safety page.`;
