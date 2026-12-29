import { expect, test } from "bun:test";
import type { Tend } from "tend";
import oncall, { LOOK_MS } from "./index";
import slack from "../slack/index";
import {
  responding,
  looks,
  becomes,
  WORKING,
  pretendSlack,
  replyTo,
  withSafetyOff,
  THREAD,
  ALERTS,
} from "./fixtures";

const minute = 60000 / LOOK_MS;
const safetyOff = (made: Awaited<ReturnType<typeof responding>>) => {
  const watch = oncall.listens[0]!;
  const { code } = withSafetyOff(made);
  made.g.swap({
    kind: "toolkit",
    toolkit: {
      ...oncall,
      supervises: null,
      listens: [
        {
          ...watch,
          when: (t: Tend) => watch.when({ ...t, code }),
          then: (t: Tend, seen: unknown) => watch.then({ ...t, code }, seen),
        },
      ],
    },
  });
};
const stopped = (g: Awaited<ReturnType<typeof responding>>["g"]) =>
  g.record().asks.filter((a) => a.key?.startsWith("oncall stopped"));
const held = {
  kind: "held",
  until: { kind: "signIn", account: "work" },
} as const;

for (const safety of ["on", "off"])
  test(`each observed pre-post hold has its own notice at the identical rest time (Safety=${safety})`, async () => {
    const made = await responding([slack]);
    const { g, tendy } = made;
    const posts = pretendSlack(g, () => true);
    if (safety === "off") safetyOff(made);
    const at = g.clock.now();
    becomes(g, tendy, held);
    await looks(g, 2 * minute);
    const first = stopped(g)[0]!;
    expect(stopped(g)).toHaveLength(1);
    becomes(g, tendy, WORKING);
    await looks(g, 1);
    g.restart();
    g.clock.stepWall(at - g.clock.now());
    becomes(g, tendy, held);
    await looks(g, 2 * minute);
    expect(stopped(g)).toHaveLength(2);
    expect(stopped(g)[0]!.id).toBe(first.id);
    expect(stopped(g)[1]!.key).not.toBe(first.key);
    g.restart();
    await looks(g, 12 * minute);
    expect(stopped(g)).toHaveLength(2);
    expect(posts).toHaveLength(0);
  });

test("a resume and hold entirely between observations cannot identify a new rest episode", async () => {
  const made = await responding([slack]);
  const { g, tendy } = made;
  const posts = pretendSlack(g, () => true);
  becomes(g, tendy, held);
  await looks(g, 2 * minute);
  expect(stopped(g)).toHaveLength(1);
  becomes(g, tendy, WORKING);
  becomes(g, tendy, held);
  await looks(g, 2 * minute);
  g.restart();
  await looks(g, 12 * minute);
  expect(stopped(g)).toHaveLength(1);
  expect(posts).toHaveLength(0);
});

for (const safety of ["on", "off"])
  for (const rollback of [false, true])
    test(`QA edge: each pre-post hold remains reportable after restart (Safety=${safety}, rollback=${rollback})`, async () => {
      const made = await responding([slack]);
      const { g, tendy } = made;
      const posts = pretendSlack(g, () => true);
      if (safety === "off") safetyOff(made);
      becomes(g, tendy, held);
      await looks(g, 2 * minute);
      expect(stopped(g)).toHaveLength(1);
      g.restart();
      await looks(g, 2 * minute);
      expect(stopped(g)).toHaveLength(1);
      becomes(g, tendy, WORKING);
      await looks(g, 1);
      if (rollback) g.clock.stepWall(-10 * 60000);
      becomes(g, tendy, held);
      await looks(g, 2 * minute);
      g.restart();
      await looks(g, 12 * minute);
      expect(posts).toHaveLength(0);
      expect(stopped(g)).toHaveLength(2);
      g.restart();
      await looks(g, 2 * minute);
      expect(stopped(g)).toHaveLength(2);
    });

for (const sameStamp of [false, true])
  test(`QA edge: later Slack send after history eviction gets a stop (same timestamp=${sameStamp})`, async () => {
    const made = await responding([slack]);
    const { g, tendy } = made;
    const posts = pretendSlack(g, () => true);
    const agent = g.tendOf(tendy);
    const read = () =>
      agent.call("slack.read_thread", {
        channel_id: ALERTS,
        message_ts: THREAD,
        limit: null,
        oldest: null,
        latest: null,
        cursor: null,
      });
    const firstAt = g.clock.now();
    expect((await read()).kind).toBe("done");
    expect(
      (await agent.call("slack.send_message", replyTo("First investigation")))
        .kind,
    ).toBe("done");
    becomes(g, tendy, { kind: "idle" });
    await looks(g, 3 * minute);
    expect(posts).toHaveLength(2);
    safetyOff(made);
    becomes(g, tendy, WORKING);
    await looks(g, 1);
    for (let i = 0; i < 25; i++) expect((await read()).kind).toBe("done");
    const empty = agent.calls(tendy);
    expect(empty.kind).toBe("calls");
    if (empty.kind === "calls")
      expect(
        empty.calls.filter((c) => c.call === "slack.send_message"),
      ).toHaveLength(0);
    if (sameStamp) g.clock.stepWall(firstAt - g.clock.now());
    expect(
      (await agent.call("slack.send_message", replyTo("Second investigation")))
        .kind,
    ).toBe("done");
    const recent = agent.calls(tendy);
    expect(recent.kind).toBe("calls");
    if (recent.kind === "calls")
      expect(
        recent.calls.filter(
          (c) => c.call === "slack.send_message" && c.outcome.kind === "done",
        ),
      ).toHaveLength(1);
    becomes(g, tendy, { kind: "idle" });
    await looks(g, 3 * minute);
    g.restart();
    await looks(g, 12 * minute);
    expect(stopped(g)).toHaveLength(0);
    expect(posts).toHaveLength(4);
    g.restart();
    await looks(g, 2 * minute);
    expect(posts).toHaveLength(4);
  });
