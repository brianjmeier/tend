import { describe, expect, test } from "bun:test";

import { parseRemote } from "./index";

describe("a remote", () => {
  test("is refused when git would misread it", () => {
    const refused = [
      "",
      "-uupload-pack=touch /tmp/x",
      "ssh://git.example/my hours.git",
      "git.example:hours\n",
      "git.example:\u0007hours",
      "tab\there",
    ];
    expect(refused.map((text) => parseRemote(text))).toEqual(
      refused.map((text) => ({ kind: "refused", name: "remote", text })),
    );
  });

  test("is taken as written when it is a URL, a host:path or a local path", () => {
    const taken = [
      "ssh://git.example/hours.git",
      "git.example:team/hours.git",
      "/srv/git/hours.git",
    ];
    expect<unknown[]>(taken.map((text) => parseRemote(text))).toEqual(taken);
  });
});
