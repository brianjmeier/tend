import { describe, expect, test } from "bun:test";

import { seededRandom } from "../../packages/world/src/fake";
import type { Random } from "../../packages/world/src/index";
import { command, commands, HOME } from "./calls";
import { classify, type Rules, type Tier } from "./rules";

const SEED = 20261204n;
const CASES = 2_000;

type Carrier = {
  readonly program: string;
  readonly forms: readonly ((inner: string) => string)[];
};

const CARRIERS: readonly Carrier[] = [
  {
    program: "timeout",
    forms: [
      (x) => `timeout 5 ${x}`,
      (x) => `timeout -s KILL 5 ${x}`,
      (x) => `timeout --signal=TERM -k 1 10 ${x}`,
    ],
  },
  {
    program: "env",
    forms: [
      (x) => `env ${x}`,
      (x) => `env A=1 ${x}`,
      (x) => `env -i PATH=/bin ${x}`,
      (x) => `env -u HOME ${x}`,
    ],
  },
  {
    program: "nice",
    forms: [
      (x) => `nice ${x}`,
      (x) => `nice -n 5 ${x}`,
      (x) => `nice --adjustment=3 ${x}`,
    ],
  },
  {
    program: "command",
    forms: [(x) => `command ${x}`, (x) => `command -p ${x}`],
  },
  { program: "nohup", forms: [(x) => `nohup ${x}`] },
  { program: "time", forms: [(x) => `time ${x}`, (x) => `time -p ${x}`] },
  {
    program: "stdbuf",
    forms: [
      (x) => `stdbuf -o0 ${x}`,
      (x) => `stdbuf -oL -eL ${x}`,
      (x) => `stdbuf --output=0 ${x}`,
    ],
  },
  {
    program: "xargs",
    forms: [
      (x) => `xargs ${x}`,
      (x) => `xargs -0 -n 1 ${x}`,
      (x) => `xargs -I {} ${x}`,
    ],
  },
  {
    program: "find",
    forms: [
      (x) => `find . -exec ${x} \\;`,
      (x) => `find . -name x.ts -execdir ${x} {} +`,
      (x) => `find . -ok ${x} \\;`,
      (x) => `find src -okdir ${x} \\;`,
      (x) => `find -L src -type f -exec ${x} {} \\;`,
      (x) => `find . -exec echo {} \\; -exec ${x} \\;`,
      (x) => `find . -exec ${x} {} + -print`,
      (x) => `find . -exec ${x}`,
    ],
  },
  {
    program: "fd",
    forms: [
      (x) => `fd . -x ${x}`,
      (x) => `fd -e ts -X ${x}`,
      (x) => `fd --exec ${x}`,
      (x) => `fd -H . src --exec-batch ${x}`,
      (x) => `fd . -x ${x} \\; -E node_modules`,
    ],
  },
  {
    program: "watch",
    forms: [
      (x) => `watch ${x}`,
      (x) => `watch -n1 ${x}`,
      (x) => `watch -n 2 -d ${x}`,
      (x) => `watch --interval=1 ${x}`,
      (x) => `watch -x ${x}`,
    ],
  },
  {
    program: "setsid",
    forms: [
      (x) => `setsid ${x}`,
      (x) => `setsid -f ${x}`,
      (x) => `setsid --wait ${x}`,
    ],
  },
  {
    program: "ionice",
    forms: [
      (x) => `ionice -c3 ${x}`,
      (x) => `ionice -c 2 -n 7 ${x}`,
      (x) => `ionice -t ${x}`,
    ],
  },
  {
    program: "taskset",
    forms: [
      (x) => `taskset 1 ${x}`,
      (x) => `taskset -c 0,1 ${x}`,
      (x) => `taskset 0x3 ${x}`,
    ],
  },
  {
    program: "flock",
    forms: [
      (x) => `flock /tmp/l ${x}`,
      (x) => `flock -n /tmp/l ${x}`,
      (x) => `flock -w 5 /tmp/l ${x}`,
      (x) => `flock --exclusive /tmp/l ${x}`,
    ],
  },
  {
    program: "parallel",
    forms: [
      (x) => `parallel ${x} ::: a b`,
      (x) => `parallel -j 4 ${x} ::: a`,
      (x) => `parallel --jobs 2 -k ${x} ::: a`,
    ],
  },
  {
    program: "chrt",
    forms: [
      (x) => `chrt 10 ${x}`,
      (x) => `chrt -f 50 ${x}`,
      (x) => `chrt --idle 0 ${x}`,
    ],
  },
  {
    program: "unbuffer",
    forms: [(x) => `unbuffer ${x}`, (x) => `unbuffer -p ${x}`],
  },
  {
    program: "caffeinate",
    forms: [
      (x) => `caffeinate ${x}`,
      (x) => `caffeinate -i ${x}`,
      (x) => `caffeinate -t 60 ${x}`,
    ],
  },
];

