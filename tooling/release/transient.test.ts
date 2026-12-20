import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const attempt = (cause: string, succeedsOn: number) => {
  const folder = mkdtempSync(join(tmpdir(), "tend-transient-"));
  try {
    writeFileSync(
      join(folder, "download"),
      `#!/bin/bash
[[ "$*" == 'one two' ]] || exit 2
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
      ["bash", join(import.meta.dir, "transient.sh"), "download", "one", "two"],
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

const passing = {
  docker:
    "ERROR: failed to solve: ubuntu:22.04: failed to resolve source metadata for docker.io/library/ubuntu:22.04: failed to authorize: failed to fetch oauth token: unexpected status from POST request to https://auth.docker.io/token: 429 Too Many Requests: too many failed login attempts for username or IP address",
  dockerAnonymous:
    "ERROR: failed to solve: ubuntu:24.04: failed to resolve source metadata for docker.io/library/ubuntu:24.04: failed to authorize: failed to fetch anonymous token: unexpected status from GET request to https://auth.docker.io/token?scope=repository%3Alibrary%2Fubuntu%3Apull&service=registry.docker.io: 429 Too Many Requests",
  mirrorToken:
    "ERROR: failed to solve: public.ecr.aws/docker/library/ubuntu:24.04: failed to resolve source metadata for public.ecr.aws/docker/library/ubuntu:24.04: failed to authorize: failed to fetch anonymous token: unexpected status from GET request to https://public.ecr.aws/token/?scope=repository%3Adocker%2Flibrary%2Fubuntu%3Apull&service=public.ecr.aws: 429 Too Many Requests",
  mirrorHead:
    "ERROR: failed to solve: public.ecr.aws/docker/library/fedora:43: failed to resolve source metadata for public.ecr.aws/docker/library/fedora:43: unexpected status from HEAD request to https://public.ecr.aws/v2/docker/library/fedora/manifests/43: 429 Too Many Requests",
  mirrorBlob:
    "ERROR: failed to solve: failed to copy: httpReadSeeker: failed open: unexpected status code https://public.ecr.aws/v2/docker/library/fedora/blobs/sha256:0123: 429 Too Many Requests\ntoomanyrequests: Rate exceeded",
  pullLimit:
    "Error response from daemon: toomanyrequests: You have reached your unauthenticated pull rate limit. https://www.docker.com/increase-rate-limit",
  mirror:
    "E: Failed to fetch http://security.ubuntu.com/ubuntu/dists/noble-security/universe/binary-amd64/Packages.gz  File has unexpected size (1637333 != 1639187). Mirror sync in progress? [IP: 91.189.91.83 80]",
  hash: "E: Failed to fetch http://archive.ubuntu.com/ubuntu/dists/jammy-updates/main/binary-arm64/by-hash/SHA256/abc  Hash Sum mismatch",
  sdk: "Warning: An error occurred while preparing SDK package Android Emulator: Error reading Zip content from a SeekableByteChannel.",
};

test.each(Object.entries(passing))(
  "a %s failure retries, then gives up with the command's status",
  (_, cause) => {
    expect(attempt(cause, 2)).toEqual([0, ["attempt", "sleep 20", "attempt"]]);
    expect(attempt(cause, 4)).toEqual([
      7,
      ["attempt", "sleep 20", "attempt", "sleep 60", "attempt"],
    ]);
  },
);

test("a failure of the work itself never retries", () => {
  for (const cause of [
    "E: Unable to locate package libwebkit2gtk-4.1-0",
    "Error: Failed to find package 'emulator-nightly'",
    "ERROR: failed to solve: public.ecr.aws/docker/library/ubuntu:99.04: public.ecr.aws/docker/library/ubuntu:99.04: not found",
    passing.docker.replace("429 Too Many Requests", "401 Unauthorized"),
  ]) {
    expect(attempt(cause, 2)).toEqual([7, ["attempt"]]);
  }
});
