import { parseCommitId, parseRefName, type CommitId, type NameRefusal, type ReadingAt, type ReadingFrom, type RefName } from "../../world/src/index"
import { expectString, list, union, type Decoder } from "./decode"

const named = <T extends string>(parse: (text: string) => T | NameRefusal): Decoder<T> => ({
  decode: (value, where, refuse) => {
    const parsed = parse(expectString(value, where, refuse))
    return typeof parsed === "string" ? parsed : refuse(`${where} is not a ${parsed.name}`)
  },
})

const commitId: Decoder<CommitId> = named(parseCommitId)

const refName: Decoder<RefName> = named(parseRefName)

const readingFrom = union<ReadingFrom>({ remote: { refs: list(refName) }, clone: {} })

export const readingAt = union<ReadingAt>({ tip: {}, commit: { commit: commitId, from: readingFrom } })
