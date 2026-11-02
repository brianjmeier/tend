export type SettleCall = { station: string; input: Record<string, string | number> }

const CALL = /actions\.(\w+)\.settleEffect\(\{ (.*?) \}\)/g
const FIELD = /(\w+): (?:'([^']*)'|(-?\d+))/g

const inputOf = (fields: string): Record<string, string | number> => {
  const matches = [...fields.matchAll(FIELD)]
  if (matches.map(([text]) => text).join(", ") !== fields) throw new Error(`not fields an agent can copy: ${fields}`)
  return Object.fromEntries(matches.map((match) => [match[1]!, match[2] ?? Number(match[3])]))
}

export const settleCallsIn = (text: string): SettleCall[] =>
  [...text.matchAll(CALL)].map((match) => ({ station: match[1]!, input: inputOf(match[2]!) }))
