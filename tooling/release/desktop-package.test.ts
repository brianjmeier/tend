import { expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const pack = (failAt: "fixture" | "candidate") => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "tend-pack-output-")));
  try {
    const run = join(dir, "runner");
    const previous = join(run, "current");
    mkdirSync(previous, { recursive: true });
    const baseline = "1".repeat(40);
    const program = (name: string, body: string) =>
      writeFileSync(join(dir, name), "#!/bin/bash\nset -eu\n" + body, {
        mode: 0o700,
      });
    program("git", 'echo "$BASELINE"');
    program(
      "bun",
      `
stage=candidate
if [[ "$PWD" = "$RUNNER_TEMP/current" ]]; then stage=fixture; fi
awk 'BEGIN { for (i=0;i<6000;i++) print "     1000  shipped/file-" i }'
if [[ "$stage" = "$FAIL_AT" ]]; then
  echo "last detail for $stage"
  echo "cannot build $stage" >&2
  exit 23
fi
out=.cache/tend/build/0.0.0+abcd
mkdir -p "$out"/{Tend.app,macos-arm64,code}
touch "$out"/{manifest.json,macos-arm64.tar.gz}
echo "built $stage"
`,
    );
    const result = Bun.spawnSync(
      ["/bin/bash", join(import.meta.dir, "desktop-package.sh")],
      {
        cwd: dir,
        env: {
          PATH: dir + ":/bin:/usr/bin",
          RUNNER_TEMP: run,
          TARGET: "macos-arm64",
          CURRENT: "0.0.0",
          VERSION: "0.0.1",
          BASELINE: baseline,
          RELEASE: "false",
          PUBLISHED: "false",
          FAIL_AT: failAt,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    return {
      code: result.exitCode,
      output: result.stdout.toString() + result.stderr.toString(),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test.each(["fixture", "candidate"] as const)(
  "a large desktop inventory leaves the %s failure and its exit code visible in CI",
  (stage) => {
    const { code, output } = pack(stage);
    expect(code).toBe(23);
    expect(output).toContain("cannot build " + stage);
    expect(output).toContain("last detail for " + stage);
    expect(output.length).toBeLessThan(4096);
    if (stage === "candidate") expect(output).toContain("built fixture");
  },
);
