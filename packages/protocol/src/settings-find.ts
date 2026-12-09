import { plainOf, type Control, type ListedSetting } from "./settings"

export type Findable = { readonly id: string; readonly label: string; readonly section: string; readonly words: readonly string[] }

const folded = (said: string): string => said.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()

const termsOf = (find: string): readonly string[] => folded(find).split(/\s+/).filter((term) => term !== "")

export const controlWords = (control: Control): readonly string[] => {
  if (control.kind === "select" || control.kind === "gate") return control.options.map((option) => option.words)
  const plain = plainOf(control)
  return plain.kind === "list" ? plain.fields.map((field) => field.label) : []
}

export const findableSetting = (listed: ListedSetting): Findable => ({ id: listed.setting.id, label: listed.setting.label, section: listed.heading, words: controlWords(listed.setting.control) })

export const finds = (find: string, one: Findable): boolean => {
  const said = folded([one.id, one.label, one.section, ...one.words].join("\n"))
  return termsOf(find).every((term) => said.includes(term))
}

export const findsExactly = (find: string, one: Findable): boolean => find.trim() === one.id
