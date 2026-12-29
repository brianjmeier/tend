import { afterEach, expect, test } from "bun:test";

import { SettingId, type Json } from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import {
  FAKE_START,
  manualClock,
  resting,
} from "../../../packages/world/src/fake";
import type { World } from "../../../packages/world/src/index";
import {
  ADA,
  ALERTS,
  HOUR,
  incidentOf,
  KETTLE,
  MADE_UP_TOKEN,
  pageOf,
  replyTo,
  scheduleOf,
} from "../../../toolkits/oncall/fixtures";
import { LOOK_MS } from "../../../toolkits/oncall/index";
import { REST_MS } from "../../../toolkits/oncall/looking";
import { NEVER_SILENCED } from "../../../toolkits/oncall/silencing";
import { fakeSecretStore } from "./settings/fake";
import {
  homeOf,
  postedInWorld,
  cleanupScratch,
  rpcAnswer,
  scratch,
  staticRealRolesCode,
  tendyToken,
  until,
  writtenAtHome,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const agentsOf = async (daemon: Restarting, incident: string) =>
  (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).filter((one) =>
    one.name.endsWith(`(${incident})`),
  );

test("On-call keeps its working Agent and starts another with Safety off; with Safety on it refuses acknowledgement, reports a stop and never starts a duplicate after restart", async () => {
  const manual = manualClock(FAKE_START);
  const clock = resting(manual, manual.advance, LOOK_MS);
  const incidents = ["41"];
  const stack = (world: World): World => ({
    ...world,
    http: {
      ...world.http,
      send: async (request) => {
        const url = new URL(request.url);
        if (url.host !== "incidents.betterstack.com")
          return { kind: "unreachable", why: "No other service is connected" };
        const now = world.clock.now();
        const said = url.pathname.endsWith("/incidents")
          ? pageOf(
              incidents.map((id) => incidentOf(id, KETTLE, now)),
              null,
            )
          : pageOf(
              [
                scheduleOf("Primary", KETTLE, [
                  { from: now - HOUR, to: now + 9 * HOUR, who: ADA },
                ]),
              ],
              null,
            );
        return {
          kind: "response",
          status: said.status,
          headers: [],
          body: new TextEncoder().encode(JSON.stringify(said.body)),
        };
      },
    },
  });
  const first = await postedInWorld(
    await scratch(),
    await scratch(),
    manual,
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    (world) => clock.world(stack({ ...world, clock })),
    undefined,
  );
  let daemon: Restarting = first;
  const home = await homeOf(daemon);
  try {
    for (const [id, value] of Object.entries({
      listeners: "on",
      "safety-rules.rules": [{ kind: "tool", tier: "allow", pattern: "*" }],
      "gate.safety": "reviewing",
      "roles.carry": [{ role: "gardener", toolkit: "oncall" }],
      "oncall.betterstack.email": ADA,
      "oncall.slack.channel": ALERTS,
      "oncall.runbook": "It is linked in the alert.",
    }))
      await writtenAtHome(daemon, id, value);
    expect(
      await rpcAnswer(daemon, "settings.secret", daemon.app, {
        id: SettingId.spelled("oncall.betterstack.token"),
        value: MADE_UP_TOKEN,
      }),
    ).toMatchObject({ kind: "done" });
    daemon.program.play([{ kind: "pause" }]);
    await clock.passes(LOOK_MS);
    const [agent] = await until(
      () => agentsOf(daemon, "41"),
      (seen) => seen.length > 0,
    );
    expect(agent).toMatchObject({ role: "agent", parent: home });
    const launch = await until(
      async () =>
        daemon.program
          .launches()
          .findIndex((one) => one.cwd.endsWith(agent!.id)),
      (at) => at >= 0,
    );
    const token = tendyToken(daemon, launch);
    const calls = (call: string, input: Json) =>
      rpcAnswer(daemon, "tools.call", token, { call, input });
    const answer = await calls("mcp_proxy.call", {
      target: "betterstack.acknowledge_incident",
      arguments: '{"id":"41"}',
    });
    expect(JSON.stringify(answer)).toContain(
      `oncall refused mcp_proxy.call: ${NEVER_SILENCED}`,
    );
    const cards = async () =>
      (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
        (one) => one.key === "oncall stopped 41",
      );
    await calls("mcp_proxy.call", {
      target: "slack.slack_send_message",
      arguments: JSON.stringify(replyTo("An agent is looking.")),
    });
    await writtenAtHome(daemon, "gate.safety", "yolo");
    incidents.push("42");
    daemon.program.play([{ kind: "pause" }]);
    await clock.passes(LOOK_MS);
    const next = await until(
      () => agentsOf(daemon, "42"),
      (seen) => seen.some((one) => one.state.kind === "working"),
    );
    expect(next).toMatchObject([{ role: "agent", parent: home }]);
    expect(await agentsOf(daemon, "41")).toMatchObject([
      { id: agent!.id, state: { kind: "working" } },
    ]);
    await writtenAtHome(daemon, "gate.safety", "reviewing");
    await clock.passes(REST_MS);
    expect(await cards()).toEqual([]);
    expect(
      await calls("garden.leaveResult", { outcome: "found", words: "A bug." }),
    ).toMatchObject({ kind: "done" });
    await rpcAnswer(daemon, "tendies.stop", daemon.app, { tendy: agent!.id });
    await clock.passes(LOOK_MS);
    await clock.passes(REST_MS);
    expect(await until(cards, (seen) => seen.length > 0)).toHaveLength(1);
    daemon = await daemon.restart();
    await writtenAtHome(daemon, "gate.safety", "reviewing");
    await clock.passes(LOOK_MS);
    expect(await agentsOf(daemon, "41")).toHaveLength(1);
    expect(await agentsOf(daemon, "42")).toHaveLength(1);
  } finally {
    await daemon.stop();
  }
}, 30_000);
