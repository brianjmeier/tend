import {
  outputWords,
  succeeded,
  type CommitId,
} from "../../../packages/world/src/index";
import type { BuildId } from "../../../packages/protocol/src/index";
import { packAppFor, startWindowBuild } from "../../pack/src/app";
import { builtRelease, planOf, type PackWorld } from "../../pack/src/index";
import type { Pairs } from "./run";

/** The Mac app of a release: its page, its daemons and its window, built from the one commit. */

export const BUILDS = ".cache/tend/build";

export type Made =
  | {
      readonly kind: "made";
      readonly build: BuildId;
      readonly commit: CommitId;
      readonly app: string;
      readonly failed: readonly string[];
    }
  | { readonly kind: "refused"; readonly why: string };

export type Making = {
  readonly repo: string;
  readonly bun: string;
  readonly env: Pairs;
  readonly cargo: string | null;
  readonly codesign: string;
};

export const madeApp = async (
  world: PackWorld,
  making: Making,
  feed: string,
  publicKey: string,
): Promise<Made> => {
  const updates = { kind: "release", feed, publicKey } as const;
  const page = await world.processes.run(
    {
      program: making.bun,
      args: ["run", "build:page"],
      cwd: making.repo,
      env: making.env,
      stdin: new Uint8Array(),
    },
    null,
  );
  if (!succeeded(page))
    return {
      kind: "refused",
      why: `the page did not build: ${outputWords(page).split("\n").slice(-12).join("\n")}`,
    };
  const planned = await planOf(world, {
    repo: making.repo,
    out: `${making.repo}/${BUILDS}`,
    bun: making.bun,
    dirty: false,
    named: "by-cut",
  });
  if (planned.kind === "refused") return planned;
  const [packed, windowBuilt] = await Promise.all([
    builtRelease(world, planned.plan),
    startWindowBuild(world, making.repo, making.cargo, updates),
  ]);
  if (packed.kind === "refused") return packed;
  const app = await packAppFor(world, packed, {
    repo: making.repo,
    target: "macos-arm64",
    cargo: making.cargo,
    codesign: making.codesign,
    updates,
    windowBuilt,
  });
  if (app.kind === "refused") return app;
  return {
    kind: "made",
    build: app.manifest.build,
    commit: planned.plan.commit,
    app: app.app,
    failed: packed.failed.map((failed) => failed.folder),
  };
};
