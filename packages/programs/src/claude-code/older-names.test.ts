import { expect, test } from "bun:test";

import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../../world/src/fake";
import { prompt, resumeToken, type Delivery, type LaunchPlan } from "../index";
import { fieldsOf } from "../fields";
import { lineBytes, lines } from "../lines";
import { WITHOUT, type ProjectUse } from "../project-settings";
import { NO_SIGNS } from "../spent";
import { promptFrame } from "./frames";
import { CLAUDE_CODE, claudeCode } from "./index";
import { NAMES_WITHIN_MS } from "./older-names";
import { readsClaudeProject } from "./project/index";

const EXECUTABLE = "/bin/claude";
const REPO = "/work/tendy";
const SHIP = { "commands/team/ship.md": "Ship it." };
const LISTED = ["project:team-ship", "compact"];

type Given = {
  /** What the project keeps in its .claude folder. */
  readonly holds: Readonly<Record<string, string>>;
  /** What Claude Code says it knows, and null where it never says. */
  readonly listed: readonly string[] | null;
  readonly use: ProjectUse;
  readonly resume: LaunchPlan["resume"];
};

const says = (program: PipedProgram, frame: object): Promise<void> =>
  program.says.write(lineBytes(JSON.stringify(frame)));

const written = (w: FakeWorld, path: string, text: string): Promise<void> =>
  w.files.writeAtomic(path, new TextEncoder().encode(text));

const running = async (given: Partial<Given> = {}) => {
  const { holds, listed, use, resume } = {
    holds: SHIP,
    listed: LISTED,
    use: WITHOUT,
    resume: null,
    ...given,
  };
  const w = fakeWorld(FAKE_START);
  w.env.set("HOME", "/Users/person");
  const ends = (stdout: string) =>
    ({
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new TextEncoder().encode(stdout),
        stderr: new Uint8Array(),
      },
    }) as const;
  w.processes.script("git", ends(""));
  w.processes.script(EXECUTABLE, { kind: "runs" });
  w.processes.scriptArgs(EXECUTABLE, ["--version"], ends("2.1.358\n"));
  await w.files.createDirAll(`${REPO}/.git`);
  for (const [at, text] of Object.entries(holds))
    await written(w, `${REPO}/.claude/${at}`, text);
  const frames: string[] = [];
  const launching = claudeCode(w.world, {
    name: CLAUDE_CODE,
    executable: EXECUTABLE,
    homes: "/homes",
    spent: NO_SIGNS,
  }).launch(
    {
      cwd: REPO,
      folder: "/runs/one",
      guidance: { items: [] },
      skills: [],
      route: {
        program: CLAUDE_CODE,
        model: null,
        effort: null,
        credential: { kind: "own" },
      },
      mcp: { command: "/tend/bun", args: ["mcp"], env: {} },
      hook: { command: "/tend/bun", args: ["hook"], env: {} },
      resume,
      server: "tend_0123456789abcdef",
      withoutMcp: [],
      valuesAt: "/secrets/one.env",
      programTools: "all",
      project: {
        read: await readsClaudeProject(w.world, { cwd: REPO, account: null }),
        use,
        missed: () => {},
      },
    },
    new AbortController().signal,
  );
  const program = await w.processes.piped();
  const { args } = w.processes.ran().at(-1)!;
  const own = JSON.parse(args[args.indexOf("--settings") + 1]!);
  await says(program, {
    type: "system",
    subtype: "hook_response",
    output: own.hooks.SessionStart[0].hooks[0].args.at(-1),
  });
  const asked = Promise.withResolvers<void>();
  void (async () => {
    for await (const line of lines(program.sent)) {
      const frame = fieldsOf(JSON.parse(line));
      if (frame.type === "user") {
        frames.push(line);
        continue;
      }
      const isList = fieldsOf(frame.request).subtype === "initialize";
      if (isList) asked.resolve();
      if (isList && listed === null) continue;
      await says(program, {
        type: "control_response",
        response: {
          subtype: "success",
          request_id: frame.request_id,
          response: isList
            ? { commands: listed!.map((name) => ({ name })) }
            : { effective: own },
        },
      });
    }
  })();
  return {
    w,
    program,
    asked: asked.promise,
    launched: launching.then((launch) => {
      if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
      return launch.running;
    }),
    frames,
  };
};

const settled = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const frameOf = (delivery: Delivery, id = "id-1"): string => {
  const framed = promptFrame(delivery, id);
  if (framed.kind === "refused") throw new Error(framed.why);
  return framed.frame;
};

/** What Claude Code is sent for this as the first message. */
const sentFor = async (
  delivery: Delivery,
  given: Partial<Given> = {},
): Promise<string> => {
  const { launched, frames } = await running(given);
  expect(await (await launched).deliver(delivery)).toEqual({ kind: "taken" });
  await settled();
  expect(frames).toHaveLength(1);
  return frames[0]!;
};

const BY_ITS_NAME = "/project:team-ship now\n\n  then /team:ship again";
const OLD = "/team:ship now\n\n  then /team:ship again";

