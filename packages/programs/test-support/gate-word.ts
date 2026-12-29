import type { FakeWorld, PipedProgram } from "../../world/src/fake";
import type { Launch } from "../src/index";
import { lineBytes } from "../src/lines";

export const sayingItsGateHolds = async (
  { processes }: Pick<FakeWorld, "processes">,
  launching: Promise<Launch>,
): Promise<{
  readonly launch: Launch;
  readonly program: PipedProgram | null;
}> => {
  let program: PipedProgram | null = null;
  void processes.piped().then(async (started) => {
    program = started;
    const { args } = processes
      .ran()
      .filter((one) => one.args[0] === "-p")
      .at(-1)!;
    const settings = JSON.parse(args[args.indexOf("--settings") + 1]!);
    const [{ hooks }] = settings.hooks.SessionStart;
    await started.says.write(
      lineBytes(
        JSON.stringify({
          type: "system",
          subtype: "hook_response",
          output: hooks[0].args.at(-1),
        }),
      ),
    );
  });
  return { launch: await launching, program };
};
