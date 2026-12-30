import { managed, signInsIn, type ProgramAuth } from "../auth";
import { configAt } from "../mcp";

export const AUTH: ProgramAuth = {
  takes: { kind: "none" },
  billing: managed,
  providers: {
    kind: "many",
    signIns: async (world) => {
      const home = world.env.var("HOME");
      const data =
        world.env.var("XDG_DATA_HOME") ??
        (home === null ? null : `${home}/.local/share`);
      return signInsIn(
        data === null
          ? {}
          : await configAt(world, `${data}/opencode/auth.json`),
        { oauth: "signIn", api: "key" },
      );
    },
  },
  keys: null,
};
