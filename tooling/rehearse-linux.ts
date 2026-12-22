import { readdirSync } from "node:fs";

import { $ } from "bun";

/**
 * Build both sides of a Linux upgrade inside the builder container, where
 * `/work/old` and `/work/new` are clones and `/out` is what the distros get.
 */
const [version] = process.argv.slice(2);
if (version === undefined) throw new Error("say the version being built");
await $`git config --global --add safe.directory ${"*"}`;
for (const side of ["old", "new"]) {
  await $`mkdir -p .cache && ln -sfn /cargo .cache/cargo && bun install --frozen-lockfile`.cwd(
    `/work/${side}`,
  );
  await $`mkdir -p /out/${side}`;
}
await $`bun run build`.cwd("/work/new");
const builds = "/work/new/.cache/tend/build";
const [built, ...others] = readdirSync(builds).filter((name) =>
  name.startsWith(`${version}+`),
);
if (built === undefined || others.length > 0)
  throw new Error(`expected one ${version} build in ${builds}`);
await $`cp -a ${`${builds}/${built}/Tend`} /out/new/`;
for (const side of ["old", "new"])
  await $`bun tooling/release/requests-beside.ts ${`/work/${side}`} ${`/out/${side}`}`.cwd(
    "/work/new",
  );
await $`tar -czf /out/new/update.tar.gz -C /out/new Tend`;
await $`bun run build:page && cargo build --release --locked --manifest-path native/shell/Cargo.toml --example upgrade --target-dir .cache/cargo`.cwd(
  "/work/old",
);
await $`cp /cargo/release/examples/upgrade /out/driver && chmod -R a+rX /out`;
