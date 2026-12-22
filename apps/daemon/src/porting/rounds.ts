import {
  BuildId,
  decodedOr,
  nullable,
  struct,
  TendyId,
  text,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { PartKey, Writer } from "../state/index";

const ROUND = partKey(["porting"]);

// left is a digest of what the changed files held when an agent left them, or MIXED, and null when none worked there. While one works, it is what they held when it started or Tend last stopped.
export type Round = {
  readonly folder: string;
  readonly build: BuildId;
  readonly agent: TendyId | null;
  readonly left: string | null;
  readonly asked: {
    readonly said: string;
    readonly about: {
      readonly state: string;
      readonly errors: string | null;
    } | null;
  } | null;
};

type Asked = NonNullable<Round["asked"]>;

const round = nullable(
  struct<Round>({
    folder: text,
    build: BuildId,
    agent: nullable(TendyId),
    left: nullable(text),
    asked: nullable(
      struct<Asked>({
        said: text,
        about: nullable(
          struct<NonNullable<Asked["about"]>>({
            state: text,
            errors: nullable(text),
          }),
        ),
      }),
    ),
  }),
);

export type Rounds = {
  last(): Round | null;
  keep(next: Round | null): Promise<void>;
};

export const roundsKept = (writer: Writer): Rounds => ({
  last: () => decodedOr(round, writer.doc().part(ROUND), null),
  keep: async (next) => {
    await writer.commit(() => new Map<PartKey, Json | null>([[ROUND, next]]));
  },
});
