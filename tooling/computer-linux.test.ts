import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  COMBINATIONS,
  heldTo,
  type Held,
  type List,
  MACHINES,
  missing,
  nameOf,
  PROMISES,
  type Result,
  tableOf,
  TRIES,
  triesEach,
  triesOn,
  type Try,
} from "../native/computer-linux/desktop/combinations";

const ROOT = resolve(import.meta.dir, "..");
const read = (file: string): Promise<string> =>
  Bun.file(`${ROOT}/${file}`).text();
const TEXT = await read(".github/workflows/computer-linux.yml");
const WORKFLOW = Bun.YAML.parse(TEXT) as {
  readonly permissions: unknown;
  readonly jobs: Readonly<
    Record<
      string,
      { readonly if?: string; readonly "continue-on-error"?: true }
    >
  >;
};

/** What each desktop brings when nothing is missed. */
const without =
  (list: List) =>
  ({ distro, manager }: Try, _nth: number, held: Held): Result => {
    const { ends } = COMBINATIONS.find(
      (one) => one.distro === distro && one.manager === manager,
    )!;
    const is =
      held === "screens" ? held : ends === "supported" ? list : "refused";
    return { ends: is, kept: PROMISES[is], broken: 0 };
  };
const whole = without("whole");

describe("a Linux desktop nobody checked never passes for one that was", () => {
  test("each distro is tried on X11 and on Wayland", () => {
    for (const distro of ["debian", "ubuntu", "arch", "nixos"]) {
      const of = COMBINATIONS.filter((one) => one.distro === distro);
      expect(of.some(({ ends }) => ends === "supported")).toBe(true);
      expect(of.some(({ names }) => names === "runs on Wayland")).toBe(true);
    }
  });

  test("whole results pass, and one that is gone, short, broken or of the other kind does not", () => {
    expect(missing("whole", 2, whole)).toEqual([]);
    expect(missing("short", 2, without("short"))).toEqual([]);
    // A short list does not stand in for the whole one.
    expect(missing("whole", 1, without("short"))).not.toEqual([]);
    const first = TRIES[0]!;
    const supported = whole(first, 1, "promises");
    const wrong: readonly (Result | null)[] = [
      null,
      { ...supported, broken: -1 },
      { ...supported, broken: undefined } as unknown as Result,
      { ...supported, kept: PROMISES.whole - 1 },
      { ...supported, kept: PROMISES.whole - 1, broken: 1 },
      { ends: "refused", kept: PROMISES.refused, broken: 0 },
    ];
    for (const result of wrong)
      expect(
        missing("whole", 2, (one, nth, held) =>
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

  test("a missing or invalid try count must not turn an empty result into a pass", () => {
    for (const count of [undefined, "", "0", "-1", "0.1", "xyz", "6"])
      expect(() => triesEach(count)).toThrow("1 to 5");
    expect(triesEach("1")).toBe(1);
    expect(triesEach("5")).toBe(5);
  });

  test("the table for people counts whole tries only, and no miss", () => {
    const [first] = TRIES;
    const table = tableOf("whole", 3, (one, nth, held) =>
      nameOf(one) === nameOf(first!) && nth === 1 && held === "promises"
        ? null
        : whole(one, nth, held),
    );
    expect(table.match(/\| 2 of 3 \|/g)).toHaveLength(1);
    expect(table.match(/\| 3 of 3 \|/g)).toHaveLength(
      TRIES.flatMap((one) => heldTo("whole", one)).length - 1,
    );
  });

  test("the machines of CI try each desktop once between them, and none tries two that take long", () => {
    const all = MACHINES.map(triesOn);
    expect(all.flat().map(nameOf).sort()).toEqual(TRIES.map(nameOf).sort());
    for (const one of all)
      expect(
        one.filter((each) => whole(each, 1, "promises").ends === "whole"),
      ).toHaveLength(1);
  });

  test("the script counts as many promises as it has to keep", async () => {
    const script = await read("native/computer-linux/desktop/promises.ts");
    expect(script).toContain('over("whole")');
    expect(script).toContain('over("short")');
    expect(script).toContain('over("refused")');
  });
});

test("the helper gives the keyboard to no window but back to the person's, and never holds theirs", async () => {
  // The one function that may ask for it, to learn whether another program holds it, and that lets it go at once.
  const ASKS = /^( *)(?:pub(?:\(crate\))? )?fn is_keyboard_held\b[^]*?^\1\}$/gm;
  // The one that gives it back once a window that a Tendy opened from behind took it. Its own tests say to which window.
  const GIVES = /^( *)fn gives\b[^;]*?\{[^]*?^\1\}$/gm;
  const files = new Bun.Glob("native/computer-linux/src/*.rs");
  const [asking, giving]: [string[], string[]] = [[], []];
  for await (const file of files.scan(ROOT)) {
    const [code] = (await read(file)).split("#[cfg(test)]");
    asking.push(...(code!.match(ASKS) ?? []));
    if (file.endsWith("/keyboard.rs"))
      giving.push(...(code!.match(GIVES) ?? []));
    const rest = code!.replace(ASKS, "");
    expect(
      file.endsWith("/keyboard.rs") ? rest.replace(GIVES, "") : rest,
      file,
    ).not.toMatch(/set_input_focus|grab_keyboard|xi_grab_device/);
  }
  expect(asking.length).toBeLessThan(2);
  for (const code of asking) {
    expect(code.match(/\bgrab_keyboard\(/g)).toHaveLength(1);
    expect(code).toContain("GrabMode::SYNC");
    expect(code).toContain("ungrab_keyboard(");
    expect(code).not.toMatch(/set_input_focus|xi_grab_device/);
  }
  expect(giving).toHaveLength(1);
  for (const code of giving) {
    expect(code.match(/\bset_input_focus\(/g)).toHaveLength(1);
    expect(code).not.toMatch(/grab_keyboard|xi_grab_device/);
  }
});

describe("GitHub tries them, and a person's Mac never does", () => {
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