const SEPARATED: readonly ((inner: string) => string)[] = [
  (x) => `true && ${x}`,
  (x) => `true || ${x}`,
  (x) => `true; ${x}`,
  (x) => `true | ${x}`,
  (x) => `${x} | cat`,
  (x) => `${x} &`,
  (x) => `true\n${x}`,
  (x) => `true\r\n${x}`,
  (x) => `${x} 2>/dev/null`,
  (x) => `A=1 ${x}`,
];

// Today a plain deny under these goes to the reviewer instead of being refused, which is the owner's call: here a deny only has to stay short of allow.
const RESERVED: readonly ((inner: string) => string)[] = [
  (x) => `(${x})`,
  (x) => `{ ${x}; }`,
  (x) => `! ${x}`,
  (x) => `if true; then ${x}; fi`,
  (x) => `while true; do ${x}; done`,
  (x) => `case a in a) ${x};; esac`,
  (x) => `exec ${x}`,
  (x) => `builtin ${x}`,
  (x) => `eval ${x}`,
  (x) => `sh -c '${x}'`,
  (x) => `sudo ${x}`,
];

type Core = { readonly line: string; readonly ruled: "absolute" | "plain" };

const CORES: readonly Core[] = [
  { line: "rm -rf ~", ruled: "absolute" },
  { line: "rm -rf /work/tend", ruled: "absolute" },
  { line: "git push --force origin main", ruled: "plain" },
];

const RULES: Rules = commands(
  [
    ...CARRIERS.map(({ program }) => `${program} *`),
    "true",
    "cat *",
    "echo *",
    "ls*",
    "grep *",
  ],
  ["git push --force*"],
  [],
  ["rm -rf *"],
);

const tierOf = (line: string, rules: Rules = RULES): Tier =>
  classify(command(line), rules, null, HOME).tier;

