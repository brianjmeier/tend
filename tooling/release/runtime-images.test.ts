import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { z } from "zod";

const workflows = resolve(import.meta.dir, "../../.github/workflows");
const script = resolve(import.meta.dir, "runtime-image.sh");
const matrix = z.looseObject({
  distro: z.array(z.string()),
  target: z.array(z.string()),
  exclude: z.array(z.record(z.string(), z.string())),
});
const job = z.looseObject({
  if: z.string().optional(),
  needs: z.array(z.string()).optional(),
  permissions: z.record(z.string(), z.string()),
  strategy: z.looseObject({ matrix }).optional(),
  steps: z.array(z.looseObject({ run: z.string().optional() })),
});
const images = z
  .looseObject({
    on: z.record(z.string(), z.unknown()),
    permissions: z.record(z.string(), z.string()),
    jobs: z.looseObject({ image: job, pins: job }),
  })
  .parse(
    Bun.YAML.parse(await Bun.file(`${workflows}/runtime-images.yml`).text()),
  );
const distroOnly = z.looseObject({
  distro: z.array(z.string()),
});
const update = z
  .looseObject({
    jobs: z.looseObject({
      "linux-x64": z.looseObject({
        strategy: z.looseObject({ matrix: distroOnly }),
      }),
      "linux-arm64": z.looseObject({
        strategy: z.looseObject({ matrix: distroOnly }),
      }),
    }),
  })
  .parse(Bun.YAML.parse(await Bun.file(`${workflows}/update.yml`).text()));

const pairs = (
  m: z.infer<typeof matrix>,
  without: readonly string[],
): string[] =>
  m.distro
    .filter((one) => !without.includes(one))
    .flatMap((distro) => m.target.map((target) => `${distro} ${target}`))
    .filter(
      (pair) =>
        !m.exclude.some((one) => pair === `${one.distro} ${one.target}`),
    )
    .sort();

const dockerfile = (distro: string) => {
  const done = Bun.spawnSync(["bash", script, distro], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    code: done.exitCode,
    out: done.stdout.toString(),
    err: done.stderr.toString(),
  };
};

test("an image is built for every distro and architecture the release installs on, except Nix, which brings its own store", () => {
  const built = pairs(images.jobs.image.strategy!.matrix, []);
  const releasePairs = [
    ...update.jobs["linux-x64"].strategy.matrix.distro
      .filter((one) => one !== "nix")
      .map((distro) => `${distro} linux-x64`),
    ...update.jobs["linux-arm64"].strategy.matrix.distro
      .filter((one) => one !== "nix")
      .map((distro) => `${distro} linux-arm64`),
  ].sort();
  expect(built).toEqual(releasePairs);
  expect(built.length).toBeGreaterThan(0);
  expect(
    images.jobs.pins.steps.map((one) => one.run ?? "").join("\n"),
  ).toContain(`== ${built.length} ]]`);
  expect(
    images.jobs.pins.steps.map((one) => one.run ?? "").join("\n"),
  ).toContain("shasum -a 256 tooling/release/runtime-image.sh");
});

test("images are built only by hand from main, and only the build job may write packages", () => {
  expect(Object.keys(images.on)).toEqual(["workflow_dispatch"]);
  expect(images.permissions).toEqual({});
  expect(images.jobs.image.if).toBe("github.ref == 'refs/heads/main'");
  expect(images.jobs.image.permissions).toEqual({
    contents: "read",
    packages: "write",
  });
  expect(images.jobs.pins.permissions).toEqual({ contents: "read" });
});

test("the pinned images were built from today's Dockerfile, so editing it without rebuilding fails here", async () => {
  const pinned = z
    .object({ builtFrom: z.string(), images: z.record(z.string(), z.string()) })
    .parse(
      await Bun.file(resolve(import.meta.dir, "runtime-images.json")).json(),
    );
  const script = new Bun.CryptoHasher("sha256")
    .update(await Bun.file(resolve(import.meta.dir, "runtime-image.sh")).text())
    .digest("hex");
  expect(pinned.builtFrom).toBe(script);
  expect(Object.keys(pinned.images).sort()).toEqual(
    pairs(images.jobs.image.strategy!.matrix, []),
  );
});

test("each image is recorded by its digest, never by a tag that can move", () => {
  const run = images.jobs.image.steps.map((one) => one.run ?? "").join("\n");
  expect(run).toContain("{{index .RepoDigests 0}}");
  expect(run).toContain("@sha256:[a-f0-9]{64}$");
  expect(run).toContain(
    "bash tooling/release/transient.sh docker build --pull",
  );
});

test("each distro's image starts from its official base and installs the desktop's runtime with its own package manager", () => {
  const cases = [
    [
      "ubuntu-24.04",
      "FROM public.ecr.aws/docker/library/ubuntu:24.04\n",
      "apt-get install",
    ],
    [
      "debian-12",
      "FROM public.ecr.aws/docker/library/debian:12\n",
      "libwebkit2gtk-4.1-0",
    ],
    [
      "fedora-43",
      "FROM public.ecr.aws/docker/library/fedora:43\n",
      "dnf install",
    ],
    [
      "arch",
      "FROM public.ecr.aws/docker/library/archlinux:base\n",
      "pacman -Syu",
    ],
  ] as const;
  for (const [distro, from, installs] of cases) {
    const made = dockerfile(distro);
    expect(made.code).toBe(0);
    expect(made.out).toStartWith(from);
    expect(made.out).toContain(installs);
    expect(made.out).not.toContain("/etc/passwd");
  }
});

test("Nix, an unknown distro or no distro is refused", () => {
  for (const args of ["nix", "gentoo"])
    expect(dockerfile(args)).toEqual({
      code: 2,
      out: "",
      err: expect.stringContaining("runtime-image refused: usage:"),
    });
  const none = Bun.spawnSync(["bash", script], {
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(none.exitCode).toBe(2);
});
