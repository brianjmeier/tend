/** Local-only response helper. It never calls a model, daemon, or network. */
export function makeSimulatedReply(input, item) {
  const clean = input.trim().replace(/\s+/g, ' ');
  const subject = item?.title ? `“${item.title}”` : null;
  const asksForRevision = /\b(revise|rewrite|update|change|add|edit|note|mark|highlight|focus)\b/i.test(clean);
  const saysUncertain = /\b(uncertain|unclear|hypothesis|verify|check|confirm|not sure|evidence)\b/i.test(clean);
  const noteText = `${clean.slice(0, 150)}${clean.length > 150 ? '…' : ''}`;
  if (saysUncertain) {
    return {
      text: `${subject ? `I’ve kept ${subject} in focus. ` : ''}I can’t verify this sample source in the prototype, so I’ve treated your point as a review question rather than a confirmed fact.`,
      reviewNote: item ? `Open question: ${noteText}` : null,
    };
  }
  if (asksForRevision) {
    return {
      text: item ? `I added your direction as a visible review note on ${subject}. This is a local simulation; the source itself has not been changed.` : 'I’ve kept that direction in this local conversation. Select a board object if you want to attach it as a review note.',
      reviewNote: item ? noteText : null,
    };
  }
  return {
    text: `${subject ? `Understood. I’ve kept ${subject} in focus so we can continue from the same evidence. ` : 'Understood. ' }This is a local simulated response, not a live agent or source check.`,
    reviewNote: item ? `Discussed: ${noteText}` : null,
  };
}
