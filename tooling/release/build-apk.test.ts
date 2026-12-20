import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const attempt = (cause: string, succeedsOn: number) => {
  const folder = mkdtempSync(join(tmpdir(), "tend-build-apk-"));
  try {
    writeFileSync(
      join(folder, "bun"),
      `#!/bin/bash
[[ "$*" == 'apps/phone/src/android-beta.ts 1078' ]] || exit 2
echo attempt >> attempts
if [[ $(grep -c "^attempt$" attempts) -eq ${succeedsOn} ]]; then exit 0; fi
echo "$CAUSE" >&2
exit 7
`,
      { mode: 0o700 },
    );
    writeFileSync(
      join(folder, "sleep"),
      '#!/bin/bash\necho "sleep $1" >> attempts\n',
      { mode: 0o700 },
    );
    writeFileSync(join(folder, "attempts"), "");
    const done = Bun.spawnSync(
      ["bash", join(import.meta.dir, "build-apk.sh"), "1078"],
      {
        cwd: folder,
        env: { CAUSE: cause, PATH: `${folder}:/usr/bin:/bin`, TMPDIR: folder },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    return [
      done.exitCode,
      readFileSync(join(folder, "attempts"), "utf8").trim().split("\n"),
    ];
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

const throttled =
  "Could not GET 'https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/a.pom'. Received status code 429 from server: Too Many Requests";

test("a throttled Maven download can recover before the APK is built", () => {
  expect(attempt(throttled, 2)).toEqual([
    0,
    ["attempt", "sleep 20", "attempt"],
  ]);
  expect(attempt(throttled, 4)).toEqual([
    7,
    ["attempt", "sleep 20", "attempt", "sleep 60", "attempt"],
  ]);
});

test("compilation failures and unrelated server failures never retry", () => {
  for (const why of [
    "Compilation failed",
    throttled.replace("429", "403"),
    throttled.replace("repo.maven.apache.org", "other.invalid"),
  ]) {
    expect(attempt(why, 2)).toEqual([7, ["attempt"]]);
  }
});
