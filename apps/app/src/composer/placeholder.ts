export const placeholderOf = (facts: {
  readonly needsYou: boolean;
  readonly boxAnswers: string | null;
}): string => {
  if (facts.boxAnswers !== null) return facts.boxAnswers;
  return facts.needsYou ? "Answer, or steer…" : "Message…";
};
