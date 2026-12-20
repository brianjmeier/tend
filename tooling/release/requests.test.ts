import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";

import {
  decodeWith,
  PROCEDURES,
  type Decoded,
  type Decoder,
} from "../../packages/protocol/src/index";
import { FAKE_START, fakeWorld } from "../../packages/world/src/fake";
import { realWorld } from "../../packages/world/src/real";
import { standingIn } from "../../tests/tracer/daemon";
import { HOME_REQUESTS, type HomeRequest, type HomeRequests } from "./requests";
import {
  BEFORE,
  fillIn,
  NAMES,
  PARAMS,
  readRendered,
  render,
  rendered,
  requestsIn,
  requestsOf,
  sourceRequests,
  type Rendered,
} from "./requests-beside";

const ROOT = `${import.meta.dir}/../..`;

const EXECUTABLE = "/tmp/tl-x/program";

const SAMPLES: {
  readonly [Name in keyof HomeRequests]: Parameters<HomeRequests[Name]>[0];
} = {
  tendies: {},
  startHome: { machine: "local" },
  programs: { tendy: "t-home", executable: EXECUTABLE },
  ladders: { tendy: "t-home" },
  links: {},
  write: { tendy: "t-home", id: "gate.safety", value: "yolo" },
  writeHere: { id: "machines.linked", value: { devbox: "tend-gate-1" } },
  yours: { machine: "devbox" },
  start: { parent: "t-home", machine: "devbox" },
  say: { tendy: "t-far", words: "kept across the upgrade", id: "say-1" },
  transcript: { tendy: "t-far" },
  keep: { key: "upgrade probe", value: "f00d" },
  kept: { key: "upgrade probe" },
};

const sent = (requests: HomeRequests): Readonly<Record<string, HomeRequest>> =>
  Object.fromEntries(
    NAMES.map((name) => [
      name,
      (requests[name] as (asked: object) => HomeRequest)(SAMPLES[name]),
    ]),
  );

const readBack = (
  made: Awaited<ReturnType<typeof render>> | ReturnType<typeof rendered>,
) => {
  if (made.kind === "refused") throw new Error(made.why);
  const read = readRendered(
    JSON.parse(JSON.stringify(made.rendering)),
    "a rendering",
  );
  if (read.kind === "refused") throw new Error(read.why);
  return read;
};

type Reader = {
  readonly procedures: Readonly<
    Record<string, { readonly input: Decoder<unknown> }>
  >;
  readonly decode: (
    decoder: Decoder<unknown>,
    raw: unknown,
  ) => Decoded<unknown>;
};

const refusedBy = (
  reader: Reader,
  requests: HomeRequests,
): readonly (readonly [string, string])[] =>
  Object.values(sent(requests)).flatMap((request) => {
    const procedure = reader.procedures[request.procedure];
    if (procedure === undefined)
      return [[request.procedure, "no such procedure"] as const];
    const read = reader.decode(procedure.input, request.input);
    return read.kind === "decoded"
      ? []
      : [[request.procedure, read.why] as const];
  });

const readerIn = async (source: string): Promise<Reader> => {
  const protocol = (await import(
    `${source}/packages/protocol/src/index.ts`
  )) as typeof import("../../packages/protocol/src/index");
  return { procedures: protocol.PROCEDURES, decode: protocol.decodeWith };
};

const valueOf = (request: HomeRequest): unknown =>
  (request.input as { readonly value: unknown }).value;

const folders: string[] = [];

afterAll(async () => {
  for (const folder of folders)
    await rm(folder, { recursive: true, force: true });
});

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(`${tmpdir()}/tend-requests-`);
  folders.push(folder);
  return folder;
};

const git = (args: readonly string[]) =>
  Bun.spawnSync(["git", ...args], {
    cwd: ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });

