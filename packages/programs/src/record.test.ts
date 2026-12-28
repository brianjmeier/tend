import { describe, expect, test } from "bun:test";

import { ModelId, ProgramName, type Json } from "../../protocol/src/index";
import { FAKE_START, fakeWorld, type FakeWorld } from "../../world/src/fake";
import { fakeProgram } from "./fake";
import {
  itemRef,
  NONE,
  prompt,
  type LaunchPlan,
  type ProgramEvent,
} from "./index";
import {
  REDACTED,
  SCENARIOS,
  difference,
  readEvent,
  readRecording,
  recorder,
  recordingBytes,
  replay,
  type Recorder,
} from "./record";

const NAME = ProgramName.spelled("fake");
const AT = "2026-01-05T09:00:00Z";
const TOKEN = "cccccccccccccccccccccccccccccccc";

const plan = (): LaunchPlan => ({
  cwd: "/work/hours",
  folder: "/tend/runs/hours",
  guidance: { items: [] },
  skills: [],
  route: {
    program: NAME,
    credential: { kind: "own" },
    model: ModelId.spelled("provider-a:large"),
    effort: null,
  },
  mcp: {
    command: "/opt/tend/helper",
    args: ["mcp"],
    env: { TEND_TENDY_TOKEN: TOKEN },
  },
  hook: null,
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
});

const run = async (
  w: FakeWorld,
  words: string,
): Promise<{
  readonly program: ReturnType<typeof fakeProgram>;
  readonly events: ProgramEvent[];
}> => {
  const program = fakeProgram("claude-code", NAME, NONE, w.world);
  program.play([{ kind: "say", text: "Nine o'clock." }]);
  const launch = await program.launch(plan(), new AbortController().signal);
  if (launch.kind !== "running") throw new Error("refused");
  await launch.running.deliver(prompt(words));
  const events: ProgramEvent[] = [];
  for await (const event of launch.running.events()) {
    events.push(event);
    if (event.kind === "turn-ended") break;
  }
  return { program, events };
};

const kept = (secrets: readonly string[]): Recorder =>
  recorder(NAME, "1.2.3", "steer", secrets);

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

