import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  COMBINATIONS,
  heldTo,
  type Held,
  machines,
  missing,
  nameOf,
  PROMISES,
  type Result,
  tableOf,
  tries,
  type Try,
} from "../native/computer-linux/desktop/combinations";

const ROOT = resolve(import.meta.dir, "..");
const read = (file: string): Promise<string> =>
  Bun.file(`${ROOT}/${file}`).text();
const TEXT = await read(".github/workflows/computer-linux.yml");
const WORKFLOW = Bun.YAML.parse(TEXT) as {
  readonly permissions: unknown;
  readonly on: Readonly<
    Record<string, { readonly paths?: readonly string[] } | null>
  >;
  readonly jobs: Readonly<
    Record<
      string,
      { readonly if?: string; readonly "continue-on-error"?: true }
    >
  >;
};

const whole = ({ distro, manager }: Try, _nth: number, held: Held): Result => {
  if (held === "screens")
    return { ends: held, kept: PROMISES.screens, broken: 0 };
  const { ends } = COMBINATIONS.find(
    (one) => one.distro === distro && one.manager === manager,
  )!;
  return { ends, kept: PROMISES[ends], broken: 0 };
};

describe("a Linux desktop nobody checked never passes for one that was", () => {
  test("each distro is tried on X11 and on Wayland with every change", () => {
    for (const distro of ["debian", "ubuntu", "arch", "nixos"])
      expect(
        COMBINATIONS.filter((one) => one.often && one.distro === distro).map(
          ({ ends, names }) => [ends, names],
        ),
      ).toEqual([
        ["supported", ""],
        ["refused", "runs on Wayland"],
      ]);
  });

  test("whole results pass, and one that is gone, short, broken or of the other kind does not", () => {
    expect(missing("all", 2, whole)).toEqual([]);
    const first = tries("all")[0]!;
    const supported = whole(first, 1, "promises");
    const wrong: readonly (Result | null)[] = [
      null,
      { ...supported, kept: PROMISES.supported - 1 },
      { ...supported, kept: PROMISES.supported - 1, broken: 1 },
      { ends: "refused", kept: PROMISES.refused, broken: 0 },
    ];
    for (const result of wrong)
      expect(
        missing("often", 2, (one, nth, held) =>
          nth === 2 &&
          held === "promises" &&
          one.manager === first.manager &&
          one.distro === first.distro &&
          one.arch === first.arch
            ? result
            : whole(one, nth, held),
        ),
      ).toHaveLength(1);
  });

  test("the table for people counts whole tries only, and each machine of CI is listed once", () => {
    const [first] = tries("all");
    const table = tableOf("all", 3, (one, nth, held) =>
      nameOf(one) === nameOf(first!) && nth === 1 && held === "promises"
        ? null
        : whole(one, nth, held),
    );
    expect(table.match(/\| 2 of 3 \|/g)).toHaveLength(1);
    expect(table.match(/\| 3 of 3 \|/g)).toHaveLength(
      tries("all").flatMap(heldTo).length - 1,
    );
    const names = machines("all").map(({ distro, arch }) => distro + arch);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toHaveLength(7);
  });

  test("the script counts as many promises as it has to keep", async () => {
    const script = await read("native/computer-linux/desktop/promises.ts");
    expect(script).toContain('over("supported")');
    expect(script).toContain('over("refused")');
  });
});

describe("GitHub tries them, and a person's Mac never does", () => {
  test("a change to computer use starts it, on a pull request and on main", () => {
    for (const event of ["pull_request", "push"])
      expect(WORKFLOW.on[event]?.paths).toEqual(
        expect.arrayContaining([
          "toolkits/computer/**",
          "native/computer-linux/**",
          ".github/workflows/computer-linux.yml",
        ]),
      );
    expect(WORKFLOW.on).toHaveProperty("schedule");
  });

  test("nothing may fail unseen, and the last job looks even when a try failed", () => {
    expect(TEXT).not.toContain("continue-on-error");
    expect(WORKFLOW.jobs.every?.if).toBe("${{ !cancelled() }}");
    expect(TEXT).not.toMatch(/secrets\.|pull_request_target|id-token/);
    expect(WORKFLOW.permissions).toEqual({ contents: "read" });
  });

  test("every action and every image is pinned", async () => {
    const used = [...TEXT.matchAll(/uses: (\S+)/g)].map((found) => found[1]!);
    expect(used.filter((one) => !/@[a-f0-9]{40}$/.test(one))).toEqual([]);
    const files = new Bun.Glob(
      "native/computer-linux/desktop/images/*.Dockerfile",
    );
    for await (const file of files.scan(ROOT)) {
      const from = [
        ...(await read(file)).matchAll(/^(?:FROM|ARG BASE=)\s*(\S+)/gm),
      ]
        .map((found) => found[1]!)
        .filter((one) => one !== "$BASE");
      expect(from.length).toBeGreaterThan(0);
      expect(from.filter((one) => !/@sha256:[a-f0-9]{64}$/.test(one))).toEqual(
        [],
      );
    }
  });

  test("neither the checks a person runs nor their Mac's run for GitHub starts a desktop", async () => {
    for (const file of ["verify", "tests", "checks", "mac-ci"])
      expect(await read(`tooling/${file}.ts`)).not.toContain("computer-linux");
  });
});
