export const placeholderOf = (facts: {
  readonly lostKeyboard: boolean;
  readonly needsYou: boolean;
  readonly boxAnswers: string | null;
  readonly to: string | null;
}): string => {
  if (facts.lostKeyboard) return "Press here to type";
  if (facts.to !== null) return `Message ${facts.to}`;
  if (facts.boxAnswers !== null) return facts.boxAnswers;
  return facts.needsYou ? "Answer, or steer…" : "Message…";
};