describe("a recorded scenario", () => {
  test("every program port records the same eighteen scenarios", () => {
    expect(SCENARIOS).toEqual([
      "approval-allow",
      "approval-deny",
      "compaction",
      "fork",
      "resume",
      "steer",
      "stop-mid-turn",
      "subagent",
      "question",
      "auth-failure",
      "tools-changed",
      "steer-two",
      "stop-queued",
      "slash-command",
      "overtaken",
      "overtaken-late",
      "scheduled",
      "scheduled-refused",
    ]);
  });

  test("keeps what the port sent and what the program answered, in order", async () => {
    const w = fakeWorld(FAKE_START);
    const { program } = await run(w, "What time is it?");
    const recording = kept([]);
    for (const traffic of program.traffic()) recording.keep(traffic);

    const lanes = recording
      .recording(AT)
      .traffic.map((traffic) => traffic.kind);

    expect(lanes[0]).toBe("sent");
    expect(lanes.slice(1).every((lane) => lane === "received")).toBe(true);
    expect(recording.recording(AT).traffic).toEqual([...program.traffic()]);
  });

  test("written by the recorder reads back lane for lane, stamped with program, version, scenario and date", async () => {
    const w = fakeWorld(FAKE_START);
    const { program, events } = await run(w, "What time is it?");
    const recording = kept([]);
    for (const traffic of program.traffic()) recording.keep(traffic);
    const rows: Json[] = [
      { role: "person", text: "What time is it?" },
      { role: "agent", text: "Nine o'clock." },
    ];
    expect(recording.expect(events, rows)).toEqual({ kind: "kept" });

    await recording.write(w.world.files, "/fixtures/fake/steer.json", AT);
    const read = readRecording(await w.files.read("/fixtures/fake/steer.json"));

    expect(read).toEqual({ kind: "read", recording: recording.recording(AT) });
    if (read.kind !== "read") return;
    expect([
      read.recording.program,
      read.recording.version,
      read.recording.scenario,
      read.recording.recorded,
    ]).toEqual([NAME, "1.2.3", "steer", AT]);
    expect(read.recording.events).toEqual(events);
    expect(read.recording.transcript).toEqual(rows);
    expect(read.recording.checksum.startsWith("sha256:")).toBe(true);
  });

  test("every scenario the recorder writes reads back message for message", async () => {
    for (const scenario of SCENARIOS) {
      const recording = recorder(NAME, "1.2.3", scenario, []);
      recording.keep({ kind: "sent", message: `{"scenario":"${scenario}"}` });
      recording.keep({ kind: "received", message: '{"kind":"turn-started"}' });

      const read = readRecording(recordingBytes(recording.recording(AT)));

      expect(read).toEqual({
        kind: "read",
        recording: recording.recording(AT),
      });
    }
  });

  test("redacts every secret the run names in both directions, and in the expected events and transcript, keys included", async () => {
    const w = fakeWorld(FAKE_START);
    const { program, events } = await run(w, `My token is ${TOKEN}.`);
    const recording = kept([TOKEN, "", "5f0c"]);
    for (const traffic of program.traffic()) recording.keep(traffic);
    recording.keep({ kind: "received", message: `{"echo":"${TOKEN}"}` });
    recording.expect(events, [{ [TOKEN]: `said ${TOKEN}` }]);

    const written = text(recordingBytes(recording.recording(AT)));

    expect(written).not.toContain("5f0c");
    expect(written).toContain(REDACTED);
    expect(recording.recording(AT).transcript).toEqual([
      { [REDACTED]: `said ${REDACTED}` },
    ]);
    expect(
      recording.recording(AT).events.find((event) => event.kind === "launched"),
    ).toMatchObject({
      launched: { mcp: { env: { TEND_TENDY_TOKEN: REDACTED } } },
    });
  });

  test("refuses expected events a secret would no longer let read back", () => {
    const recording = kept(["text-delta"]);

    expect(
      recording.expect(
        [
          { kind: "turn-started" },
          { kind: "text-delta", item: "i" as never, text: "x" },
        ],
        [],
      ).kind,
    ).toBe("refused");
  });

  test("a hand-edited recording fails its checksum", async () => {
    const recording = kept([]);
    recording.keep({ kind: "received", message: '{"kind":"turn-started"}' });
    const written = text(recordingBytes(recording.recording(AT)));

    const edited = readRecording(
      new TextEncoder().encode(written.replace("turn-started", "turn-ended")),
    );

    expect(edited.kind).toBe("edited");
  });

  test("a hand-edited expected transcript fails its checksum", () => {
    const recording = kept([]);
    recording.expect([], [{ text: "Nine o'clock." }]);
    const written = text(recordingBytes(recording.recording(AT)));

    const edited = readRecording(
      new TextEncoder().encode(
        written.replace("Nine o'clock.", "Ten o'clock."),
      ),
    );

    expect(edited.kind).toBe("edited");
  });

  test("a recording that is not one is malformed, not edited", () => {
    expect(readRecording(new TextEncoder().encode("not json")).kind).toBe(
      "malformed",
    );
    expect(
      readRecording(new TextEncoder().encode('{"program":"fake"}')).kind,
    ).toBe("malformed");
    const recording = JSON.parse(
      text(recordingBytes(kept([]).recording(AT))),
    ) as Record<string, unknown>;
    expect(
      readRecording(
        new TextEncoder().encode(
          JSON.stringify({ ...recording, scenario: "lunch" }),
        ),
      ).kind,
    ).toBe("malformed");
  });

  test("an item closes done, failed or blocked, each read back as written, and an outcome it does not know reads as nothing", () => {
    const closed = (outcome: object): string =>
      JSON.stringify({ kind: "item-closed", item: "cmd-1", outcome });
    expect(
      [
        closed({ kind: "done" }),
        closed({ kind: "failed", why: "exit 1" }),
        closed({ kind: "blocked", why: "the gate refused it" }),
      ].map(readEvent),
    ).toEqual([
      {
        kind: "item-closed",
        item: itemRef("cmd-1"),
        outcome: { kind: "done" },
      },
      {
        kind: "item-closed",
        item: itemRef("cmd-1"),
        outcome: { kind: "failed", why: "exit 1" },
      },
      {
        kind: "item-closed",
        item: itemRef("cmd-1"),
        outcome: { kind: "blocked", why: "the gate refused it" },
      },
    ]);
    expect(
      [
        closed({ kind: "crashed", why: "exit 1" }),
        closed({ kind: "failed" }),
      ].map(readEvent),
    ).toEqual([null, null]);
  });

  test("a thinking item, a stopped close, a tool's arguments and its output grown or whole each read back as written, and an output of no known kind reads as nothing", () => {
    const events = [
      { kind: "item-opened", item: "think-1", what: { kind: "thinking" } },
      { kind: "item-closed", item: "msg-1", outcome: { kind: "stopped" } },
      {
        kind: "tool-input",
        item: "cmd-1",
        input: { command: "ls", flags: ["-l"] },
      },
      {
        kind: "tool-output",
        item: "cmd-1",
        output: { kind: "grew", text: "a\n" },
      },
      {
        kind: "tool-output",
        item: "cmd-1",
        output: { kind: "whole", text: "a\nb\n" },
      },
    ];
    expect(events.map((event) => readEvent(JSON.stringify(event)))).toEqual(
      events.map((event) => ({ ...event, item: itemRef(event.item) })) as never,
    );
    expect(
      readEvent(
        JSON.stringify({
          kind: "tool-output",
          item: "cmd-1",
          output: { kind: "half", text: "a" },
        }),
      ),
    ).toBeNull();
  });

  test("a tool's file edits read back as written, numbered or not, and an edit of no known kind reads as nothing", () => {
    const edits = {
      kind: "tool-edits",
      item: "edit-1",
      edits: [
        { kind: "numbered", path: "src/shelf.ts", diff: "@@ -1 +1 @@\n-a\n+b" },
        { kind: "unnumbered", path: "src/jar.ts", diff: "-a\n+b" },
      ],
    };
    expect(readEvent(JSON.stringify(edits))).toEqual({
      ...edits,
      item: itemRef(edits.item),
    } as never);
    expect(
      readEvent(
        JSON.stringify({
          ...edits,
          edits: [{ kind: "guessed", path: "src/shelf.ts", diff: "" }],
        }),
      ),
    ).toBeNull();
    expect(
      readEvent(
        JSON.stringify({
          ...edits,
          edits: [{ kind: "numbered", path: "src/shelf.ts" }],
        }),
      ),
    ).toBeNull();
  });

  test("the calls a program made read back as written, and calls that are not names read as nothing", () => {
    const inner = {
      kind: "inner-calls",
      item: "cm-1",
      calls: [
        { tool: "Read", given: { file_path: "a" } },
        { tool: "mcp__tend_00__shelf_put", given: null },
      ],
      from: "code",
    };
    expect(readEvent(JSON.stringify(inner))).toEqual({
      ...inner,
      item: itemRef(inner.item),
    } as never);
    expect(
      readEvent(
        JSON.stringify({
          ...inner,
          calls: [
            { tool: "Read", given: null },
            { tool: 2, given: null },
          ],
        }),
      ),
    ).toBeNull();
    expect(readEvent(JSON.stringify({ ...inner, from: "guessed" }))).toBeNull();
  });

  test("replays into the events its run reported", async () => {
    const w = fakeWorld(FAKE_START);
    const { program, events } = await run(w, "What time is it?");
    const recording = kept([]);
    for (const traffic of program.traffic()) recording.keep(traffic);

    expect(replay(program, recording.recording(AT))).toEqual(events);
  });
});

describe("a difference between programs", () => {
  test("names its program, what differs and why it is accepted", () => {
    const listed = difference(
      NAME,
      "fork",
      "it forks only from a conversation's last turn",
      "its own resume takes no turn",
    );

    expect(listed).toEqual({
      program: NAME,
      scenario: "fork",
      what: "it forks only from a conversation's last turn",
      why: "its own resume takes no turn",
    });
  });

  test("is refused without its reason", () => {
    expect(() =>
      difference(NAME, "fork", "it forks only from the last turn", " "),
    ).toThrow("why it is accepted");
  });
});