test("a message that opens with the older name of a project's command starts that command, and all after the name stays as it was written", async () => {
  const with_ = (text: string): Delivery => ({
    ...prompt(text),
    attachments: [
      {
        name: "team.txt",
        mimeType: "text/plain",
        sizeBytes: 5,
        path: "/claimed//team:ship.txt",
        base64: null,
      },
    ],
    pointed: ["/team:ship"],
  });
  expect(await sentFor(with_(OLD))).toBe(frameOf(with_(BY_ITS_NAME)));
  expect(await sentFor(prompt("/team:ship"))).toBe(
    frameOf(prompt("/project:team-ship")),
  );
});

test("it does so in a conversation that is carried on, for each message, whether sent into a turn, sent again or sent after it", async () => {
  const { launched, frames, program } = await running({
    resume: { kind: "continue", token: resumeToken("6f0c1f0e") },
  });
  const claude = await launched;
  await claude.deliver(prompt(OLD));
  await claude.deliver({ ...prompt(OLD), mode: "steer" });
  const replayed = { type: "text", text: BY_ITS_NAME };
  await settled();
  const [first, second] = frames.map((frame) => JSON.parse(frame).uuid);
  const reads = (uuid: string) => [
    { type: "command_lifecycle", state: "started", command_uuid: uuid },
    { type: "user", uuid, isReplay: true, message: { content: [replayed] } },
  ];
  for (const frame of [
    ...reads(first),
    ...reads(second),
    { type: "result", subtype: "success", is_error: false },
  ])
    await says(program, { ...frame, session_id: "6f0c1f0e" });
  const heard: unknown[] = [];
  for await (const event of claude.events()) {
    heard.push(event);
    if (event.kind === "turn-ended") break;
  }
  expect(JSON.stringify(heard)).not.toContain(BY_ITS_NAME.slice(0, 18));
  expect(await claude.deliver(prompt(OLD))).toEqual({ kind: "taken" });
  await settled();
  expect(frames).toEqual(
    ["id-1", "id-2", "id-3"].map((id) => frameOf(prompt(BY_ITS_NAME), id)),
  );
});

test("no other message changes by a byte", async () => {
  for (const text of [
    "",
    "now",
    " /team:ship",
    "\n/team:ship",
    '"/team:ship"',
    "> /team:ship",
    "Mail from Ann:\n\n/team:ship",
    "/team:ships",
    "/team:ship, now",
    "/Team:ship",
    "/team-ship",
    "/team",
    "/compact",
  ])
    expect(await sentFor(prompt(text))).toBe(frameOf(prompt(text)));
});

test("a command that goes by that very name, as one of the person's own, is the one that is started, also once it is made later", async () => {
  expect(await sentFor(prompt(OLD), { listed: ["team:ship", ...LISTED] })).toBe(
    frameOf(prompt(OLD)),
  );
  const { launched, frames, program } = await running();
  const claude = await launched;
  await says(program, {
    type: "system",
    subtype: "commands_changed",
    commands: [{ name: "team:ship" }, { name: "project:team-ship" }],
  });
  await settled();
  await claude.deliver(prompt(OLD));
  await settled();
  expect(frames).toEqual([frameOf(prompt(OLD))]);
});

test("a command that is only there with the person's yes keeps its older name to itself until then", async () => {
  const holds = { "commands/team/ship.md": "Look at !`git status`" };
  const left = { holds, listed: ["compact"] };
  expect(await sentFor(prompt(OLD), left)).toBe(frameOf(prompt(OLD)));
  const use: ProjectUse = { kind: "agreed", off: [] };
  expect(await sentFor(prompt(OLD), { holds, use })).toBe(
    frameOf(prompt(BY_ITS_NAME)),
  );
});

test("a command whose new name another one here has goes by the name it was given instead", async () => {
  const holds = { "skills/team-ship/SKILL.md": "Another.", ...SHIP };
  expect(
    await sentFor(prompt("/team:ship"), {
      holds,
      listed: ["project:team-ship", "project:project-team-ship"],
    }),
  ).toBe(frameOf(prompt("/project:project-team-ship")));
});

test("where Claude Code never says which commands there are, the start goes on and the message is sent as it is", async () => {
  const { w, asked, launched, frames } = await running({ listed: null });
  await asked;
  w.clock.advance(NAMES_WITHIN_MS);
  await (await launched).deliver(prompt(OLD));
  await settled();
  expect(frames).toEqual([frameOf(prompt(OLD))]);
});

test("where Claude Code ends before it says so, the start does not wait on", async () => {
  const { w, asked, launched, program } = await running({ listed: null });
  await asked;
  w.processes.end(program.group, { kind: "code", code: 1 });
  expect((await (await launched).deliver(prompt(OLD))).kind).toBe("gone");
});

test("a project without such commands does not wait to hear of any", async () => {
  const { launched, frames } = await running({
    holds: { "commands/ship.md": "Ship it." },
    listed: null,
  });
  await (await launched).deliver(prompt("/ship"));
  await settled();
  expect(frames).toEqual([frameOf(prompt("/ship"))]);
});
