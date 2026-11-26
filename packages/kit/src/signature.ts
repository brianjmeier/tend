export type Signed = readonly (readonly [prop: string, since: number])[]

export type Signature = { readonly name: string; readonly folder: string; readonly signed: Signed; readonly now: readonly string[] }

const GROW = "Props may only grow at the end, so a stored description keeps its meaning: put it back where it was and add a new prop last."

const shapeWrong = (name: string, recorded: readonly string[], now: readonly string[]): readonly string[] => {
  const at = recorded.findIndex((prop, index) => now[index] !== prop)
  if (at === -1) return []
  const gone = recorded.find((prop) => !now.includes(prop))
  if (gone !== undefined) return [`${name}: "${gone}" was removed. ${GROW}`]
  const there = now[at] ?? ""
  if (recorded.includes(there)) return [`${name}: "${there}" moved. ${GROW}`]
  return [`${name}: "${there}" was put in before the end. ${GROW}`]
}

const grownWrong = (one: Signature, version: number): readonly string[] => {
  const added = one.now.slice(one.signed.length)
  if (added.length === 0) return []
  const next = version + 1
  return [`${one.name} grew ${added.map((prop) => `"${prop}"`).join(", ")}. Add ${added.map((prop) => `["${prop}", ${next}]`).join(", ")} at the end of parts/${one.folder}/${one.folder}.signature.ts and raise KIT_VERSION in packages/kit/src/version.ts to ${next}.`]
}

const versionsWrong = (one: Signature, version: number): readonly string[] =>
  one.signed.flatMap(([prop, since], index) => {
    const before = one.signed[index - 1]
    const ahead = since > version ? [`${one.name}: "${prop}" is recorded at ${since}, so raise KIT_VERSION in packages/kit/src/version.ts to ${since}.`] : []
    const behind = before !== undefined && since < before[1] ? [`${one.name}: "${prop}" is recorded at ${since}, after a prop recorded at ${before[1]}; a prop added later carries a later version.`] : []
    return [...ahead, ...behind]
  })

export const signatureProblems = (parts: readonly Signature[], version: number): readonly string[] => {
  const own = parts.flatMap((one) => {
    const shape = shapeWrong(one.name, one.signed.map(([prop]) => prop), one.now)
    return shape.length > 0 ? shape : [...grownWrong(one, version), ...versionsWrong(one, version)]
  })
  const latest = Math.max(0, ...parts.flatMap((one) => one.signed.map(([, since]) => since)))
  const unused = latest < version ? [`KIT_VERSION is ${version}, but no prop arrived in it; it rises only when a signature grows.`] : []
  return [...own, ...unused]
}
