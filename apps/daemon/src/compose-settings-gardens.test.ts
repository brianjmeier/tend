import { afterEach, describe, expect, test } from "bun:test";

import type { RoleInfo } from "../../../packages/protocol/src/index";
import { TEND_GIVES_WORDS } from "./tendies/kept";
import {
  buildersAtHome,
  cleanupScratch,
  refusedWhy,
  rpc,
  rpcAnswer,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

describe("the settings role", () => {
  test("is offered to nobody, and a person who starts a Tendy in it is told Tend alone gives it", async () => {
    const daemon = await buildersAtHome();
    const roles = (await rpcAnswer(
      daemon,
      "roles.list",
      daemon.app,
      {},
    )) as readonly RoleInfo[];
    const started = await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "settings",
      parent: daemon.home,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
    });
    await daemon.stop();
    expect([
      roles.find((one) => one.id === "settings")?.pickable,
      refusedWhy(started.body),
    ]).toEqual([
      false,
      `settings ${TEND_GIVES_WORDS}: a Tendy or the person never starts it`,
    ]);
  });
});
