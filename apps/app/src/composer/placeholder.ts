export const placeholderOf = (facts: {
  readonly lostKeyboard: boolean;
  readonly needsYou: boolean;
  readonly boxAnswers: string | null;
}): string => {
  if (facts.lostKeyboard) return "Press here to type";
  if (facts.boxAnswers !== null) return facts.boxAnswers;
  return facts.needsYou ? "Answer, or steer…" : "Message…";
};
