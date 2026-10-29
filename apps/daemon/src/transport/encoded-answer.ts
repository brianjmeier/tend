const encodedAnswers = new WeakMap<object, string>()

export const encodedJsonOf = (value: unknown, encode: (value: unknown) => string): string => {
  if (typeof value !== "object" || value === null || !Object.isFrozen(value)) return encode(value)
  const held = encodedAnswers.get(value)
  if (held !== undefined) return held
  const text = encode(value)
  encodedAnswers.set(value, text)
  return text
}
