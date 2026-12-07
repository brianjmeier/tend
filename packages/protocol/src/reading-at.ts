import { parseCommitId, parseRefName, type CommitId, type NameRefusal, type ReadingAt, type ReadingFrom, type RefName } from "../../world/src/index"
import { expectString, list, union, type Schemed } from "./decode"

const named = <T extends string>(parse: (text: string) => T | NameRefusal): Schemed<T> => ({
  decode: (value, where, refuse) => {
    const parsed = parse(expectString(value, where, refuse))
    return typeof parsed === "string" ? parsed : refuse(`${where} is not a ${parsed.name}`)
  },
  schema: { type: "string" },
})

const commitId: Schemed<CommitId> = named(parseCommitId)

const refName: Schemed<RefName> = named(parseRefName)

const refNames: Schemed<readonly RefName[]> = { ...list(refName), schema: { type: "array", items: refName.schema } }

const readingFrom = union<ReadingFrom>({ remote: { refs: refNames }, clone: {} })

export const readingAt = union<ReadingAt>({ tip: {}, commit: { commit: commitId, from: readingFrom } })
