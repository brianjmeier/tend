import { expect, test } from "bun:test";

import {
  buildCalled,
  candidateDigest,
  candidateIdOf,
  releasePage,
} from "./candidate";

const CANDIDATE = "0.0.26+872.ab12cd34.0123456789ab";

test("a build cut from main names its commit, and its files stay on that candidate's page", () => {
  expect(candidateIdOf(CANDIDATE)).toEqual({
    commits: "872",
    commit: "ab12cd34",
  });
  expect(
    candidateDigest({ commits: "872", commit: "ab12cd34" }, "0123456789ab"),
  ).toBe("872.ab12cd34.0123456789ab");
  expect(releasePage(CANDIDATE)).toBe("candidate-ab12cd34");
  expect(buildCalled(CANDIDATE)).toBe("0.0.26 (ab12cd34)");
});

test("any other build goes by its version", () => {
  for (const build of ["0.0.25+31efaa674eee", "0.0.25", "0.0.25+8.ab.cd"]) {
    expect(candidateIdOf(build)).toBeNull();
    expect(releasePage(build)).toBe("v0.0.25");
    expect(buildCalled(build)).toBe("0.0.25");
  }
});
