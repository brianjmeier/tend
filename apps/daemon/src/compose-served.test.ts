import { afterEach, expect, test } from "bun:test";

import {
  PROCEDURES,
  type ProcedureName,
} from "../../../packages/protocol/src/index";
import {
  cleanupScratch,
  errorOf,
  rpc,
  rpcAnswer,
  started,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

test("the daemon answers every call the wire declares, on its socket or as a Tendy's tool: none is on the wire with nothing behind it", async () => {
  const daemon = await started("yolo");
  const onTheSocket = async (name: ProcedureName): Promise<boolean> => {
    // No call reads a bare word, so each is refused before it does anything.
    const answered = await rpc(daemon, name, daemon.app, "unread");
    return errorOf(answered.body).kind !== "unwired";
  };
  const asATool = async (name: ProcedureName): Promise<boolean> => {
    const tool = PROCEDURES[name].tool?.call;
    return (
      tool !== undefined &&
      (await rpcAnswer(daemon, "boards.fields", daemon.app, {
        board: { kind: "home" },
        tool,
      })) !== null
    );
  };
  const unserved: ProcedureName[] = [];
  for (const name of Object.keys(PROCEDURES) as ProcedureName[])
    if (!(await onTheSocket(name)) && !(await asATool(name)))
      unserved.push(name);
  await daemon.stop();
  expect(unserved).toEqual([]);
});
