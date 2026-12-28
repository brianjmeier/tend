import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { z } from "zod";

import { runsOf, workflowNamed } from "../workflow-files";
import { builtFrom, dockerfileFor } from "./runtime-image";

const images = await workflowNamed("runtime-images");
const image = images.jobs.image!;
const pins = images.jobs.pins!;
const update = await workflowNamed("update");
const distros = z.array(z.string());
const matrix = z.looseObject({
  distro: distros,
  target: z.array(z.string()),
  exclude: z.array(z.record(z.string(), z.string())),
});
const distrosOf = (name: string) =>
  distros.parse(update.jobs[name]!.strategy!.matrix.distro);
const { distro, target, exclude } = matrix.parse(image.strategy!.matrix);
const built = distro
  .flatMap((one) => target.map((on) => `${one} ${on}`))
  .filter(
    (pair) => !exclude.some((one) => pair === `${one.distro} ${one.target}`),
  )
  .sort();

test("an image is built for every distro and architecture the release installs on, except Nix, which brings its own store", () => {
  const released = ["linux-x64", "linux-arm64"].flatMap((on) =>
    distrosOf(on).map((one) => `${one} ${on}`),
  );
  expect(released.sort()).toEqual(
    [...built, "nix linux-x64", "nix linux-arm64"].sort(),
  );
  expect(runsOf(pins)).toContain(`== ${built.length} ]]`);
  expect(runsOf(pins)).toContain(
    "bun tooling/release/runtime-image.ts built-from",
  );
});

test("images are built only by hand from main, and only the build job may write packages", () => {
  expect(Object.keys(images.on)).toEqual(["workflow_dispatch"]);
  expect(images.permissions).toEqual({});
  expect(image.if).toBe("github.ref == 'refs/heads/main'");
  expect(image.permissions).toEqual({ contents: "read", packages: "write" });
  expect(pins.permissions).toEqual({ contents: "read" });
});

test("the pinned images were built from today's Dockerfile, so editing it without rebuilding fails here", async () => {
  const pinned = z
    .object({ builtFrom: z.string(), images: z.record(z.string(), z.string()) })
    .parse(
      await Bun.file(resolve(import.meta.dir, "runtime-images.json")).json(),
    );
  expect(pinned.builtFrom).toBe(builtFrom());
  expect(Object.keys(pinned.images).sort()).toEqual(built);
});

test("each image is recorded by its digest, never by a tag that can move", () => {
  const run = runsOf(image);
  expect(run).toContain("{{index .RepoDigests 0}}");
  expect(run).toContain("@sha256:[a-f0-9]{64}$");
  expect(run).toContain("bun tooling/release/transient.ts docker build --pull");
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
    const made = dockerfileFor(distro)!;
    expect(made).toStartWith(from);
    expect(made).toContain(installs);
    expect(made).not.toContain("/etc/passwd");
  }
});

test("Nix, an unknown distro or no distro is refused", () => {
  for (const distro of ["nix", "gentoo", "", "constructor"])
    expect(dockerfileFor(distro)).toBeNull();
});
