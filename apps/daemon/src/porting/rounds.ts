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

export type Round = {
  readonly folder: string;
  readonly build: BuildId;
  readonly agent: TendyId | null;
  readonly asked: {
    readonly about: string | null;
    readonly said: string;
  } | null;
};

const round = nullable(
  struct<Round>({
    folder: text,
    build: BuildId,
    agent: nullable(TendyId),
    asked: nullable(
      struct<NonNullable<Round["asked"]>>({
        about: nullable(text),
        said: text,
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
