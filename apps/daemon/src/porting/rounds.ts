import {
  BuildId,
  decodedOr,
  flag,
  list,
  nullable,
  struct,
  TendyId,
  text,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { PartKey, Writer } from "../state/index";

const ROUND = partKey(["porting"]);

export type Round = {
  readonly folder: string;
  readonly build: BuildId;
  readonly agent: TendyId | null;
  readonly ended: boolean;
  readonly left: string | null;
  readonly given: readonly string[];
  readonly asked: {
    readonly said: string;
    readonly about: {
      readonly state: string;
      readonly errors: string | null;
      readonly worked: boolean;
    } | null;
  } | null;
};

type Asked = NonNullable<Round["asked"]>;

const round = nullable(
  struct<Round>({
    folder: text,
    build: BuildId,
    agent: nullable(TendyId),
    ended: flag,
    left: nullable(text),
    given: list(text),
    asked: nullable(
      struct<Asked>({
        said: text,
        about: nullable(
          struct<NonNullable<Asked["about"]>>({
            state: text,
            errors: nullable(text),
            worked: flag,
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
