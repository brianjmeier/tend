import {
  parseCommitId,
  parseRefName,
  type CommitId,
  type NameRefusal,
  type ReadingAt,
  type ReadingFrom,
  type RefName,
} from "../../world/src/index";
import { expectString, list, union, type Schemed } from "./decode";

const named = <T extends string>(
  name: string,
  parse: (text: string) => T | NameRefusal,
): Schemed<T> => ({
  shape: { name },
  decode: (value, where, refuse) => {
    const parsed = parse(expectString(value, where, refuse));
    return typeof parsed === "string"
      ? parsed
      : refuse(`${where} is not a ${parsed.name}`);
  },
  schema: { type: "string" },
});

const commitId = named<CommitId>("commit", parseCommitId);

const refName = named<RefName>("ref", parseRefName);

const refNames: Schemed<readonly RefName[]> = {
  ...list(refName),
  schema: { type: "array", items: refName.schema },
};

const readingFrom = union<ReadingFrom>({
  remote: { refs: refNames },
  clone: {},
});

export const readingAt = union<ReadingAt>({
  tip: {},
  commit: { commit: commitId, from: readingFrom },
});
