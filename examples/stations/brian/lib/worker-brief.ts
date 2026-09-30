/** A Worker's first message is its delegator's goal, exactly. What a
 *  delegated Worker must do — report to its supervisor, message through
 *  Workers, delegate further — is the worker-delegation skill's, and who it
 *  reports to is its own record's (`inspect { self: true }`). */
export const workerBrief = ({ goal }: { goal: string; supervisor?: string }): string => goal;
