export type Signed = readonly (readonly [prop: string, since: number])[]

export type Signature = { readonly name: string; readonly folder: string; readonly signed: Signed; readonly now: readonly string[] }

export type Numbered = { readonly number: string; readonly file: string; readonly item: string; readonly grow: string; readonly record: (folder: string) => string }

export const KIT_NUMBERED: Numbered = {
  number: "KIT_VERSION",
  file: "packages/kit/src/version.ts",
  item: "prop",
  grow: "Props may only grow at the end, so a stored description keeps its meaning: put it back where it was and add a new prop last.",
  record: (folder) => `parts/${folder}/${folder}.signature.ts`,
}

const shapeWrong = (name: string, recorded: readonly string[], now: readonly string[], numbered: Numbered): readonly string[] => {
  const at = recorded.findIndex((prop, index) => now[index] !== prop)
  if (at === -1) return []
  const gone = recorded.find((prop) => !now.includes(prop))
  if (gone !== undefined) return [`${name}: "${gone}" was removed. ${numbered.grow}`]
  const there = now[at] ?? ""
  if (recorded.includes(there)) return [`${name}: "${there}" moved. ${numbered.grow}`]
  return [`${name}: "${there}" was put in before the end. ${numbered.grow}`]
}

const grownWrong = (one: Signature, version: number, numbered: Numbered): readonly string[] => {
  const added = one.now.slice(one.signed.length)
  if (added.length === 0) return []
  const next = version + 1
  return [`${one.name} grew ${added.map((prop) => `"${prop}"`).join(", ")}. Add ${added.map((prop) => `["${prop}", ${next}]`).join(", ")} at the end of ${numbered.record(one.folder)} and raise ${numbered.number} in ${numbered.file} to ${next}.`]
}

const versionsWrong = (one: Signature, version: number, numbered: Numbered): readonly string[] =>
  one.signed.flatMap(([prop, since], index) => {
    const before = one.signed[index - 1]
    const ahead = since > version ? [`${one.name}: "${prop}" is recorded at ${since}, so raise ${numbered.number} in ${numbered.file} to ${since}.`] : []
    const behind = before !== undefined && since < before[1] ? [`${one.name}: "${prop}" is recorded at ${since}, after a ${numbered.item} recorded at ${before[1]}; a ${numbered.item} added later carries a later version.`] : []
    return [...ahead, ...behind]
  })

export const signatureProblems = (parts: readonly Signature[], version: number, numbered: Numbered): readonly string[] => {
  const own = parts.flatMap((one) => {
    const shape = shapeWrong(one.name, one.signed.map(([prop]) => prop), one.now, numbered)
    return shape.length > 0 ? shape : [...grownWrong(one, version, numbered), ...versionsWrong(one, version, numbered)]
  })
  const latest = Math.max(0, ...parts.flatMap((one) => one.signed.map(([, since]) => since)))
  const unused = latest < version ? [`${numbered.number} is ${version}, but no ${numbered.item} arrived in it; it rises only when a signature grows.`] : []
  return [...own, ...unused]
}
