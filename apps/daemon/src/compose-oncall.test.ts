import { afterEach, expect, test } from "bun:test";

import {
  SettingId,
  type Json,
  type TendyId,
} from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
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
import { REST_MS } from "../../../toolkits/oncall/looking";
import { NEVER_SILENCED } from "../../../toolkits/oncall/silencing";
import { fakeSecretStore } from "./settings/fake";
import {
  buildersInWorld,
  cleanupScratch,
  rpcAnswer,
  scratch,
  settledCount,
  staticRealRolesCode,
  tendyToken,
  until,
  type Restarting,
} from "./test-support/compose-harness";

afterEach(cleanupScratch);

const agentsOf = async (daemon: Restarting) =>
  (await rpcAnswer(daemon, "tendies.list", daemon.app, {})).filter((one) =>
    one.name.endsWith("(41)"),
  );

const written = async (
  daemon: Restarting,
  tendy: TendyId,
  values: { readonly [id: string]: Json },
): Promise<void> => {
  for (const [id, value] of Object.entries(values))
    expect(
      await rpcAnswer(daemon, "settings.write", daemon.app, {
        tendy,
        id,
        path: [],
        value,
      }),
    ).toMatchObject({ kind: "done" });
};

test("the daemon starts one Agent for an incident once Safety is on, also over a restart, refuses that Agent the call that acknowledges it, and tells the person once it stops where Slack cannot", async () => {
  const asked: string[] = [];
  const now = { at: 0 };
  const stack = (world: World): World => ({
    ...world,
    http: {
      ...world.http,
      send: async (request, signal) => {
        const url = new URL(request.url);
        if (url.host !== "incidents.betterstack.com")
          return world.http.send(request, signal);
        now.at = world.clock.now();
        asked.push(url.pathname);
        const said = url.pathname.endsWith("/incidents")
          ? pageOf([incidentOf("41", KETTLE, now.at)], null)
          : pageOf(
              [
                scheduleOf("Primary", KETTLE, [
                  { from: now.at - HOUR, to: now.at + 9 * HOUR, who: ADA },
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
  const first = await buildersInWorld(
    await scratch(),
    NONE,
    await staticRealRolesCode(),
    fakeSecretStore(),
    stack,
  );
  let daemon: Restarting = first;
  const steps = async (count: number): Promise<void> => {
    for (let at = 0; at < count; at += 1) {
      daemon.clock.advance(5_000);
      await settledCount(() => asked.length);
    }
  };
  try {
    await written(daemon, first.home, {
      automations: "on",
      "roles.carry": [{ role: "gardener", toolkit: "oncall" }],
      "oncall.betterstack.email": ADA,
      "oncall.slack.channel": ALERTS,
      "oncall.runbook": "It is linked in the alert.",
    });
    expect(
      await rpcAnswer(daemon, "settings.secret", daemon.app, {
        id: SettingId.spelled("oncall.betterstack.token"),
        value: MADE_UP_TOKEN,
      }),
    ).toMatchObject({ kind: "done" });
    await steps(1);
    expect(await agentsOf(daemon)).toEqual([]);
    expect(daemon.reports.join()).toContain("the listener oncall.watch");
    await written(daemon, first.home, {
      "safety-rules.rules": [{ kind: "tool", tier: "allow", pattern: "*" }],
      "gate.safety": "reviewing",
    });
    daemon.program.play([{ kind: "pause" }]);
    await steps(1);
    const [agent] = await until(
      () => agentsOf(daemon),
      (seen) => seen.length > 0,
    );
    expect(agent).toMatchObject({ role: "agent", parent: first.home });
    const launches = await until(
      async () => daemon.program.launches().length,
      (seen) => seen >= 1,
    );
    const answer = await rpcAnswer(
      daemon,
      "tools.call",
      tendyToken(daemon, launches - 1),
      {
        call: "mcp_proxy.call",
        input: {
          target: "betterstack.acknowledge_incident",
          arguments: '{"id":"41"}',
        },
      },
    );
    expect(JSON.stringify(answer)).toContain(
      `oncall refused mcp_proxy.call: ${NEVER_SILENCED}`,
    );
    const cards = async () =>
      (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter(
        (one) => one.key === "oncall stopped 41",
      );
    const calls = (call: string, input: Json) =>
      rpcAnswer(daemon, "tools.call", tendyToken(daemon, launches - 1), {
        call,
        input,
      });
    await calls("mcp_proxy.call", {
      target: "slack.slack_send_message",
      arguments: JSON.stringify(replyTo("An agent is looking.")),
    });
    const passes = async (ms: number): Promise<void> => {
      await steps(1);
      daemon.clock.advance(ms);
      await settledCount(() => asked.length);
    };
    await passes(REST_MS);
    expect(await cards()).toEqual([]);
    expect(
      await calls("garden.leaveResult", { outcome: "found", words: "A bug." }),
    ).toMatchObject({ kind: "done" });
    await rpcAnswer(daemon, "tendies.stop", daemon.app, { tendy: agent!.id });
    await passes(REST_MS);
    expect(await until(cards, (seen) => seen.length > 0)).toHaveLength(1);
    daemon = await daemon.restart();
    await written(daemon, first.home, { "gate.safety": "reviewing" });
    await steps(1);
    expect(await agentsOf(daemon)).toHaveLength(1);
  } finally {
    await daemon.stop();
  }
}, 30_000);