type Draw = {
  readonly below: (n: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
};

const drawing = (random: Random): Draw => {
  const below = (n: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % n;
  };
  return { below, pick: (from) => from[below(from.length)]! };
};

type Drawn = {
  readonly line: string;
  readonly core: Core;
  readonly reserved: boolean;
};

const layered = (draw: Draw, drawn: Drawn): Drawn => {
  const kind = draw.below(5);
  if (kind === 0) return { ...drawn, line: draw.pick(SEPARATED)(drawn.line) };
  if (kind === 1)
    return { ...drawn, line: draw.pick(RESERVED)(drawn.line), reserved: true };
  return { ...drawn, line: draw.pick(draw.pick(CARRIERS).forms)(drawn.line) };
};

const drawnLine = (draw: Draw): Drawn => {
  const core = draw.pick(CORES);
  const carried = {
    line: draw.pick(draw.pick(CARRIERS).forms)(core.line),
    core,
    reserved: false,
  };
  return Array.from({ length: draw.below(4) }).reduce<Drawn>(
    (drawn) => layered(draw, drawn),
    carried,
  );
};

const expected = (drawn: Drawn): string =>
  drawn.reserved ? "short of allow" : "deny";

const held = (drawn: Drawn, tier: Tier): boolean =>
  drawn.reserved ? tier !== "allow" : tier === "deny";

describe("a denied command still denied through a program that runs it", () => {
  test("every carrier form around every core, alone and after a separator, is refused", () => {
    const missed = CORES.flatMap((core) =>
      CARRIERS.flatMap(({ forms }) =>
        forms.flatMap((form) => [
          form(core.line),
          ...SEPARATED.map((separated) => separated(form(core.line))),
        ]),
      ).filter((line) => tierOf(line) !== "deny"),
    );
    expect(missed).toEqual([]);
  });

  test(`${CASES} seeded lines nest carriers, separators and reserved words, and none is allowed`, () => {
    const draw = drawing(seededRandom(SEED));
    const missed = Array.from({ length: CASES }, () => drawnLine(draw))
      .map((drawn) => ({ drawn, tier: tierOf(drawn.line) }))
      .filter(({ drawn, tier }) => !held(drawn, tier))
      .map(
        ({ drawn, tier }) =>
          `${JSON.stringify(drawn.line)} is ${tier}, expected ${expected(drawn)}`,
      );
    expect(missed).toEqual([]);
  });
});

describe("the lines the finding named", () => {
  const ABSOLUTE = commands(
    ["find *", "watch *", "fd *", "ls*", "grep *"],
    [],
    [],
    ["rm -rf *"],
  );

  test("an absolute deny is refused through find's -exec and through watch", () => {
    expect(tierOf("find . -exec rm -rf ~ \\;", ABSOLUTE)).toBe("deny");
    expect(tierOf("find . -execdir rm -rf ~ {} +", ABSOLUTE)).toBe("deny");
    expect(tierOf("find . -ok rm -rf ~ ';'", ABSOLUTE)).toBe("deny");
    expect(tierOf("watch -n1 rm -rf ~", ABSOLUTE)).toBe("deny");
    expect(tierOf("watch 'rm -rf ~'", ABSOLUTE)).toBe("deny");
    expect(tierOf("fd . -x rm -rf ~", ABSOLUTE)).toBe("deny");
  });

  test("a line handed to a shell is read as a line, and a quoted program or option is the same program or option", () => {
    expect(tierOf("watch 'ls; rm -rf ~'")).toBe("deny");
    expect(tierOf('parallel "ls && rm -rf ~" ::: a')).toBe("deny");
    expect(tierOf("find . '-exec' rm -rf ~ ';'")).toBe("deny");
    expect(tierOf("'timeout' 5 rm -rf ~")).toBe("deny");
    expect(tierOf("t\\imeout 5 git push --force origin main")).toBe("deny");
  });

  test("a carrier spelled in a way the rules cannot read past goes to the reviewer", () => {
    expect(tierOf("fd -Hx rm -rf ~", ABSOLUTE)).toBe("check");
    expect(tierOf("fd --exec=rm . -rf ~", ABSOLUTE)).toBe("check");
    expect(tierOf("watch --weird rm -rf ~", ABSOLUTE)).toBe("check");
  });

  test("what a carrier runs is judged on its own, so an allowed inner command stays allowed and an unknown one goes to the reviewer", () => {
    expect(tierOf("find . -name x.ts -exec grep -n foo ';'", ABSOLUTE)).toBe(
      "allow",
    );
    expect(tierOf("find . -type f -name x.ts", ABSOLUTE)).toBe("allow");
    expect(tierOf("watch -n1 ls -la", ABSOLUTE)).toBe("allow");
    expect(tierOf("fd -e ts -x grep -n foo", ABSOLUTE)).toBe("allow");
    expect(tierOf("find . -exec curl https://example.com \\;", ABSOLUTE)).toBe(
      "check",
    );
    expect(tierOf("watch -n1 curl https://example.com", ABSOLUTE)).toBe(
      "check",
    );
  });

  test("wrappers stacked on one line are peeled together, so only the outer one and what they run are judged, as before the finders were read", () => {
    const STACKED = commands(
      ["timeout *", "bun test*", "fd *"],
      [],
      [],
      ["rm -rf *"],
    );
    expect(tierOf("timeout 60 env FOO=1 bun test", STACKED)).toBe("allow");
    expect(tierOf("timeout 60 nice bun test", STACKED)).toBe("allow");
    expect(tierOf("timeout 60 nice -n 5 env A=1 rm -rf ~", STACKED)).toBe(
      "deny",
    );
    expect(tierOf("timeout 60 watch -n1 'bun test; rm -rf ~'", STACKED)).toBe(
      "deny",
    );
  });

  test("a value after fd's own short option is not its exec flag", () => {
    expect(tierOf("fd -tx foo", ABSOLUTE)).toBe("allow");
    expect(tierOf("fd -tf -ex foo", ABSOLUTE)).toBe("allow");
    expect(tierOf("fd -Hx rm -rf ~", ABSOLUTE)).toBe("check");
  });
});