const archived = async (tag: string): Promise<string> => {
  if (
    git(["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`]).exitCode !== 0
  )
    throw new Error(
      `${tag} is not in this clone: fetch the release tags with git fetch --tags`,
    );
  const folder = await scratch();
  const archive = Bun.spawn(
    [
      "git",
      "archive",
      "--format=tar",
      tag,
      "packages/protocol/src",
      "packages/world/src",
      "packages/programs/src",
      "tests/tracer/daemon.ts",
      "tooling/release",
    ],
    { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
  );
  const tar = Bun.spawn(["tar", "-x", "-C", folder], {
    stdin: archive.stdout,
    stderr: "pipe",
  });
  expect([
    await archive.exited,
    await tar.exited,
    await new Response(archive.stderr).text(),
  ]).toEqual([0, 0, ""]);
  return folder;
};

const PIN = "packages/world/src/install.ts";

const pinned = (version: string): Uint8Array =>
  new TextEncoder().encode(`export const VERSION_PIN = "${version}"\n`);

describe("what a release gate asks a Home", () => {
  test("this source reads every request a gate sends a Home built from it, the same through the file beside its build, and refuses each with a field it does not name", async () => {
    expect(
      refusedBy({ procedures: PROCEDURES, decode: decodeWith }, HOME_REQUESTS),
    ).toEqual([]);
    expect(
      sent(readBack(await render(realWorld().files, ROOT)).requests),
    ).toEqual(sent(HOME_REQUESTS));
    const named = Object.values(sent(HOME_REQUESTS)).filter(
      (request) => Object.keys(request.input as object).length > 0,
    );
    expect(
      named
        .filter(
          (request) =>
            decodeWith(
              PROCEDURES[request.procedure as keyof typeof PROCEDURES]
                .input as Decoder<unknown>,
              { ...(request.input as object), stranger: 1 },
            ).kind === "decoded",
        )
        .map((request) => request.procedure),
    ).toEqual([]);
  });

  test("a gate programs a Home with the stand-in programs and ladder the tracer writes", () => {
    const chosen = standingIn(EXECUTABLE, ["local", "devbox"]);
    const requests = sent(HOME_REQUESTS);
    expect(valueOf(requests.programs!)).toEqual(
      chosen.programs.map((listing) => ({ ...listing, on: true })),
    );
    expect(
      (
        valueOf(requests.ladders!) as readonly {
          readonly cards: readonly { readonly program?: string }[];
        }[]
      )[0]!.cards.map((card) => card.program),
    ).toEqual([...chosen.ladders[0]!.programs]);
  });

  test("a Home released as v0.0.8 reads every request a gate lays beside its build, programs and ladder included as v0.0.8 wrote them", async () => {
    const source = await archived("v0.0.8");
    const read = readBack(await render(realWorld().files, source));
    expect(read.version).toBe("0.0.8");
    expect(refusedBy(await readerIn(source), read.requests)).toEqual([]);
    const protocol = (await import(
      `${source}/packages/protocol/src/index.ts`
    )) as typeof import("../../packages/protocol/src/index");
    const tracer = (await import(
      `${source}/tests/tracer/daemon.ts`
    )) as typeof import("../../tests/tracer/daemon");
    const chosen = tracer.standingIn(EXECUTABLE, ["local", "devbox"]);
    const rung = (program: string) => ({
      program: protocol.ProgramName.spelled(program),
      credential: { kind: "own" as const },
      model: null,
      effort: null,
    });
    const ladders = chosen.ladders.flatMap((ladder) =>
      protocol.pairOfChain(
        protocol.LadderName.spelled(ladder.name),
        ladder.programs.map(rung),
        ladder.serves.map(protocol.RoleId.spelled),
        protocol.samePicked,
      ),
    );
    const asked = sent(read.requests);
    expect([valueOf(asked.programs!), valueOf(asked.ladders!)]).toEqual([
      chosen.programs.map((listing) => ({ ...listing, on: true })),
      ladders,
    ]);
  });

  test("this source and every tagged release that carries its own requests render through the path a release takes, and its own protocol reads every request", async () => {
    const tags = git(["tag", "--list", "v*"])
      .stdout.toString()
      .split("\n")
      .filter(
        (tag) =>
          tag !== "" &&
          git(["cat-file", "-e", `${tag}:tooling/release/requests.ts`])
            .exitCode === 0,
      );
    const sources = [ROOT, ...(await Promise.all(tags.map(archived)))];
    for (const source of sources) {
      const read = readBack(await render(realWorld().files, source));
      expect([
        source,
        refusedBy(await readerIn(source), read.requests),
      ]).toEqual([source, []]);
    }
  });

  test("a source with its own requests has them laid beside its build, one pinned to a release before them has the requests of its time, and any other is refused by name and version", async () => {
    const world = fakeWorld(FAKE_START);
    await world.files.writeAtomic(`/carries/${PIN}`, pinned("0.0.12"));
    await world.files.writeAtomic(
      sourceRequests("/carries"),
      new TextEncoder().encode("export const HOME_REQUESTS = {}\n"),
    );
    await world.files.writeAtomic(`/before/${PIN}`, pinned("0.0.9"));
    await world.files.writeAtomic(`/burned/${PIN}`, pinned("0.0.11"));
    expect(
      await Promise.all(
        ["/carries", "/before", "/burned", "/bare"].map((source) =>
          requestsOf(world.files, source),
        ),
      ),
    ).toEqual([
      { kind: "chosen", module: sourceRequests("/carries"), version: "0.0.12" },
      { kind: "chosen", module: BEFORE, version: "0.0.9" },
      {
        kind: "refused",
        why: "Tend 0.0.11 at /burned carries no tooling/release/requests.ts, and requests-before.ts speaks only for Tend 0.0.8, 0.0.9, 0.0.10",
      },
      { kind: "refused", why: `/bare pins no Tend version in ${PIN}` },
    ]);
  });

  test("an old source whose requests lack one a gate asks is refused by that request and its version, at render and when read beside its build", () => {
    const { start: _, ...short } = HOME_REQUESTS;
    expect(rendered(short, "0.0.12")).toEqual({
      kind: "refused",
      why: "Tend 0.0.12's requests offer no start, which a gate asks the Home of that build",
    });
    const whole = readBack(rendered(HOME_REQUESTS, "0.0.12"));
    expect(whole.version).toBe("0.0.12");
    const made = rendered(HOME_REQUESTS, "0.0.12");
    if (made.kind === "refused") throw new Error(made.why);
    const { start: __, ...lacking } = made.rendering.requests;
    expect(
      readRendered(
        { version: "0.0.12", requests: lacking },
        "/old/requests.json",
      ),
    ).toEqual({
      kind: "refused",
      why: "/old/requests.json (Tend 0.0.12) offers no start in the words a gate asks",
    });
  });

  test("a build without the file is refused before a Home is asked anything", async () => {
    expect(await requestsIn(fakeWorld(FAKE_START).files, "/bare")).toEqual({
      kind: "refused",
      why: "/bare carries no requests.json, the requests its Home reads",
    });
  });
});

const ONE: Rendered = {
  params: ["a", "b"],
  procedure: "p",
  input: { whole: "{{a}}", text: "{{a}}-{{b}}" },
};

const FILLS: readonly (readonly [string, Readonly<Record<string, unknown>>])[] =
  [
    ["single pass", { a: "{{b}}", b: "x" }],
    ["whole value", { a: { kept: 1 }, b: "x" }],
    ["missing value", { a: "1" }],
    ["extra value", { a: "1", b: "2", c: "3" }],
    ["value inside text that is no text", { a: 7, b: "x" }],
  ];

const bunFilled = (values: Readonly<Record<string, unknown>>): unknown => {
  try {
    return { input: fillIn("p", ONE, values).input };
  } catch (error) {
    return { refused: (error as Error).message };
  }
};

describe("filling a request from the file", () => {
  test("fills each value once by name, never rewrites a value, and refuses a missing or extra value or a non-text value inside text", () => {
    expect(FILLS.map(([, values]) => bunFilled(values))).toEqual([
      { input: { whole: "{{b}}", text: "{{b}}-x" } },
      {
        refused: '{{a}} sits inside text, and its value {"kept":1} is no text',
      },
      { refused: "p takes a, b, and was given a" },
      { refused: "p takes a, b, and was given a, b, c" },
      { refused: "{{a}} sits inside text, and its value 7 is no text" },
    ]);
  });

  test("the Python gates check the file up front and fill exactly as the Bun gates do", async () => {
    const folder = await scratch();
    const made = rendered(HOME_REQUESTS, "0.0.12");
    if (made.kind === "refused") throw new Error(made.why);
    await Bun.write(
      `${folder}/whole/requests.json`,
      JSON.stringify(made.rendering),
    );
    const { start: _, ...lacking } = made.rendering.requests;
    await Bun.write(
      `${folder}/short/requests.json`,
      JSON.stringify({ version: "0.0.12", requests: lacking }),
    );
    const python = Bun.spawnSync(
      [
        "python3",
        "-B",
        "-c",
        `
import json, pathlib, sys
from home_requests import PARAMS, filled, requests_of
folder = pathlib.Path(sys.argv[1])
requests = requests_of(folder / "whole")
samples = json.loads(sys.argv[2])
def attempt(run):
    try:
        procedure, body = run()
        return {"input": body}
    except ValueError as error:
        return {"refused": str(error)}
try:
    requests_of(folder / "short")
    short = None
except ValueError as error:
    short = str(error)
print(json.dumps({
    "params": PARAMS,
    "sent": {name: dict(zip(("procedure", "input"), filled(requests, name, values))) for name, values in samples.items()},
    "fills": [attempt(lambda values=values: filled({"p": json.loads(sys.argv[3])}, "p", values)) for _, values in json.loads(sys.argv[4])],
    "short": short,
}))
`,
        folder,
        JSON.stringify(SAMPLES),
        JSON.stringify(ONE),
        JSON.stringify(FILLS),
      ],
      { cwd: import.meta.dir, stdout: "pipe", stderr: "pipe" },
    );
    expect(python.stderr.toString()).toBe("");
    const read = readBack(made);
    expect(JSON.parse(python.stdout.toString())).toEqual({
      params: PARAMS,
      sent: sent(read.requests),
      fills: FILLS.map(([, values]) => bunFilled(values)),
      short: `${folder}/short/requests.json (Tend 0.0.12) offers no start in the words a gate asks`,
    });
  });
});

const GATES = new Bun.Glob("*.{ts,py,sh}");

const REQUEST_FILES = new Set([
  "requests.ts",
  "requests-before.ts",
  "requests-beside.ts",
]);

const TRACER = `${ROOT}/tests/tracer/daemon.ts`;

const tracerSenders = async (): Promise<ReadonlySet<string>> => {
  const text = await Bun.file(TRACER).text();
  const sections = text.split(/^export const /m).slice(1);
  return new Set(
    sections
      .filter((section) => /\/v1\/rpc\//.test(section))
      .map((section) => section.split(/[\s=:(]/)[0]!),
  );
};

describe("no gate asks a Home outside the requests file", () => {
  test("no release gate script names a procedure, posts to one by name, or calls a tracer helper that does", async () => {
    const names = new Set(Object.keys(PROCEDURES));
    const senders = await tracerSenders();
    expect(senders.has("programmed")).toBe(true);
    const found: string[] = [];
    for (const file of GATES.scanSync(import.meta.dir)) {
      if (file.endsWith(".test.ts") || REQUEST_FILES.has(file)) continue;
      const text = await Bun.file(`${import.meta.dir}/${file}`).text();
      for (const [, name] of text.matchAll(
        /["'`]([a-zA-Z]+(?:\.[a-zA-Z]+)+)["'`]/g,
      ))
        if (names.has(name!)) found.push(`${file} names ${name}`);
      for (const [posted] of text.matchAll(/\/v1\/rpc\/[a-zA-Z.]+/g))
        found.push(`${file} posts ${posted}`);
      for (const [, imported] of text.matchAll(
        /import \{([^}]*)\} from "[./]*tests\/tracer\/daemon"/g,
      )) {
        for (const one of imported!
          .split(",")
          .map((part) => part.trim().split(/\s+/)[0]!))
          if (senders.has(one)) found.push(`${file} calls ${one}`);
      }
    }
    expect(found).toEqual([]);
  });
});
