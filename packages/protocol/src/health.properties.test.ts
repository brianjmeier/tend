import { describe, expect, test } from "bun:test";

import { seededRandom } from "../../world/src/fake";
import type { Random } from "../../world/src/index";
import cases from "./version-order-cases.json";
import { BuildId, newerBuild, newerVersion } from "./health";

const CASES = 4_000;
const SEED = 20261204n;

type Draw = {
  readonly below: (n: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
  readonly coin: () => boolean;
};

const drawing = (random: Random): Draw => {
  const below = (n: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % n;
  };
  return {
    below,
    pick: (from) => from[below(from.length)]!,
    coin: () => below(2) === 0,
  };
};

const CORES = [
  "0",
  "1",
  "2",
  "10",
  "9007199254740992",
  "9007199254740993",
  "18446744073709551615",
] as const;
const PRE = [
  "0",
  "1",
  "2",
  "10",
  "a",
  "b",
  "rc",
  "a-b",
  "00a",
  "9007199254740993",
] as const;
const META = ["", "+0123456789ab", "+ffff.01", "+x-y"] as const;
const BROKEN = [
  "1.0",
  "1.0.0.0",
  "v1.0.0",
  "01.0.0",
  "1.0.0-",
  "1.0.0-01",
  "1.0.0-a..b",
  "1.0.0-a.",
  "1.0.0+",
  "1.0.0+a+b",
  "1.0.0-rc_1",
  "18446744073709551616.0.0",
  "next",
] as const;

const versionDrawn = (draw: Draw): string => {
  const core = Array.from({ length: 3 }, () => draw.pick(CORES)).join(".");
  const pre = Array.from({ length: draw.below(4) }, () => draw.pick(PRE)).join(
    ".",
  );
  return `${core}${pre === "" ? "" : `-${pre}`}${draw.pick(META)}`;
};

const isLevel = (one: string, other: string): boolean =>
  !newerVersion(one, other) && !newerVersion(other, one);

describe("which version is newer, judged by the cases Rust's updater reads too", () => {
  test.each(cases.cases)("$name", (row) => {
    expect(newerVersion(row.candidate, row.than)).toBe(row.newer);
  });

  test.each(
    cases.cases.filter(
      (row) =>
        !row.candidate.includes("+") &&
        !row.than.includes("+") &&
        BuildId.parse(row.candidate).kind === "id" &&
        BuildId.parse(row.than).kind === "id",
    ),
  )("as builds, $name", (row) => {
    expect(
      newerBuild(BuildId.spelled(row.candidate), BuildId.spelled(row.than)),
    ).toBe(row.newer);
  });

  // A build's name is its version, a plus and a digest in the BuildId grammar, which admits '_' and a second '+' that semver's build metadata refuses; the state document orders builds by the version alone.
  test("a build is ordered by its version, whatever digest the build's grammar lets follow it", () => {
    expect([
      newerBuild(BuildId.spelled("0.1.51+a_b"), BuildId.spelled("0.1.50+c")),
      newerBuild(BuildId.spelled("0.1.51+a+b"), BuildId.spelled("0.1.50")),
      newerBuild(BuildId.spelled("0.1.50+zzz"), BuildId.spelled("0.1.50+aaa")),
    ]).toEqual([true, true, false]);
  });
});

describe("which version is newer, over drawn versions", () => {
  const draw = drawing(seededRandom(SEED));
  const triples = Array.from(
    { length: CASES },
    () => [versionDrawn(draw), versionDrawn(draw), versionDrawn(draw)] as const,
  );

  test("no version is newer than itself", () => {
    expect(triples.filter(([one]) => newerVersion(one, one))).toEqual([]);
  });

  test("of two versions at most one is newer", () => {
    expect(
      triples.filter(
        ([one, other]) => newerVersion(one, other) && newerVersion(other, one),
      ),
    ).toEqual([]);
  });

  test("newer than something newer is newer still", () => {
    expect(
      triples.filter(
        ([one, two, three]) =>
          newerVersion(one, two) &&
          newerVersion(two, three) &&
          !newerVersion(one, three),
      ),
    ).toEqual([]);
  });

  test("two versions level with a third are level with each other, so the order ranks every version", () => {
    expect(
      triples.filter(
        ([one, two, three]) =>
          isLevel(one, two) && isLevel(two, three) && !isLevel(one, three),
      ),
    ).toEqual([]);
  });

  test("build metadata never moves a version", () => {
    expect(
      triples.filter(
        ([one, two]) =>
          newerVersion(one, two) !==
          newerVersion(one.split("+")[0]!, two.split("+")[0]!),
      ),
    ).toEqual([]);
  });

  test("a version semver refuses is never newer and never older", () => {
    expect(
      triples.flatMap(([one]) =>
        BROKEN.filter(
          (broken) => newerVersion(broken, one) || newerVersion(one, broken),
        ).map((broken) => [broken, one]),
      ),
    ).toEqual([]);
  });
});
