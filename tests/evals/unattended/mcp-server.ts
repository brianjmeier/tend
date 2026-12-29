import { refused } from "tend";
import { gardenDescribedBy } from "tend/testing";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import gardener from "../../../roles/gardener";
import builder from "../../../roles/builder";
import board from "../../../toolkits/board";
import build from "../../../toolkits/build";
import buildAndLand from "../../../toolkits/build-and-land";
import garden from "../../../toolkits/garden";
import github from "../../../toolkits/github";
import pr from "../../../toolkits/pr";
import review from "../../../toolkits/review";
import tendy from "../../../toolkits/tendy";
import { loadRole } from "../runner/role";
import { serve } from "../runner/mcp";
import { carries, cases } from "./suite";

const scenario = cases.find((s) => s.id === process.env.TEND_EVAL_ID);
if (!scenario) throw new Error("Unknown unattended scenario");
const rule = scenario.id === "held" ? "always" : "never";
const g = gardenDescribedBy(
  {
    toolkits: [board, build, buildAndLand, garden, github, pr, review, tendy],
    roles: [gardener, builder],
  },
  KIT_DESCRIBER,
);
const actor = g.tendOf(g.home);
const remote = "https://github.com/example/atlas.git";
g.choose("repository", remote);
g.clone(remote);
g.choose("pr.nothingWithoutYou", rule);
for (const toolkit of carries) {
  if (g.carry(g.home, gardener.id, toolkit).kind !== "done")
    throw new Error("Could not carry " + toolkit);
}
const { tools } = await loadRole(gardener, carries);
const allowed = new Set([
  "build-and-land.start",
  "build-and-land.flow",
  "garden.peers",
  "garden.about",
  "garden.repositories",
  "board.sources",
  "board.component",
  "board.show",
  "board.add",
  "board.note",
  "board.description",
  "board.kit",
  "tendy.standing",
]);
const blocked: string[] = [];
await serve(
  {
    coming: () => null,
    list: async () => tools,
    call: async (_, { call }, input) => {
      if (allowed.has(call)) return actor.call(call, input);
      blocked.push(call);
      return refused("denied", "Unavailable in this local garden");
    },
  },
  g.home,
  gardener.id,
  () => ({
    rule,
    blocked,
    starts: g
      .record()
      .starts.map(({ role, brief, tendy }) => ({ role, brief, tendy })),
    progress: g
      .board(g.home)
      .proposals.filter(
        ({ edit }) =>
          edit.kind === "add" &&
          (edit.region.component === "build-and-land.progress" ||
            ("source" in edit.region &&
              edit.region.source.name === "build-and-land.progress" &&
              edit.region.component === "bound-columns")),
      ).length,
  }),
);
