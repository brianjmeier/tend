import assert from "node:assert/strict";
import {
  answerOf,
  isRefused,
  isWaits,
} from "../../../packages/client/src/index";
import {
  RoleId,
  SayId,
  TendyId,
  startedBy,
  type AnswerOf,
  type InputOf,
  type ProcedureName,
} from "../../../packages/protocol/src/index";
import { sender } from "../../../tests/tracer/daemon";
import type { Daemon } from "../support/daemon";

export const rpcFor =
  ({ socket, app }: Daemon) =>
  async <N extends ProcedureName>(
    name: N,
    input: InputOf<N>,
  ): Promise<AnswerOf<N>> => {
    const sent = await sender(socket)("POST", "/v1/rpc/" + name, app, input);
    const reply = answerOf(name, sent.status, sent.body);
    if (isRefused(reply)) throw new Error(name + ": " + reply.why);
    if (isWaits(reply)) throw new Error(name + " unexpectedly waits");
    return reply;
  };
type Rpc = ReturnType<typeof rpcFor>;

export const say = (
  tendy: TendyId,
  id: string,
  words: string,
  goes: "now" | "after" = "now",
) => ({
  tendy,
  id: SayId.spelled(id),
  words,
  goes,
  files: [],
  pointed: [],
});
export async function start(rpc: Rpc, parent: TendyId, name: string) {
  const tendy = startedBy(
    await rpc("tendies.start", {
      name,
      parent,
      brief: "",
      role: RoleId.spelled("agent"),
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  );
  assert(tendy);
  return tendy;
}
