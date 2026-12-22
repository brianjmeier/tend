import { expect, test } from "bun:test";
import { join } from "node:path";

import { attempted } from "./transient";

/** What was tried and waited for, when a command says `cause` and fails until it works. */
const attempt = async (said: string, succeedsOn: number) => {
  const did: (string | number)[] = [];
  let tried = 0;
  const code = await attempted(
    async () => {
      did.push("attempt");
      return { code: ++tried === succeedsOn ? 0 : 7, said };
    },
    async (ms) => did.push(ms / 1000),
    () => {},
  );
  return [code, did];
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
  maven:
    "Could not GET 'https://repo.maven.apache.org/maven2/org/jetbrains/kotlin/a.pom'. Received status code 429 from server: Too Many Requests",
  sdk: "Warning: An error occurred while preparing SDK package Android Emulator: Error reading Zip content from a SeekableByteChannel.",
};

test.concurrent.each(Object.entries(passing))(
  "a %s failure retries, then gives up with the command's status",
  async (_, cause) => {
    const [ok, gaveUp] = await Promise.all([
      attempt(cause, 2),
      attempt(cause, 4),
    ]);
    expect(ok).toEqual([0, ["attempt", 20, "attempt"]]);
    expect(gaveUp).toEqual([7, ["attempt", 20, "attempt", 60, "attempt"]]);
  },
);

test.concurrent("a failure of the work itself never retries", async () => {
  const results = await Promise.all(
    [
      "E: Unable to locate package libwebkit2gtk-4.1-0",
      "Error: Failed to find package 'emulator-nightly'",
      "ERROR: failed to solve: public.ecr.aws/docker/library/ubuntu:99.04: public.ecr.aws/docker/library/ubuntu:99.04: not found",
      "Compilation failed",
      passing.docker.replace("429 Too Many Requests", "401 Unauthorized"),
      passing.maven.replace("429", "403"),
      passing.maven.replace("repo.maven.apache.org", "other.invalid"),
    ].map((cause) => attempt(cause, 2)),
  );
  for (const result of results) expect(result).toEqual([7, ["attempt"]]);
});

test("a command run through it keeps its words, both ways, and its exit code", async () => {
  const child = Bun.spawn(
    [
      ...[process.execPath, join(import.meta.dir, "transient.ts")],
      ...["bash", "-c", 'echo "$1"; echo "$2" >&2; exit 5', "it", "out", "a b"],
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  expect(
    await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]),
  ).toEqual(["out\n", "a b\n", 5]);
});

test("a long answer arrives whole, however slowly it is read", async () => {
  const child = Bun.spawn(
    [
      ...[process.execPath, join(import.meta.dir, "transient.ts")],
      ...["bash", "-c", "head -c 3000000 /dev/zero; echo end; exit 4"],
    ],
    { stdio: ["ignore", "pipe", "ignore"] },
  );
  await Bun.sleep(200);
  const said = await new Response(child.stdout).text();
  expect([said.length, said.slice(-4), await child.exited]).toEqual([
    3_000_004,
    "end\n",
    4,
  ]);
});
